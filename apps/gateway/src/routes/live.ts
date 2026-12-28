import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  LiveEndResponseSchema,
  LiveSessionParamsSchema,
  LiveSessionRequestSchema,
  LiveSessionResponseSchema,
  LiveStatusResponseSchema,
  LiveWordsRequestSchema,
  LiveWordsResponseSchema,
  NewWordSchema
} from '@vietlearning/contracts';
import { SystemPromptBuilder, liveWordsPrompt } from '@vietlearning/prompts';
import type { RouteDeps } from '../app.js';
import { schema } from '../db/client.js';
import { parseOr400, respond } from '../lib/validate.js';
import { quotaDay, quotaResetAt, type QuotaStore } from '../pipeline/QuotaStore.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import { LIVE_NEW_SESSION_SECONDS, type LiveProvider } from '../providers/live.js';

const MIN_RESERVATION_SECONDS = 60;
const MIN_USED_SECONDS = 30;
const SWEEP_MS = 1000;
const RESULT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TRACKED_SESSIONS = 10_000;
const WordsOutput = z.object({ newWords: z.array(NewWordSchema) });
const WORDS_JSON_SCHEMA = {
  type: 'OBJECT',
  properties: {
    newWords: {
      type: 'ARRAY',
      maxItems: 6,
      items: { type: 'OBJECT', properties: { vi: { type: 'STRING' }, en: { type: 'STRING' } }, required: ['vi', 'en'] }
    }
  },
  required: ['newWords']
} as const;

type EndResult = z.infer<typeof LiveEndResponseSchema>;
type LiveDeps = Pick<RouteDeps, 'config' | 'db' | 'pipeline' | 'llm' | 'settings'> & { live: LiveProvider | null; quota: QuotaStore };

interface Session {
  id: string;
  userId: string;
  day: string;
  limit: number;
  reserved: number;
  video: boolean;
  startedAt: number;
  lastBeatAt: number;
  expiresAt: number;
  closedAt?: number;
  result?: Promise<EndResult>;
}

const unavailable = () => new GatewayError(503, 'live_unavailable');
const missing = () => new GatewayError(404, 'live_session_not_found');

function containsWord(text: string, word: string): boolean {
  const escaped = word.normalize('NFC').replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  return new RegExp('(?<![\\p{L}\\p{M}\\p{N}_])' + escaped + '(?![\\p{L}\\p{M}\\p{N}_])', 'iu').test(text.normalize('NFC'));
}

export const liveRoutes: FastifyPluginAsync<LiveDeps> = async (server, { config, db, pipeline, llm, live, quota, settings }) => {
  const sessions = new Map<string, Session>();
  const active = new Map<string, Session>();
  const starts = new Map<string, Promise<void>>();
  const heartbeatSeconds = config.LIVE_HEARTBEAT_SECONDS;
  const missedBeatMs = 3 * heartbeatSeconds * 1000;
  let pendingStarts = 0;
  let sweeping: Promise<void> | undefined;

  const clampUsed = (session: Session, elapsedMs: number) =>
    Math.min(session.reserved, Math.max(MIN_USED_SECONDS, Math.ceil(elapsedMs / 1000)));

  function automaticUsage(session: Session, now: number): number | undefined {
    if (now >= session.expiresAt) return session.reserved;
    if (now - session.lastBeatAt > missedBeatMs) {
      return clampUsed(session, session.lastBeatAt - session.startedAt + missedBeatMs);
    }
  }

  function finish(session: Session, usedSeconds: number): Promise<EndResult> {
    session.result ??= (async () => {
      const day = quotaDay(pipeline.now());
      await pipeline.refundFor(session.userId, 'live', session.reserved - usedSeconds, true, session.day);
      const used = await quota.get(session.userId, 'live', day).catch(() => session.limit);
      session.closedAt = pipeline.now().getTime();
      active.delete(session.userId);
      return { usedSeconds, remainingSeconds: Math.max(0, session.limit - used) };
    })();
    return session.result;
  }

  async function sweep(): Promise<void> {
    const now = pipeline.now().getTime();
    const closing: Promise<EndResult>[] = [];
    for (const session of active.values()) {
      if (session.result) continue;
      const used = automaticUsage(session, now);
      if (used !== undefined) closing.push(finish(session, used));
    }
    for (const [id, session] of sessions) {
      if (session.closedAt !== undefined && now - session.closedAt >= RESULT_TTL_MS) sessions.delete(id);
    }
    await Promise.all(closing);
  }

  if (live) {
    const timer = setInterval(() => {
      sweeping ??= sweep().catch(() => server.log.warn('Không dọn được phiên Live')).finally(() => { sweeping = undefined; });
    }, SWEEP_MS).unref();
    server.addHook('onClose', async () => {
      clearInterval(timer);
      await sweeping;
    });
  }

  async function serializeStart<T>(userId: string, start: () => Promise<T>): Promise<T> {
    const previous = starts.get(userId);
    const result = (async () => {
      await previous;
      return start();
    })();
    const ready = result.then(() => undefined, () => undefined);
    starts.set(userId, ready);
    try {
      return await result;
    } finally {
      if (starts.get(userId) === ready) starts.delete(userId);
    }
  }

  server.get('/live/status', async (request) => {
    requireUserId(request);
    const { effective } = await settings.read();
    const remainingSeconds = effective.liveCall ? Math.max(0, await pipeline.limitFor(request, 'live') - await pipeline.used(request, 'live')) : 0;
    return respond(LiveStatusResponseSchema, { enabled: effective.liveCall, remainingSeconds, maxCallSeconds: effective.LIVE_MAX_CALL_SECONDS });
  });

  server.post('/live/session', async (request, reply) => {
    const userId = requireUserId(request);
    if (!live) throw new GatewayError(404, 'live_disabled');

    return serializeStart(userId, async () => {
      if (!(await settings.enabled('liveCall'))) throw new GatewayError(404, 'live_disabled');
      const consents = schema.consents;
      const connection = await db.get();
      async function requireConsent(key: 'live' | 'liveVideo') {
        const rows = await connection.select({ version: consents.version }).from(consents)
          .where(and(eq(consents.userId, userId), eq(consents.key, key)));
        if (!rows.some(({ version }) => /^\d+$/.test(version) && Number(version) >= 1)) {
          throw new GatewayError(403, 'live_consent_required');
        }
      }
      await requireConsent('live');
      const body = parseOr400(LiveSessionRequestSchema, request.body, reply);
      if (!body) return reply;
      if (body.video && !(await settings.enabled('liveVideo'))) throw new GatewayError(404, 'live_video_disabled');
      if (body.video) await requireConsent('liveVideo');

      const previous = active.get(userId);
      if (previous) await finish(previous, automaticUsage(previous, pipeline.now().getTime()) ?? previous.reserved);

      const now = pipeline.now();
      const day = quotaDay(now);
      const limit = await pipeline.limitFor(request, 'live');
      const remaining = Math.max(0, limit - await pipeline.used(request, 'live', day));
      const reserved = Math.min((await settings.read()).effective.LIVE_MAX_CALL_SECONDS, remaining);
      if (reserved < MIN_RESERVATION_SECONDS) {
        throw new GatewayError(429, 'quota_exceeded', 'Đã hết hạn mức live hôm nay', { capability: 'live', resetAt: quotaResetAt(now) });
      }

      if (sessions.size + pendingStarts >= MAX_TRACKED_SESSIONS) {
        const closed = [...sessions.values()].find((session) => session.closedAt !== undefined);
        if (!closed) throw unavailable();
        sessions.delete(closed.id);
      }
      pendingStarts++;
      try {
        const hold = await pipeline.reserve(request, [['live_session', 1], ['live', reserved]], day);
        try {
          const startedAt = pipeline.now().getTime();
          const expiresAt = startedAt + reserved * 1000;
          const session: Session = { id: randomUUID(), userId, day, limit, reserved, video: body.video, startedAt, lastBeatAt: startedAt, expiresAt };
          const systemInstruction = new SystemPromptBuilder()
            .setPersona(body.persona)
            .setDialect(body.dialect)
            .setLevel(body.level)
            .setExplanationLanguage(body.explanationLanguage)
            .buildLive(body.video);
          const minted = await live.mint({
            systemInstruction,
            voice: config.LIVE_VOICE,
            expiresAt: new Date(expiresAt),
            newSessionExpiresAt: new Date(Math.min(expiresAt, startedAt + LIVE_NEW_SESSION_SECONDS * 1000))
          });
          const result = respond(LiveSessionResponseSchema, {
            ...minted, sessionId: session.id, maxSeconds: reserved, expiresAt: new Date(expiresAt).toISOString(), heartbeatSeconds
          });
          sessions.set(session.id, session);
          active.set(userId, session);
          reply.header('cache-control', 'no-store');
          return result;
        } catch {
          await hold.refund();
          throw unavailable();
        }
      } finally {
        pendingStarts--;
      }
    });
  });

  function ownSession(userId: string, params: unknown): Session {
    const parsed = LiveSessionParamsSchema.safeParse(params);
    const session = parsed.success ? sessions.get(parsed.data.id) : undefined;
    if (session?.userId !== userId) throw missing();
    return session;
  }

  server.post('/live/session/:id/heartbeat', async (request, reply) => {
    const session = ownSession(requireUserId(request), request.params);
    if (session.result) throw missing();
    const now = pipeline.now().getTime();
    const used = automaticUsage(session, now);
    if (!(await settings.enabled('liveCall')) || (session.video && !(await settings.enabled('liveVideo')))) {
      await finish(session, used ?? clampUsed(session, now - session.startedAt));
      throw missing();
    }
    if (used !== undefined || session.result) {
      if (used !== undefined) await finish(session, used);
      throw missing();
    }
    session.lastBeatAt = now;
    return reply.code(204).send();
  });

  server.post('/live/session/:id/end', async (request) => {
    const session = ownSession(requireUserId(request), request.params);
    const now = pipeline.now().getTime();
    return respond(LiveEndResponseSchema, await finish(session, automaticUsage(session, now) ?? clampUsed(session, now - session.startedAt)));
  });

  server.post('/live/words', async (request, reply) => {
    requireUserId(request);
    if (live && !(await settings.enabled('liveCall'))) throw new GatewayError(404, 'live_disabled');
    const body = parseOr400(LiveWordsRequestSchema, request.body, reply);
    if (!body) return reply;
    if (!llm) throw unavailable();

    const chars = body.turns.reduce((total, { text }) => total + text.length, 0);
    const estimatedTokens = Math.ceil(chars / 3) + 500;
    const hold = await pipeline.reserve(request, [['llm', estimatedTokens]]);
    let out;
    let candidates;
    try {
      out = await llm.generateJson({
        system: liveWordsPrompt(),
        turns: [{ role: 'user', parts: [{ text: JSON.stringify(body.turns) }] }],
        schema: WORDS_JSON_SCHEMA,
        maxOutputTokens: 500,
        temperature: 0.2,
        accept: (value) => WordsOutput.safeParse(value).success
      });
      candidates = WordsOutput.parse(out.json).newWords;
    } catch {
      await hold.refund();
      throw unavailable();
    }
    if (out.tokens > estimatedTokens) await pipeline.addUsage(request, 'llm', out.tokens - estimatedTokens).catch(() => undefined);
    if (out.provider) reply.header('x-ai-provider', out.provider);

    const assistant = body.turns.filter(({ role }) => role === 'assistant');
    const newWords: z.infer<typeof NewWordSchema>[] = [];
    const seen = new Set<string>();
    for (const word of candidates) {
      if (newWords.length === 6) break;
      const key = word.vi.normalize('NFC').toLowerCase();
      if (seen.has(key)) continue;
      if (assistant.some(({ text }) => containsWord(text, word.vi))) {
        newWords.push(word);
        seen.add(key);
      }
    }
    return respond(LiveWordsResponseSchema, { newWords });
  });
};
