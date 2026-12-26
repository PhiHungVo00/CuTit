/**
 * Dựng sẵn âm thanh khóa học theo miền (D9). Chạy được nhiều lần:
 *  - tệp đã `ok` => bỏ qua; `unverified` (đã tổng hợp nhưng chưa kiểm lại) => chỉ kiểm lại, KHÔNG tổng hợp lại;
 *  - `rejected` => xét lại WAV còn lưu trước khi tổng hợp lại tới `maxTries`;
 *  - TTS hết hạn mức (429) hoặc STT kiểm lại lỗi (vd. 503 llm_busy) => dừng êm, lưu trạng thái, lần sau chạy tiếp.
 * Luật duyệt TỰ ĐỘNG (quyết định 19/11: giọng mẫu ba miền là giọng chuẩn, không cần người nghe):
 *  - từ đơn (1 âm tiết) => tin giọng mẫu: STT chép âm tiết đứng riêng rất kém (đo F0: model đọc đúng thanh);
 *  - câu => so nguyên văn, bỏ dấu thanh, xét cặp từ địa phương và tên riêng được khai báo.
 *    Nếu vẫn lệch, có thể nghe lại bằng STT thứ hai. Chỉ tệp đạt mới được đưa vào manifest.
 * Manifest gói chỉ gồm tệp `ok`.
 * `humanReview` (tùy chọn, `--human-review`): tệp tổng hợp xong ở trạng thái `review`, KHÔNG vào manifest cho tới khi
 * người nghe duyệt (`approveReviewed`). Tắt chế độ này thì tệp `review` cũ được kiểm lại theo luật tự động.
 */
import type { AudioPack } from '@vietlearning/contracts';
import { setTimeout as delay } from 'node:timers/promises';
import { ttsCacheKey } from '../../cache/TTSCacheProxy.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { LlmProviderError } from '../../providers/llm.js';
import type { SttAudio, SttProvider } from '../../providers/stt.js';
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
  /** lời STT chính chép được từ WAV hiện tại */
  heard?: string;
  heard2?: string;
  checkedBy?: 'whisper' | 'gemini';
  rule?: string;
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
  /** Dùng chung cho tất cả gói/miền trong một lượt chạy. */
  stt2?: SecondListener;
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
  passedBy: Record<string, number>;
  stoppedBy: null | 'tts-quota' | 'tts-error' | 'stt-error' | 'limit';
  rejectedList: { text: string; heard: string }[];
}

const southWord = (word: string) => word === 'ngàn' ? 'nghìn' : word;

// Chỉ cho phép máy nghe đổi chính xác từ địa phương sang từ phổ thông, theo một chiều.
const DIALECT_WORDS: ReadonlyMap<string, string> = new Map([
  ['ni', 'này'], ['nì', 'này'], ['mô', 'đâu'], ['chi', 'gì'],
  ['mạ', 'mẹ'], ['răng', 'sao'], ['rứa', 'vậy'], ['tê', 'kia'],
]);
const PROPER_NAMES = ['Bé Cu Tít'];
const NAME_WORDS = PROPER_NAMES.map(spokenWords);

function namePositions(expected: string[]): Set<number> {
  const positions = new Set<number>();
  for (const name of NAME_WORDS) {
    for (let start = 0; start <= expected.length - name.length; start++) {
      if (name.every((word, offset) => word === expected[start + offset])) {
        name.forEach((_, offset) => positions.add(start + offset));
      }
    }
  }
  if (positions.size === expected.length) positions.clear();
  return positions;
}

function matches(expected: string[], actual: string[], dialect?: Dialect, {
  ignoreTones = false, dialectWords = true, names,
}: { ignoreTones?: boolean; dialectWords?: boolean; names?: ReadonlySet<number> } = {}): boolean {
  if (expected.length !== actual.length) return false;
  const form = (word: string) => ignoreTones ? baseOf(word) : word;
  return expected.every((word, i) => {
    const heard = actual[i];
    return names?.has(i) || form(word) === form(heard) ||
      (dialectWords && DIALECT_WORDS.get(word) === heard) ||
      (dialect === 'south' && form(southWord(word)) === form(southWord(heard)));
  });
}

export const matchesVerbatim = (text: string, heard: string, dialect?: Dialect) =>
  matches(spokenWords(text), spokenWords(heard), dialect, { names: namePositions(spokenWords(text)) });

export const matchesIgnoringTones = (text: string, heard: string, dialect?: Dialect) =>
  matches(spokenWords(text), spokenWords(heard), dialect, { ignoreTones: true, names: namePositions(spokenWords(text)) });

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
export function autoVerdict(text: string, heard: string, dialect?: Dialect, useNewRules = true): { ok: boolean; why: string } {
  const expected = spokenWords(rimeReading(text) ?? text);
  const actual = spokenWords(heard);
  if (matches(expected, actual, dialect, { dialectWords: false })) return { ok: true, why: 'khớp nguyên văn' };
  if (useNewRules && matches(expected, actual, dialect)) return { ok: true, why: 'cặp từ địa phương' };
  if (isSingleWord(text)) return { ok: true, why: 'từ đơn: tin giọng mẫu' };
  if (matches(expected, actual, dialect, { ignoreTones: true, dialectWords: false })) {
    return { ok: true, why: 'khớp chữ, lệch thanh do STT' };
  }
  if (useNewRules) {
    if (matches(expected, actual, dialect, { ignoreTones: true })) return { ok: true, why: 'cặp từ địa phương' };
    const names = namePositions(expected);
    if (names.size && matches(expected, actual, dialect, { ignoreTones: true, names })) {
      return { ok: true, why: 'tên riêng' };
    }
  }
  return { ok: false, why: 'sai chữ' };
}

type SecondListener = (audio: SttAudio) => Promise<string | undefined>;

/** Hai STT nhận cùng WAV đã đệm lặng cho cụm ngắn, không nhận văn bản mong đợi. */
export function prebuildSttAudio(text: string, wav: Uint8Array): SttAudio {
  const input = syllables(text).length <= 2 ? joinWavs([wav], 0, 0.5) : wav;
  return { bytes: Buffer.from(input), mimetype: 'audio/wav' };
}

/** Giữ giới hạn theo cả lượt CLI, kể cả khi đổi gói hoặc miền. */
export function createSecondListener(stt: SttProvider, delayMs = 4000, warn: (line: string) => void = console.warn): SecondListener {
  let disabled = false;
  let nextCallAt = 0;
  return async (audio) => {
    if (disabled) return;
    const wait = nextCallAt - Date.now();
    if (wait > 0) await delay(wait);
    try {
      return (await stt.transcribe(audio)).text;
    } catch (err) {
      const upstream = err instanceof LlmProviderError ? err.upstreamStatus : undefined;
      const quota = upstream === 429 || upstream === 402 ||
        (err instanceof GatewayError && (err.statusCode === 429 || err.code.includes('quota')));
      if (quota) {
        disabled = true;
        warn('Gemini báo giới hạn lượt gọi hoặc hết hạn mức. Dừng STT thứ hai cho phần còn lại của lượt.');
      } else {
        warn('Gemini chép lời thất bại. Giữ kết quả kiểm của STT chính.');
      }
    } finally {
      nextCallAt = Date.now() + delayMs;
    }
  };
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

  const primary = o.stt.name === 'gemini-stt' ? 'gemini' : 'whisper';
  const check = async (entry: StateEntry, wav: Uint8Array | null): Promise<StateEntry> => {
    if (!wav) throw new Error('Không tìm thấy WAV để kiểm');
    let { heard, heard2 } = entry;
    // Mỗi WAV chỉ cần một bản chép lời từ từng STT. Dùng lại bản chép khi xét theo luật mới.
    const audio = () => prebuildSttAudio(entry.text, wav);
    if (heard === undefined) {
      heard = (await o.stt.transcribe(audio())).text;
      verified++;
    }
    const first = autoVerdict(entry.text, heard, o.dialect);
    if (first.ok) return { ...entry, status: 'ok', heard, heard2, checkedBy: primary, rule: first.why };
    heard2 ??= await o.stt2?.(audio());
    if (heard2 !== undefined) {
      const second = autoVerdict(entry.text, heard2, o.dialect);
      if (second.ok) return { ...entry, status: 'ok', heard, heard2, checkedBy: 'gemini', rule: second.why };
    }
    return { ...entry, status: 'rejected', heard, heard2, checkedBy: undefined, rule: undefined };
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
    // WAV cũ của câu nhiều vế có thể dùng khóa trước khi áp dụng cách dựng theo vế.
    const oldKey = !st && parts.length > 1 ? audioKey(text, o.dialect, o.tts, false) : key;
    const old = state[oldKey];
    // Với câu bị loại theo vế, bản chép thuộc về vế; kiểm lại các WAV vế ở nhánh bên dưới.
    if (!o.humanReview && old?.status === 'rejected' && !old.byPart && old.tries > 0) {
      const wav = await o.store.has(oldKey) ? await o.store.read(oldKey) : null;
      if (wav) {
        try {
          const wasWavRejected = isSingleWord(text) && old.heard === '';
          const checked = wasWavRejected || (o.skipSingleWordStt && isSingleWord(text))
            ? wavLooksSane(wav) ? { ...old, status: 'ok' as const, rule: 'từ đơn: WAV có tiếng' } : old
            : await check(old, wav);
          if (checked.status === 'ok') {
            if (oldKey !== key) await o.store.write(key, wav);
            state[key] = checked;
          } else {
            state[oldKey] = checked;
          }
          await save();
          if (checked.status === 'ok') continue;
        } catch (err) {
          stopStt(text, err);
          break;
        }
      }
    }
    if (parts.length > 1 && !o.humanReview) {
      // Cho câu bị loại theo cách cũ thêm một lượt dựng theo vế.
      const canSynthesize = !(st?.status === 'rejected' && st.byPart && st.tries >= maxTries);
      const chunks: Uint8Array[] = [];
      const checkedParts: StateEntry[] = [];
      const secondaryHeard: string[] = [];
      let rejectedHeard: string | undefined;
      const callsBefore = ttsCalls;
      const round = (st?.tries ?? 0) + 1;
      const partVoiceId = `${ttsVoiceId(o.tts, o.dialect)}/clause-v1/${key}`;
      for (const part of parts) {
        const partKey = ttsCacheKey({ text: part, voiceId: partVoiceId, speed: 1, dialect: o.dialect });
        let entry = state[partKey];
        let attempts = entry?.partRound === round ? entry.tries : 0;
        const pending = entry?.status === 'unverified' && entry.partRound === round;
        let wav: Uint8Array | null = entry?.status === 'ok' || entry?.status === 'rejected' || pending
          ? await o.store.read(partKey) : null;
        if (entry?.status === 'rejected' && wav) {
          try {
            state[partKey] = entry = await check(entry, wav);
            await save();
          } catch (err) {
            stopStt(part, err);
            break sentences;
          }
          if (entry.status === 'rejected') wav = null;
        }
        // Giữ số lần thử khi dừng giữa lượt vì giới hạn TTS hoặc lỗi nhà cung cấp.
        while (!(entry?.status === 'ok' && wav) && (wav || (canSynthesize && attempts < maxTries))) {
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
          try {
            state[partKey] = entry = await check(entry, wav);
          } catch (err) {
            stopStt(part, err);
            break sentences;
          }
          await save();
          if (entry.status === 'ok') log(`ĐẠT vế “${part}” (${entry.rule})`);
          else {
            log(`LOẠI vế “${part}” — nghe ra “${entry.heard}”`);
            wav = null;
          }
        }
        if (wav && entry?.status === 'ok') {
          chunks.push(wav);
          checkedParts.push(entry);
        } else {
          rejectedHeard ??= entry?.heard ?? '';
        }
        if (entry?.heard2 !== undefined) secondaryHeard.push(entry.heard2);
      }
      if (rejectedHeard !== undefined && !canSynthesize) continue;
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
      const rules = [...new Set(checkedParts.flatMap((part) => part.rule ? [part.rule] : []))];
      const checkedBy = checkedParts.some((part) => part.checkedBy === 'gemini') ? 'gemini'
        : checkedParts.some((part) => part.checkedBy === 'whisper') ? 'whisper' : undefined;
      state[key] = {
        text, status: rejectedHeard === undefined ? 'ok' : 'rejected',
        heard: rejectedHeard ?? checkedParts.map((part) => part.heard ?? '').join(' '),
        tries: canSynthesize ? round : st!.tries, byPart: true,
        heard2: secondaryHeard.length ? secondaryHeard.join(' ') : undefined,
        ...(rejectedHeard === undefined && {
          checkedBy, rule: rules.length ? rules.join(' + ') : undefined,
        }),
      };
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
        if (wav) heard = (await o.stt.transcribe(prebuildSttAudio(text, wav))).text;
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
      state[key] = { ...state[key], text, status: sane ? 'ok' : 'rejected', ...(sane ? { rule: 'từ đơn: WAV có tiếng' } : { heard: '' }) };
      log(sane ? `ĐẠT “${text}” (từ đơn: tin giọng mẫu, không chạy STT)` : `LOẠI “${text}” (WAV rỗng, im lặng hoặc quá dài)`);
      await save();
      continue;
    }

    try {
      const checked = await check({ ...state[key], text, heard: undefined }, wav);
      state[key] = checked;
      if (checked.status === 'ok') log(`ĐẠT “${text}” (${checked.rule})`);
      else log(`LOẠI “${text}” — nghe ra “${checked.heard}”`);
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
  const passedBy: PrebuildSummary['passedBy'] = {};
  for (const raw of o.texts) {
    const text = raw.normalize('NFC').trim();
    const key = prebuildAudioKey(text, o.dialect, o.tts);
    const st = state[key];
    if (!st) counts.missing++;
    else counts[st.status]++;
    if (st?.status === 'ok') {
      items[text] = key;
      const method = [st.checkedBy, st.rule].filter(Boolean).join(' · ') || 'duyệt trước đó';
      passedBy[method] = (passedBy[method] ?? 0) + 1;
    }
    if (st?.status === 'rejected') rejectedList.push({ text, heard: st.heard ?? '' });
  }
  const pack: AudioPack = { version: 1, pack: o.pack, dialect: o.dialect, model: o.tts.model, voice: o.tts.voiceFor?.(o.dialect) ?? o.tts.voice, items };
  await o.store.writeJson(`packs/${o.pack}-${o.dialect}.json`, pack);

  return { total: o.texts.length, ...counts, synthesized, verified, passedBy, stoppedBy, rejectedList };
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
