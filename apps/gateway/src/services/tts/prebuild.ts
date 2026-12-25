/**
 * Dựng sẵn âm thanh khóa học theo miền (D9). Chạy được nhiều lần:
 *  - tệp đã `ok` => bỏ qua; `unverified` (đã tổng hợp nhưng chưa kiểm lại) => chỉ kiểm lại, KHÔNG tổng hợp lại;
 *  - `rejected` (STT nghe ra khác nguyên văn: model đọc sai/thêm từ) => tổng hợp lại tới `maxTries` lần rồi thôi;
 *  - TTS hết hạn mức (429) hoặc STT kiểm lại lỗi (vd. 503 llm_busy) => dừng êm, lưu trạng thái, lần sau chạy tiếp.
 * Luật duyệt TỰ ĐỘNG (quyết định 19/11: giọng mẫu ba miền là giọng chuẩn, không cần người nghe):
 *  - từ đơn (1 âm tiết) => tin giọng mẫu: STT chép âm tiết đứng riêng rất kém (đo F0: model đọc đúng thanh);
 *  - câu => lời STT phải khớp nguyên văn, HOẶC khớp khi bỏ dấu thanh (STT nghe thanh Huế/giọng miền kém; lỗi cần
 *    bắt ở câu là model đọc thiếu/thừa/đổi chữ). Không khớp => tạo lại tới `maxTries`; vẫn không khớp => loại hẳn
 *    (không vào manifest, client đọc bằng TTS của máy).
 * Manifest gói chỉ gồm tệp `ok`.
 * `humanReview` (tùy chọn, `--human-review`): tệp tổng hợp xong ở trạng thái `review`, KHÔNG vào manifest cho tới khi
 * người nghe duyệt (`approveReviewed`). Tắt chế độ này thì tệp `review` cũ được kiểm lại theo luật tự động.
 */
import type { AudioPack } from '@vietlearning/contracts';
import { ttsCacheKey } from '../../cache/TTSCacheProxy.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import type { SttProvider } from '../../providers/stt.js';
import { ttsVoiceId, type Dialect, type TtsProvider } from '../../providers/tts.js';
import { baseOf, syllables } from '../assessment/text.js';
import type { FileAudioStore } from './audioStore.js';
import { rimeReading, spokenWords, synthesisParts } from './prebuildText.js';
import { decodeWavPcm } from '@vietlearning/audio-dsp';
import { joinWavs } from './prebuildWav.js';

export type EntryStatus = 'ok' | 'rejected' | 'unverified' | 'review';

export interface StateEntry {
  text: string;
  status: EntryStatus;
  /** lời STT chép được ở lần kiểm gần nhất */
  heard?: string;
  /** số lần đã tổng hợp (với vế: trong lượt dựng hiện tại) */
  tries: number;
  /** câu đã qua một lượt dựng theo vế */
  byPart?: true;
  /** lượt dựng của câu chứa vế */
  partRound?: number;
}

export interface PrebuildOptions {
  pack: string;
  dialect: Dialect;
  texts: readonly string[];
  tts: TtsProvider;
  stt: SttProvider;
  store: FileAudioStore;
  /** số lần tổng hợp tối đa cho một câu bị loại */
  maxTries?: number;
  /** tối đa số lần gọi TTS trong lần chạy này */
  limit?: number;
  log?: (line: string) => void;
  /** cần người nghe duyệt từng tệp (không dùng STT làm trọng tài) */
  humanReview?: boolean;
  /** từ đơn: tin giọng mẫu, bỏ qua STT (chỉ kiểm rẻ WAV không rỗng/không im lặng); mặc định tắt */
  skipSingleWordStt?: boolean;
}

export interface PrebuildSummary {
  total: number;
  ok: number;
  rejected: number;
  unverified: number;
  review: number;
  missing: number;
  synthesized: number;
  verified: number;
  stoppedBy: null | 'tts-quota' | 'tts-error' | 'stt-error' | 'limit';
  rejectedList: { text: string; heard: string }[];
}

const southWord = (word: string) => word === 'ngàn' ? 'nghìn' : word;

function matches(expected: string[], actual: string[], dialect?: Dialect, ignoreTones = false): boolean {
  if (expected.length !== actual.length) return false;
  const form = (word: string) => ignoreTones ? baseOf(word) : word;
  return expected.every((word, i) => {
    const heard = actual[i];
    return form(word) === form(heard) ||
      (dialect === 'south' && form(southWord(word)) === form(southWord(heard)));
  });
}

export const matchesVerbatim = (text: string, heard: string, dialect?: Dialect) =>
  matches(spokenWords(text), spokenWords(heard), dialect);

export const matchesIgnoringTones = (text: string, heard: string, dialect?: Dialect) =>
  matches(spokenWords(text), spokenWords(heard), dialect, true);

/** Từ đơn (một tiếng, chỉ gồm chữ cái): luật tin giọng mẫu dùng chung cho autoVerdict và bỏ qua STT. */
const isSingleWord = (text: string): boolean => {
  const words = spokenWords(text);
  return words.length === 1 && /^\p{L}+$/u.test(words[0]);
};

/** Kiểm rẻ WAV từ đơn: phần tiếng 0,1–4 giây và biên độ lớn nhất ≥ 1% thang đo. */
function wavLooksSane(wav: Uint8Array): boolean {
  const decoded = decodeWavPcm(wav);
  if (!decoded?.pcm.length) return false;
  const { pcm, sampleRate } = decoded;
  let peak = 0;
  for (const x of pcm) peak = Math.max(peak, Math.abs(x));
  if (peak < 0.01) return false;
  // phần tiếng = đoạn từ mẫu đầu đến mẫu cuối vượt ngưỡng 1% (bỏ khoảng lặng hai đầu)
  let first = 0;
  let last = pcm.length - 1;
  while (Math.abs(pcm[first]) < 0.01) first++;
  while (Math.abs(pcm[last]) < 0.01) last--;
  const seconds = (last - first + 1) / sampleRate;
  return seconds >= 0.1 && seconds <= 4;
}

/** Luật duyệt tự động: 'ok' | 'retry' (tạo lại) */
export function autoVerdict(text: string, heard: string, dialect?: Dialect): { ok: boolean; why: string } {
  const expected = spokenWords(rimeReading(text) ?? text);
  const actual = spokenWords(heard);
  if (matches(expected, actual, dialect)) return { ok: true, why: 'khớp nguyên văn' };
  if (isSingleWord(text)) return { ok: true, why: 'từ đơn: tin giọng mẫu' };
  if (matches(expected, actual, dialect, true)) return { ok: true, why: 'khớp chữ, lệch thanh do STT' };
  return { ok: false, why: 'sai chữ' };
}

// Chỉ đổi khóa của câu được tổng hợp theo vế. Manifest vẫn tra theo nguyên văn.
function audioKey(text: string, dialect: Dialect, tts: TtsProvider, segmented: boolean): string {
  const rime = rimeReading(text) !== null ? '/rime-v1' : '';
  const voiceId = ttsVoiceId(tts, dialect) + (segmented ? '/clauses-v1' : '') + rime;
  return ttsCacheKey({ text, voiceId, speed: 1, dialect });
}

export function prebuildAudioKey(text: string, dialect: Dialect, tts: TtsProvider): string {
  return audioKey(text, dialect, tts, synthesisParts(text).length > 1);
}

export async function runPrebuild(o: PrebuildOptions): Promise<PrebuildSummary> {
  const log = o.log ?? (() => undefined);
  const maxTries = o.maxTries ?? 2;
  const stateName = `state/${o.pack}-${o.dialect}.json`;
  const state = (await o.store.readJson<Record<string, StateEntry>>(stateName)) ?? {};
  const save = () => o.store.writeJson(stateName, state);

  let synthesized = 0;
  let ttsCalls = 0;
  let verified = 0;
  let stoppedBy: PrebuildSummary['stoppedBy'] = null;

  const transcribe = async (text: string, wav: Uint8Array | null) => {
    if (!wav) throw new Error('Không tìm thấy WAV để kiểm');
    const input = syllables(text).length <= 2 ? joinWavs([wav], 0, 0.5) : wav;
    return (await o.stt.transcribe({ bytes: Buffer.from(input), mimetype: 'audio/wav' })).text;
  };
  const stopTts = (text: string, err: unknown) => {
    stoppedBy = err instanceof GatewayError && err.code === 'tts_quota_exhausted' ? 'tts-quota' : 'tts-error';
    log(`DỪNG (${stoppedBy}) ở “${text}”: ${(err as Error).message}`);
  };
  const stopStt = (text: string, err: unknown) => {
    stoppedBy = 'stt-error';
    log(`DỪNG (stt-error) khi kiểm “${text}”: ${(err as Error).message} — để lại unverified`);
  };

  sentences: for (const raw of o.texts) {
    const text = raw.normalize('NFC').trim();
    const spoken = rimeReading(text) ?? text;
    const parts = synthesisParts(spoken);
    const key = audioKey(text, o.dialect, o.tts, parts.length > 1);
    const st = state[key];
    const onDisk = await o.store.has(key);
    if (st?.status === 'ok' && onDisk) continue;
    if (st?.status === 'review' && onDisk && o.humanReview) continue;
    if (parts.length > 1 && !o.humanReview) {
      // Cho câu bị loại theo cách cũ thêm một lượt dựng theo vế.
      if (st?.status === 'rejected' && st.byPart && st.tries >= maxTries) continue;
      const chunks: Uint8Array[] = [];
      const heardParts: string[] = [];
      let rejectedHeard: string | undefined;
      const callsBefore = ttsCalls;
      const round = (st?.tries ?? 0) + 1;
      const partVoiceId = `${ttsVoiceId(o.tts, o.dialect)}/clause-v1/${key}`;
      for (const part of parts) {
        const partKey = ttsCacheKey({ text: part, voiceId: partVoiceId, speed: 1, dialect: o.dialect });
        let entry = state[partKey];
        let attempts = entry?.partRound === round ? entry.tries : 0;
        const pending = entry?.status === 'unverified' && entry.partRound === round;
        let wav: Uint8Array | null = entry?.status === 'ok' || pending
          ? await o.store.read(partKey) : null;
        // Giữ số lần thử khi dừng giữa lượt vì giới hạn TTS hoặc lỗi nhà cung cấp.
        while (!(entry?.status === 'ok' && wav) && (wav || attempts < maxTries)) {
          if (!wav) {
            if (o.limit !== undefined && ttsCalls >= o.limit) {
              stoppedBy = 'limit';
              break sentences;
            }
            try {
              ttsCalls++;
              wav = (await o.tts.synthesize({ text: part, dialect: o.dialect })).wav;
            } catch (err) {
              stopTts(part, err);
              break sentences;
            }
            // Lưu WAV trước khi kiểm để lần sau tiếp tục nếu STT lỗi.
            await o.store.write(partKey, wav);
            state[partKey] = entry = { text: part, status: 'unverified', tries: ++attempts, partRound: round };
            await save();
          }
          let heard: string;
          try {
            heard = await transcribe(part, wav);
            verified++;
          } catch (err) {
            stopStt(part, err);
            break sentences;
          }
          const v = autoVerdict(part, heard, o.dialect);
          state[partKey] = entry = { ...entry, status: v.ok ? 'ok' : 'rejected', heard };
          await save();
          log(`${v.ok ? 'ĐẠT ' : 'LOẠI'} vế “${part}” (${v.why})${v.ok ? '' : ` — nghe ra “${heard}”`}`);
          if (!v.ok) wav = null;
        }
        if (wav && entry?.status === 'ok') {
          chunks.push(wav);
          heardParts.push(entry.heard ?? '');
        } else {
          rejectedHeard ??= entry?.heard ?? '';
        }
      }
      if (rejectedHeard === undefined) {
        let wav: Uint8Array;
        try {
          wav = joinWavs(chunks, 0.2);
        } catch (err) {
          stopTts(text, err);
          break;
        }
        await o.store.write(key, wav);
      }
      if (ttsCalls > callsBefore) synthesized++;
      state[key] = {
        text, status: rejectedHeard === undefined ? 'ok' : 'rejected',
        heard: rejectedHeard ?? heardParts.join(' '), tries: round, byPart: true,
      };
      await save();
      continue;
    }
    // Có thể cứu bản bị loại bởi luật so cũ mà không cần gọi lại TTS/STT.
    if (!o.humanReview && st?.status === 'rejected' && st.tries > 0 && st.heard && onDisk &&
        autoVerdict(text, st.heard, o.dialect).ok) {
      state[key] = { ...st, status: 'ok' };
      await save();
      continue;
    }
    if (st?.status === 'rejected' && st.tries >= maxTries) continue;

    let wav: Uint8Array | null = null;
    // tệp `review` cũ (khi đã tắt humanReview) => chỉ kiểm lại, không tổng hợp lại
    if (!((st?.status === 'unverified' || st?.status === 'review') && onDisk)) {
      if (o.limit !== undefined && ttsCalls + parts.length > o.limit) {
        stoppedBy = 'limit';
        break;
      }
      try {
        const chunks: Uint8Array[] = [];
        for (const part of parts) {
          ttsCalls++;
          chunks.push((await o.tts.synthesize({ text: rimeReading(text) ?? part, dialect: o.dialect })).wav);
        }
        wav = chunks.length > 1 ? joinWavs(chunks, 0.2) : chunks[0];
      } catch (err) {
        stopTts(text, err);
        break;
      }
      synthesized++;
      await o.store.write(key, wav);
      state[key] = { text, status: 'unverified', tries: (st?.tries ?? 0) + 1 };
      await save();
    } else {
      wav = await o.store.read(key);
    }

    if (o.humanReview) {
      let heard: string | undefined;
      try {
        heard = await transcribe(text, wav);
      } catch {
        /* chỉ để tham khảo */
      }
      state[key] = { ...state[key], text, status: 'review', heard };
      log(`CHỜ NGHE “${text}”${heard ? ` — STT: “${heard}”` : ''}`);
      await save();
      continue;
    }

    if (o.skipSingleWordStt && isSingleWord(text)) {
      const sane = wav !== null && wavLooksSane(wav);
      state[key] = { ...state[key], text, status: sane ? 'ok' : 'rejected', ...(sane ? {} : { heard: '' }) };
      log(sane ? `ĐẠT “${text}” (từ đơn: tin giọng mẫu, không chạy STT)` : `LOẠI “${text}” (WAV rỗng, im lặng hoặc quá dài)`);
      await save();
      continue;
    }

    try {
      const heard = await transcribe(text, wav);
      verified++;
      const v = autoVerdict(text, heard, o.dialect);
      state[key] = { ...state[key], text, status: v.ok ? 'ok' : 'rejected', heard };
      log(`${v.ok ? 'ĐẠT ' : 'LOẠI'} “${text}” (${v.why})${v.ok ? '' : ` — nghe ra “${heard}”`}`);
    } catch (err) {
      stopStt(text, err);
      await save();
      break;
    }
    await save();
  }

  // Manifest: chỉ tệp đã kiểm đạt
  const items: Record<string, string> = {};
  const counts = { ok: 0, rejected: 0, unverified: 0, review: 0, missing: 0 };
  const rejectedList: PrebuildSummary['rejectedList'] = [];
  for (const raw of o.texts) {
    const text = raw.normalize('NFC').trim();
    const key = prebuildAudioKey(text, o.dialect, o.tts);
    const st = state[key];
    if (!st) counts.missing++;
    else counts[st.status]++;
    if (st?.status === 'ok') items[text] = key;
    if (st?.status === 'rejected') rejectedList.push({ text, heard: st.heard ?? '' });
  }
  const pack: AudioPack = { version: 1, pack: o.pack, dialect: o.dialect, model: o.tts.model, voice: o.tts.voiceFor?.(o.dialect) ?? o.tts.voice, items };
  await o.store.writeJson(`packs/${o.pack}-${o.dialect}.json`, pack);

  return { total: o.texts.length, ...counts, synthesized, verified, stoppedBy, rejectedList };
}

/**
 * Người nghe đã duyệt (vd. giọng Trung): chuyển các tệp `review` sang `ok`, trừ những câu trong `reject`
 * (bị đánh dấu đọc sai => `rejected`, lần chạy sau tổng hợp lại). Gọi runPrebuild lại để ghi manifest.
 */
export async function approveReviewed(
  store: FileAudioStore, pack: string, dialect: Dialect, reject: readonly string[] = [], currentKeys?: ReadonlySet<string>
) {
  const stateName = `state/${pack}-${dialect}.json`;
  const state = (await store.readJson<Record<string, StateEntry>>(stateName)) ?? {};
  const bad = new Set(reject.map((t) => t.normalize('NFC').trim()));
  let approved = 0;
  let rejected = 0;
  for (const [key, st] of Object.entries(state)) {
    if (st.status !== 'review' || (currentKeys && !currentKeys.has(key))) continue;
    if (bad.has(st.text)) {
      st.status = 'rejected';
      st.tries = 0; // người nghe loại => cho tạo lại đủ lượt
      rejected++;
    } else {
      st.status = 'ok';
      approved++;
    }
  }
  await store.writeJson(stateName, state);
  return { approved, rejected };
}
