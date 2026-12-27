import { FastifyPluginAsync, type FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '../db/client.js';
import {
  AssessResponseSchema,
  SynthesizeRequestSchema,
  SynthesizeResponseSchema,
  TranscribeResponseSchema,
  VoiceListResponseSchema
} from '@vietlearning/contracts';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { readAudioUpload } from '../lib/audioUpload.js';
import { decodeWavPcm, SPEAK_PASS } from '@vietlearning/audio-dsp';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import { assessPronunciation } from '../services/assessment/assess.js';
import { ttsVoiceId } from '../providers/tts.js';
import { XpSpeechSlot } from '@vietlearning/contracts/api/verifiedXp';
import { recordXpVoice } from '../services/social/verifiedXp.js';
import { CHAT_VOCABULARY } from '../services/speech/vocabulary.js';

const MB = 1024 * 1024;
/** Chuỗi STT v4 cần cả bản ghi đồng ý voice v4 và voiceConsent từ phiên bản này. */
export const VOICE_CONSENT_TRANSCRIBE_MIN_VERSION = 4;

export const speechRoutes: FastifyPluginAsync<RouteDeps> = async (server, { settings, pipeline, ttsCache, config, stt, sttConsent4, tts, db, clock }) => {
  const audioLimit = { bodyLimit: config.AUDIO_BODY_LIMIT_MB * MB };
  const sttForConsent = async (request: FastifyRequest, voiceConsent: number | undefined) => {
    // Giữ chuỗi cũ cho app trước v4 và khi sự kiện đồng ý chưa đồng bộ; multipart tự nó không cấp quyền v4.
    const principal = request.principal;
    if (!sttConsent4 || voiceConsent === undefined || voiceConsent < VOICE_CONSENT_TRANSCRIBE_MIN_VERSION || !principal || principal.anonymous) return stt;
    const rows = await (await db.get()).select({ id: schema.consents.id }).from(schema.consents).where(and(
      eq(schema.consents.userId, principal.id),
      eq(schema.consents.key, 'voice'),
      eq(schema.consents.version, String(VOICE_CONSENT_TRANSCRIBE_MIN_VERSION))
    )).limit(1);
    return rows.length ? sttConsent4 : stt;
  };

  // POST /v1/speech/transcribe (multipart: file "audio"). Có AI => chép lời thật (không có mốc thời gian từng từ);
  // không có AI => câu mẫu, mock: true
  server.post('/speech/transcribe', audioLimit, async (request, reply) => {
    if (await settings.paused('stt')) {
      return reply.status(503).send({ error: 'stt_disabled', message: 'Nhận diện giọng nói đang tạm ngưng' });
    }
    const upload = await readAudioUpload(request, reply, audioLimit.bodyLimit);
    // STT lỗi / hết chuỗi dự phòng => hoàn lại số giây đã trừ (không trừ khi AI không trả lời được)
    const seconds = Math.max(1, Math.ceil(upload.durationSec));
    const activeStt = await sttForConsent(request, upload.fields.voiceConsent);
    if (activeStt) {
      const { text, confidence, provider } = await pipeline.run(request, [['stt', seconds]], () =>
        activeStt.transcribe({ bytes: upload.bytes, mimetype: upload.mimetype, vocabulary: CHAT_VOCABULARY })
      );
      if (provider) reply.header('x-ai-provider', provider);
      return respond(TranscribeResponseSchema, { text, confidence, words: [], mock: false, remaining: await pipeline.remaining(request) });
    }
    await pipeline.consume(request, 'stt', seconds);
    return respond(TranscribeResponseSchema, {
      remaining: await pipeline.remaining(request),
      mock: true,
      text: 'Xin chào bạn',
      confidence: 0.96,
      words: [
        { w: 'Xin', start: 0.1, end: 0.3 },
        { w: 'chào', start: 0.35, end: 0.6 },
        { w: 'bạn', start: 0.65, end: 0.9 }
      ]
    });
  });

  // POST /v1/speech/synthesize
  server.post('/speech/synthesize', async (request, reply) => {
    if (await settings.paused('tts')) {
      return reply.status(503).send({ error: 'tts_provider_not_configured', message: 'Tính năng đọc văn bản đang tạm ngưng' });
    }
    const body = parseOr400(SynthesizeRequestSchema, request.body, reply);
    if (!body) return reply;

    await pipeline.consume(request, 'tts', body.text.length);
    // Chưa có Provider => TTSCacheProxy ném 503 tts_provider_not_configured, client tự xử lý,
    // thay vì trả về một URL âm thanh giả không tồn tại như trước.
    // Có nhà cung cấp TTS (GĐ2): giọng do nhà cung cấp quyết định => khóa cache theo model/giọng/prompt, để trùng
    // với tệp script đã dựng sẵn (tệp có sẵn thì không gọi nhà cung cấp, không tốn hạn mức).
    const params = tts ? { ...body, voiceId: ttsVoiceId(tts, body.dialect), speed: 1 } : body;
    const { audioUrl: url, cached } = await ttsCache.getAudio(params);
    const base = config.PUBLIC_BASE_URL ?? `${request.protocol}://${request.headers.host ?? 'localhost'}`;
    const audioUrl = url.startsWith('/') ? new URL(url, base).toString() : url;
    return respond(SynthesizeResponseSchema, {
      audioUrl,
      durationMs: Math.max(500, body.text.length * 70),
      cached
    });
  });

  // GET /v1/speech/voices
  server.get('/speech/voices', async () =>
    respond(VoiceListResponseSchema, [
      { id: 'vi-VN-Standard-A', name: 'Giọng Nữ Bắc (Hà Nội)', dialect: 'north' },
      { id: 'vi-VN-Standard-B', name: 'Giọng Nam Bắc (Hà Nội)', dialect: 'north' },
      { id: 'vi-VN-Standard-C', name: 'Giọng Nữ Nam (Sài Gòn)', dialect: 'south' },
      { id: 'vi-VN-Standard-D', name: 'Giọng Nữ Trung (Huế)', dialect: 'central' }
    ])
  );

  // POST /v1/speech/assess (A3 + A2) — multipart: file "audio" + expectedText (bắt buộc).
  // STT chép lời KHÔNG được biết câu mẫu (tránh "nghe theo đáp án"); so khớp âm tiết + A2 làm ở Gateway.
  server.post('/speech/assess', audioLimit, async (request, reply) => {
    if (await settings.paused('stt')) {
      return reply.status(503).send({ error: 'stt_disabled', message: 'Nhận diện giọng nói đang tạm ngưng' });
    }
    const upload = await readAudioUpload(request, reply, audioLimit.bodyLimit);
    const expectedText = upload.fields.expectedText;
    if (!expectedText) throw new GatewayError(400, 'missing_expected_text', 'Thiếu trường expectedText (câu cần đọc)');
    const seconds = Math.max(1, Math.ceil(upload.durationSec));
    const wav = upload.mimetype.includes('wav') || upload.mimetype === 'audio/wave' ? decodeWavPcm(new Uint8Array(upload.bytes.buffer, upload.bytes.byteOffset, upload.bytes.byteLength)) : null;
    let transcript: string | null = null;
    const activeStt = await sttForConsent(request, upload.fields.voiceConsent);
    if (activeStt) transcript = (await pipeline.run(request, [['stt', seconds]], () => activeStt.transcribe({ bytes: upload.bytes, mimetype: upload.mimetype }))).text;
    else await pipeline.consume(request, 'stt', seconds);
    const assessment = assessPronunciation({ expectedText, transcript, pcm: wav?.pcm ?? null, sampleRate: wav?.sampleRate ?? 16000 });
    if (!assessment.mock && await settings.enabled('diligence')) {
      const slot = XpSpeechSlot.safeParse({ run: upload.fields.run, slot: upload.fields.slot });
      if (slot.success) {
        try {
          await recordXpVoice(await db.get(), requireUserId(request), slot.data, 'speak',
            q => q.kind === 'speak' && q.text.normalize('NFC') === expectedText.normalize('NFC')
              ? Math.round(assessment.score) >= SPEAK_PASS : undefined, clock);
        } catch { /* XP không được đổi phản hồi bài nói hoặc ghi log âm thanh. */ }
      }
    }
    return respond(AssessResponseSchema, { ...assessment, remaining: await pipeline.remaining(request) });
  });
};
