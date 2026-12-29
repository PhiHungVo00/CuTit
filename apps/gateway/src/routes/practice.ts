import { FastifyPluginAsync } from 'fastify';
import {
  DrillGenerateRequestSchema,
  DrillGradeRequestSchema,
  DrillGradeResponseSchema,
  DrillListResponseSchema,
  PlacementNextRequestSchema,
  PlacementNextResponseSchema,
  SentenceCheckRequestSchema,
  SentenceCheckResponseSchema,
  checkSentenceOrder,
  ExplainRequestSchema,
  ExplainResponseSchema,
  type SentenceItem
} from '@vietlearning/contracts';
import { ExplainCache, explainAnswer, explainKey, mockExplain } from '../services/explain/explain.js';
import { BUNDLED, isSentenceInBuilder, type SentenceBank } from '@vietlearning/content';
import type { RouteDeps } from '../app.js';
import { desc, eq, sql } from 'drizzle-orm';
import { buildDrills, gradeDrill, isServerDrillType, type DrillWord } from '../services/practice/drills.js';
import { AdaptivePlacement, PlacementError, type PlacementSession } from '../services/placement/adaptivePlacement.js';
import { readPlacementBank } from '../services/placement/placementBank.js';
import { schema, type Db } from '../db/client.js';
import { requireUserId } from '../pipeline/RequestPipeline.js';
import { parseOr400, respond } from '../lib/validate.js';

/** Đọc câu Ghép câu từ bản phát hành mới nhất (như `readPlacementBank`); chưa phát hành thì dùng bản đóng gói. */
async function readSentenceBank(d: Db): Promise<readonly SentenceBank[]> {
  const [row] = await d.select({
    sentences: sql<SentenceBank[] | null>`${schema.contentReleases.snapshot} -> 'sentences'`,
  }).from(schema.contentReleases)
    .orderBy(desc(schema.contentReleases.version)).limit(1);
  const all = Array.isArray(row?.sentences) ? row.sentences : BUNDLED.sentences;
  return all.filter(isSentenceInBuilder);
}

/** Kho từ của bản phát hành mới nhất; chưa phát hành thì dùng bản đóng gói. */
async function readWordBank(d: Db): Promise<readonly DrillWord[]> {
  const [row] = await d.select({
    words: sql<DrillWord[] | null>`${schema.contentReleases.snapshot} -> 'words'`,
  }).from(schema.contentReleases)
    .orderBy(desc(schema.contentReleases.version)).limit(1);
  return Array.isArray(row?.words) ? row.words : BUNDLED.words;
}

/** Các route luyện tập. */
export const practiceRoutes: FastifyPluginAsync<RouteDeps> = async (server, { pipeline, db, llm, settings }) => {
  const explainCache = new ExplainCache();

  // POST /v1/practice/explain (GĐ2): giải thích câu trả lời bằng LLM, cache theo câu; không có AI => mẫu, mock: true
  server.post('/practice/explain', async (req, reply) => {
    const body = parseOr400(ExplainRequestSchema, req.body, reply);
    if (!body) return reply;
    if (!llm || await settings.paused('tutor')) return respond(ExplainResponseSchema, { ...mockExplain(body), mock: true, cached: false });
    const key = explainKey(body);
    const hit = explainCache.get(key);
    if (hit) return respond(ExplainResponseSchema, { ...hit, mock: false, cached: true });
    const estimate = Math.ceil((body.question.length + body.answer.length + body.userAnswer.length) / 3) + 400;
    const { tokens: _tokens, provider, ...out } = await pipeline.run(req, [['llm', estimate]], () => explainAnswer(llm, body));
    if (provider) reply.header('x-ai-provider', provider);
    explainCache.set(key, out);
    return respond(ExplainResponseSchema, { ...out, mock: false, cached: false, remaining: await pipeline.remaining(req) });
  });
  // POST /v1/practice/generate: ra đề từ kho từ đã duyệt, không gọi AI nên không trừ hạn mức
  server.post('/practice/generate', async (req, reply) => {
    const body = parseOr400(DrillGenerateRequestSchema, req.body, reply);
    if (!body) return reply;
    if (!isServerDrillType(body.type)) {
      return reply.status(422).send({ error: 'drill_type_unavailable', message: 'Dạng bài này làm trên máy, máy chủ chỉ ra đề trắc nghiệm và điền từ' });
    }
    return respond(DrillListResponseSchema, buildDrills(await readWordBank(await db.get()), body.type, body.count));
  });

  // POST /v1/practice/grade: chấm theo đúng từ trong mã đề
  server.post('/practice/grade', async (req, reply) => {
    const body = parseOr400(DrillGradeRequestSchema, req.body, reply);
    if (!body) return reply;
    const grade = gradeDrill(await readWordBank(await db.get()), body.drillId, body.userAnswer);
    if (!grade) return reply.status(404).send({ error: 'unknown_drill', message: 'Không có đề với mã này' });
    return respond(DrillGradeResponseSchema, grade);
  });

  // POST /v1/sentence/check (A8)
  server.post('/sentence/check', async (req, reply) => {
    const body = parseOr400(SentenceCheckRequestSchema, req.body, reply);
    if (!body) return reply;
    const item = (await readSentenceBank(await db.get())).find((s) => s.id === body.itemId);
    if (!item) return reply.status(404).send({ error: 'unknown_item', message: 'Không có câu với itemId này' });
    // A8 thật (luật + LCS); TDD: câu phức tạp có thể thêm bước LLM chấm rubric (needs_review) sau
    return respond(SentenceCheckResponseSchema, checkSentenceOrder(item as SentenceItem, body.tokens));
  });

  // POST /v1/placement/next (A5 thật: Rasch/MAP thích ứng, hội tụ 8–12 câu). Phiên lưu DB, chỉ chủ phiên truy cập được
  server.post('/placement/next', async (req, reply) => {
    const userId = requireUserId(req);
    const body = parseOr400(PlacementNextRequestSchema, req.body, reply);
    if (!body) return reply;
    const d = await db.get();
    const { placementSessions } = schema;
    const [row] = await d.select().from(placementSessions).where(eq(placementSessions.id, body.sessionId));
    // Phiên của người khác: trả như không tồn tại (không lộ là có phiên đó)
    if (row && row.userId !== userId) return reply.status(404).send({ error: 'placement_not_found' });
    try {
      const existing = row?.stateJson as PlacementSession | undefined;
      const { bank, version } = await readPlacementBank(d, existing ? existing.bankVersion ?? 0 : undefined);
      const { session, step } = new AdaptivePlacement(bank).advance(existing, body.sessionId, body.answer);
      session.bankVersion = version;
      const now = new Date();
      const state = { stateJson: session, updatedAt: now, estimateLevel: step.finished ? step.assignedLevel : null, finishedAt: step.finished ? now : null };
      await d.insert(placementSessions).values({ id: body.sessionId, userId, ...state }).onConflictDoUpdate({ target: placementSessions.id, set: state });
      return respond(PlacementNextResponseSchema, step);
    } catch (err) {
      if (err instanceof PlacementError) return reply.status(409).send({ error: err.code });
      throw err;
    }
  });
};
