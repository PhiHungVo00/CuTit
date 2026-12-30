import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  CultureAskRequestSchema,
  CultureAskResponseSchema,
  PitchReferenceResponseSchema,
  VisionLabelRequestSchema,
  VisionLabelResponseSchema
} from '@vietlearning/contracts';
import { CULTURE_CARDS, PitchReferenceFlyweight, searchCulture, withPublished, type ToneId } from '@vietlearning/content';
import { PublishedCultureCardsSchema } from '@vietlearning/contracts/course';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { GatewayError } from '../pipeline/RequestPipeline.js';
import { answerCulture, labelImage } from '../services/ai/tasks.js';
import { readPublishedLearnerSection } from '../services/content/publishedLearnerContent.js';

const MB = 1024 * 1024;
// Một tiếng tiếng Việt dài nhất 7 chữ cái ("nghiêng"); dấu có thể ở dạng rời nên chừa chỗ.
const PitchIdParams = z.object({ id: z.string().regex(/^[\p{L}\p{M}]{1,16}$/u) });
const TONE_MARKS: Record<string, ToneId> = { '\u0300': 'huyen', '\u0301': 'sac', '\u0309': 'hoi', '\u0303': 'nga', '\u0323': 'nang' };

function toneOfPitchId(id: string): ToneId {
  const byId = PitchReferenceFlyweight.all().find((tone) => tone.id === id.toLowerCase());
  if (byId) return byId.id;
  const mark = [...id.normalize('NFD')].find((char) => char in TONE_MARKS);
  return mark ? TONE_MARKS[mark]! : 'ngang';
}

/** Các route nội dung (ảnh, cao độ mẫu, văn hóa). Dữ liệu người học nằm ở routes/me.ts (DB). */
export const contentRoutes: FastifyPluginAsync<RouteDeps> = async (server, { settings, pipeline, config, llm, vision, db }) => {
  // POST /v1/vision/label (ảnh base64 nên cần giới hạn body lớn hơn). Thiếu nguồn => báo lỗi, không tạo nhãn giả.
  server.post('/vision/label', { bodyLimit: config.AUDIO_BODY_LIMIT_MB * MB }, async (req, reply) => {
    if ((await settings.paused('vision')) || (await settings.paused('visionCamera'))) {
      return reply.status(503).send({ error: 'vision_disabled', message: 'Nhận diện hình ảnh đang tạm ngưng' });
    }
    const body = parseOr400(VisionLabelRequestSchema, req.body, reply);
    if (!body) return reply;
    // Chỉ nhận ảnh thật (kiểm tra chữ ký tệp), không chuyển dữ liệu tùy ý sang nhà cung cấp Vision
    const head = Buffer.from(body.imageBase64.slice(0, 16), 'base64');
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    const isPng = head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (!isJpeg && !isPng) return reply.status(415).send({ error: 'unsupported_image', message: 'Chỉ nhận ảnh JPEG hoặc PNG' });
    // Không giữ hạn mức ảnh (cá nhân hoặc toàn hệ thống) nếu chưa có nguồn nhận diện.
    if (!vision) throw new GatewayError(503, 'llm_busy', 'Chưa thể nhận diện hình ảnh, thử lại sau');
    // Hết chuỗi vision / AI lỗi => hoàn lại lượt ảnh theo chính sách hiện hành.
    const { items, provider } = await pipeline.run(req, [['vision', 1]], () => labelImage(vision, { mimeType: isJpeg ? 'image/jpeg' : 'image/png', base64: body.imageBase64 }));
    if (provider) reply.header('x-ai-provider', provider);
    return respond(VisionLabelResponseSchema, { items, mock: false, remaining: await pipeline.remaining(req) });
  });

  // GET /v1/pitch/reference/:id — đường cao độ mẫu (nửa cung tương đối) theo mã thanh (`sac`) hoặc một tiếng (`má`)
  server.get('/pitch/reference/:id', async (req, reply) => {
    const params = parseOr400(PitchIdParams, req.params, reply);
    if (!params) return reply;
    const reference = PitchReferenceFlyweight.get(toneOfPitchId(params.id));
    return respond(PitchReferenceResponseSchema, { itemId: params.id, tone: reference.id, contourSemitones: [...reference.contour] });
  });

  // POST /v1/culture/ask
  server.post('/culture/ask', async (req, reply) => {
    const body = parseOr400(CultureAskRequestSchema, req.body, reply);
    if (!body) return reply;
    const tokensEstimate = Math.ceil(body.question.length / 3) + 300;
    // Truy hồi thẻ (packages/content) rồi để LLM diễn giải CHỈ từ các thẻ đó (RAG). Không có thẻ khớp
    // => không gọi AI (tránh bịa). Không có AI => ghép thẻ theo mẫu, mock: true.
    const published = await readPublishedLearnerSection(db, 'cultureCards', PublishedCultureCardsSchema, req.log);
    const cards = searchCulture(body.question, 3, withPublished(CULTURE_CARDS, published.items, published.deprecatedIds));
    if (llm && cards.length && !(await settings.paused('tutor'))) {
      const { answer, sources, provider } = await pipeline.run(req, [['llm', tokensEstimate]], () => answerCulture(llm, body.question, cards, body.language));
      if (provider) reply.header('x-ai-provider', provider);
      return respond(CultureAskResponseSchema, { answer, sources, mock: false, remaining: await pipeline.remaining(req) });
    }
    await pipeline.consume(req, 'llm', tokensEstimate, { providerCall: false });
    return respond(CultureAskResponseSchema, {
      remaining: await pipeline.remaining(req),
      mock: cards.length > 0,
      answer: cards.length
        ? cards.map((c) => (body.language === 'en' ? `${c.titleEn}: ${c.contentEn}` : `${c.title}: ${c.content}`)).join('\n\n')
        : body.language === 'en'
          ? 'Cu Tít has no culture card matching this question yet. Try asking about greetings, family meals, Tết or taboos!'
          : 'Bé Cu Tít chưa có thẻ văn hóa nào khớp với câu hỏi này. Bạn thử hỏi về chào hỏi, bữa cơm, ngày Tết hoặc kiêng kỵ nhé!',
      sources: cards.map((c) => c.id)
    });
  });
};
