import type { FastifyPluginAsync } from 'fastify';
import {
  DiligenceState, DiligenceChoice, DiligencePair, DiligenceTotals, DiligenceBegin, DiligenceResume,
  DiligenceRun, DiligenceFinish, DiligenceResult, XpSpeechSlot
} from '@vietlearning/contracts/api/verifiedXp';
import { toneVerdict } from '@vietlearning/audio-dsp';
import type { RouteDeps } from '../app.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import { parseOr400, respond } from '../lib/validate.js';
import { multipartParts } from '../lib/multipartBody.js';
import { beginRun, chooseSharing, comparePair, finishRun, resumeRun, shareState, recordXpVoice } from '../services/social/verifiedXp.js';
import { gradeVerifiedTone } from '../services/social/verifiedXpTone.js';

export const verifiedXpRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, config, clock, settings }) => {
  const live = config.CHAT_ENABLED && config.DILIGENCE_ENABLED;
  const limits = { rateLimit: { max: async () => (await settings.read()).effective.FRIEND_INVITE_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } };
  server.addHook('onRequest', async (_req, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  // Cho chủ dữ liệu rút chia sẻ cả khi tạm tắt ghi nhận, không mở tính XP.
  server.get('/diligence/xp', async req =>
    respond(DiligenceState, await shareState(await db.get(), requireUserId(req), clock(), await settings.enabled('diligence'))));
  server.post('/diligence/xp/choice', { config: limits }, async (req, reply) => {
    const body = parseOr400(DiligenceChoice, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceState, await chooseSharing(await db.get(), requireUserId(req), body, clock, await settings.enabled('diligence')));
  });
  if (!live) return;
  server.post('/diligence/xp/compare', async (req, reply) => {
    if (!(await settings.enabled('diligence'))) return reply.callNotFound();
    const body = parseOr400(DiligencePair, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceTotals, await comparePair(await db.get(), requireUserId(req), body.friendshipId, clock));
  });
  server.post('/diligence/xp/start', { config: limits }, async (req, reply) => {
    if (!(await settings.enabled('diligence'))) return reply.callNotFound();
    const body = parseOr400(DiligenceBegin, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceRun, await beginRun(await db.get(), requireUserId(req), body, clock));
  });
  server.post('/diligence/xp/resume', { config: limits }, async (req, reply) => {
    if (!(await settings.enabled('diligence'))) return reply.callNotFound();
    const body = parseOr400(DiligenceResume, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceRun, await resumeRun(await db.get(), requireUserId(req), body, clock));
  });
  server.post('/diligence/xp/finish', { config: limits }, async (req, reply) => {
    if (!(await settings.enabled('diligence'))) return reply.callNotFound();
    const body = parseOr400(DiligenceFinish, req.body, reply);
    if (!body) return reply;
    return respond(DiligenceResult, await finishRun(await db.get(), requireUserId(req), body, clock));
  });
  const toneBodyLimit = 103_000;
  server.post('/diligence/tone', { bodyLimit: toneBodyLimit, config: limits }, async (req, reply) => {
    if (!(await settings.enabled('diligence'))) return reply.callNotFound();
    if (!req.isMultipart()) throw new GatewayError(415, 'unsupported_audio_type');
    const user = requireUserId(req);
    let bytes: Buffer | undefined;
    const fields: Record<string, string> = {};
    try {
      for await (const part of multipartParts(req, reply, toneBodyLimit, { limits: { fileSize: 100_000, files: 1, fields: 2, fieldSize: 64 } })) {
        if (part.type === 'file') {
          if (part.fieldname !== 'audio' || !['audio/wav', 'audio/x-wav', 'audio/wave'].includes(part.mimetype))
            throw new GatewayError(415, 'unsupported_audio_type');
          bytes = await part.toBuffer();
        } else if (typeof part.value === 'string') fields[part.fieldname] = part.value;
      }
      const body = parseOr400(XpSpeechSlot, fields, reply);
      if (!body) return reply;
      if (!bytes?.length) throw new GatewayError(400, 'missing_audio');
      const audio = bytes;
      const recorded = await recordXpVoice(await db.get(), user, body, 'tone', q =>
        q.kind === 'tone' ? gradeVerifiedTone(audio, q.tone, (score, closest) => toneVerdict(score, closest) !== 'bad') : undefined,
        clock);
      return { recorded };
    } finally {
      bytes?.fill(0);
    }
  });
};
