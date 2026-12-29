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
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ttsCacheKey } from '../../cache/TTSCacheProxy.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { LlmProviderError } from '../../providers/llm.js';
import type { SttAudio, SttProvider } from '../../providers/stt.js';
import { ttsVoiceId, type Dialect, type TtsProvider } from '../../providers/tts.js';
import { alignSyllables } from '../assessment/align.js';
import { baseOf, syllables } from '../assessment/text.js';
import { KEY_RE, PACK_FILE_RE, type FileAudioStore } from './audioStore.js';
import { rimeReading, spokenWords, synthesisParts } from './prebuildText.js';
import { decodeWavPcm } from '@vietlearning/audio-dsp';
import { joinWavs } from './prebuildWav.js';

export type EntryStatus = 'ok' | 'rejected' | 'unverified' | 'review';

function packFileName(pack: string, dialect: Dialect): string {
  const file = `${pack}-${dialect}.json`;
  if (!PACK_FILE_RE.test(file)) throw new Error('Tên gói âm thanh hoặc miền không hợp lệ');
  return file;
}

/** Chỉ nhận các gói trong danh sách khóa học, trước khi CLI mở kho tệp. */
export function selectPrebuildPacks(requested: string, known: readonly string[]): string[] {
  for (const pack of known) packFileName(pack, 'north');
  if (requested === 'all') return [...known];
  if (!known.includes(requested)) throw new Error('Gói âm thanh không thuộc danh sách khóa học');
  return [requested];
}

export interface AudioCandidate {
  key: string;
  heard: string;
  heard2?: string;
  score: number;
  /** Chỉ ứng viên v2 mang số thứ tự và băm nội dung; v1 vẫn được lưu để phục hồi riêng. */
  seq?: number;
  wavSha256?: string;
}

export interface StateEntry {
  text: string;
  status: EntryStatus;
  /** lời STT chính chép được từ WAV hiện tại */
  heard?: string;
  heard2?: string;
  checkedBy?: 'whisper' | 'gemini' | 'nguoi-nghe';
  rule?: string;
  /** số lần đã tổng hợp (với vế: trong lượt dựng hiện tại) */
  tries: number;
  /** câu đã qua một lượt dựng theo vế */
  byPart?: true;
  /** lượt dựng của câu chứa vế */
  partRound?: number;
  /** tối đa 3 ứng viên v2 điểm cao nhất; giữ nguyên ứng viên cũ không xác minh được */
  candidates?: AudioCandidate[];
  /** bộ đếm tuần tự ứng viên đã sinh; không đặt lại khi có dữ liệu cũ */
  candidateSeq?: number;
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
  /** số ứng viên muốn thu cho câu bị loại (0 = tắt, mặc định) */
  candidates?: number;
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

const MAX_CANDIDATES = 3;

const baseWords = (text: string) => spokenWords(text).map(baseOf);

/** Tỉ lệ âm tiết khớp (bỏ dấu thanh) giữa câu mong đợi và lời nghe tốt hơn trong hai STT. */
export function candidateMatchScore(expectedText: string, heard: string, heard2?: string): number {
  const expected = baseWords(rimeReading(expectedText) ?? expectedText);
  if (!expected.length) return 0;
  const ratio = (actualText: string) => {
    const actual = baseWords(actualText);
    if (!actual.length) return 0;
    const matched = alignSyllables(expected, actual).filter(
      (pair) => pair.expected !== null && pair.heard !== null && pair.expected === pair.heard
    ).length;
    return matched / Math.max(expected.length, actual.length);
  };
  const best = Math.max(ratio(heard), heard2 !== undefined ? ratio(heard2) : 0);
  return Number(best.toFixed(4));
}

const wavSha256 = (wav: Uint8Array): string => createHash('sha256').update(wav).digest('hex');

function candidateKey(pack: string, text: string, dialect: Dialect, tts: TtsProvider, seq: number, digest: string): string {
  const voiceId = `${ttsVoiceId(tts, dialect)}/cand-v2/${encodeURIComponent(pack)}/${seq}/${digest}`;
  return ttsCacheKey({ text, voiceId, speed: 1, dialect });
}

/** Chỉ khóa v2 có thể chứng minh thuộc chính gói/câu/miền này. Không tin metadata cũ. */
export function isPackCandidate(pack: string, text: string, dialect: Dialect, tts: TtsProvider, c: AudioCandidate): boolean {
  return c !== null && typeof c === 'object' && typeof c.seq === 'number' && Number.isSafeInteger(c.seq) && c.seq > 0
    && typeof c.wavSha256 === 'string' && KEY_RE.test(c.wavSha256)
    && c.key === candidateKey(pack, text, dialect, tts, c.seq, c.wavSha256);
}

function preservedCandidates(pack: string, text: string, dialect: Dialect, tts: TtsProvider, entry: StateEntry | undefined): AudioCandidate[] {
  return (entry?.candidates ?? []).filter((c) => !isPackCandidate(pack, text, dialect, tts, c));
}

/** Giữ metadata ứng viên không xác minh được và bộ đếm, kể cả khi câu đã đạt. */
function carryPreservedCandidates(pack: string, text: string, dialect: Dialect, tts: TtsProvider, entry: StateEntry | undefined):
    Pick<StateEntry, 'candidates' | 'candidateSeq'> {
  const saved = preservedCandidates(pack, text, dialect, tts, entry);
  return {
    ...(saved.length ? { candidates: saved } : {}),
    ...(entry?.candidateSeq !== undefined ? { candidateSeq: entry.candidateSeq } : {}),
  };
}

async function recordCandidate(
  store: FileAudioStore,
  pack: string,
  entry: StateEntry,
  text: string,
  dialect: Dialect,
  tts: TtsProvider,
  wav: Uint8Array,
  heard: string,
  heard2?: string
): Promise<StateEntry> {
  const seq = (entry.candidateSeq ?? entry.candidates?.length ?? 0) + 1;
  const digest = wavSha256(wav);
  const key = candidateKey(pack, text, dialect, tts, seq, digest);
  const candidate: AudioCandidate = {
    key,
    seq,
    wavSha256: digest,
    heard,
    ...(heard2 !== undefined ? { heard2 } : {}),
    score: candidateMatchScore(text, heard, heard2),
  };
  // v1 có thể trùng khóa giữa hai gói; không xóa hoặc lấy điểm của chúng để xếp hạng v2.
  const owned = (entry.candidates ?? []).filter((c) => isPackCandidate(pack, text, dialect, tts, c));
  const preserved = preservedCandidates(pack, text, dialect, tts, entry);
  const sorted = [...owned, candidate].sort((a, b) => b.score - a.score);
  const kept = sorted.slice(0, MAX_CANDIDATES);
  const evicted = sorted.slice(MAX_CANDIDATES);
  if (kept.includes(candidate)) {
    await store.write(key, wav);
  }
  for (const old of evicted) {
    if (old.key !== key && !kept.some((c) => c.key === old.key)) await store.remove(old.key);
  }
  return { ...entry, candidates: [...kept, ...preserved], candidateSeq: seq };
}

async function clearCandidates(store: FileAudioStore, pack: string, text: string, dialect: Dialect, tts: TtsProvider, entry: StateEntry | undefined): Promise<void> {
  for (const c of entry?.candidates ?? []) {
    if (isPackCandidate(pack, text, dialect, tts, c)) await store.remove(c.key);
  }
}

async function writePackManifest(
  store: FileAudioStore,
  packName: string,
  dialect: Dialect,
  texts: readonly string[],
  tts: TtsProvider,
  state: Readonly<Record<string, StateEntry>>,
  write = true
) {
  const items: Record<string, string> = {};
  const counts = { ok: 0, rejected: 0, unverified: 0, review: 0, missing: 0 };
  const rejectedList: PrebuildSummary['rejectedList'] = [];
  const passedBy: PrebuildSummary['passedBy'] = {};
  for (const raw of texts) {
    const text = raw.normalize('NFC').trim();
    const key = prebuildAudioKey(text, dialect, tts);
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
  const pack: AudioPack = {
    version: 1,
    pack: packName,
    dialect,
    model: tts.model,
    voice: tts.voiceFor?.(dialect) ?? tts.voice,
    items,
  };
  if (write) await store.writeJson(`packs/${packFileName(packName, dialect)}`, pack);
  return { ...counts, passedBy, rejectedList };
}

export async function runPrebuild(o: PrebuildOptions): Promise<PrebuildSummary> {
  const log = o.log ?? (() => undefined);
  const maxTries = o.maxTries ?? 2;
  const candidateTarget = Math.max(0, Math.floor(o.candidates ?? 0));
  const stateName = `state/${packFileName(o.pack, o.dialect)}`;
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
      let curState = state[key];
      const seenBefore = curState?.candidateSeq ?? curState?.candidates?.length ?? 0;
      // Cho câu bị loại theo cách cũ thêm một lượt dựng theo vế.
      const normalCanSynth = !(curState?.status === 'rejected' && curState.byPart && curState.tries >= maxTries);
      const extraCandidateRounds = !normalCanSynth && candidateTarget > 0 && seenBefore < candidateTarget
        ? Math.min(candidateTarget - seenBefore, maxTries)
        : 0;
      const canSynthesize = normalCanSynth || extraCandidateRounds > 0;
      const partMaxTries = extraCandidateRounds > 0 ? 1 : maxTries;
      const totalRounds = Math.max(1, extraCandidateRounds);
      const partVoiceId = `${ttsVoiceId(o.tts, o.dialect)}/clause-v1/${key}`;
      for (let candidateRound = 0; candidateRound < totalRounds; candidateRound++) {
        const chunks: Uint8Array[] = [];
        const checkedParts: StateEntry[] = [];
        const candidateChunks: Uint8Array[] = [];
        const candidateEntries: (StateEntry | undefined)[] = [];
        const secondaryHeard: string[] = [];
        let rejectedHeard: string | undefined;
        const callsBefore = ttsCalls;
        const round = (curState?.tries ?? 0) + 1;
        for (const part of parts) {
          const partKey = ttsCacheKey({ text: part, voiceId: partVoiceId, speed: 1, dialect: o.dialect });
          let entry = state[partKey];
          let attempts = entry?.partRound === round ? entry.tries : 0;
          const pending = entry?.status === 'unverified' && entry.partRound === round;
          let wav: Uint8Array | null = entry?.status === 'ok' || entry?.status === 'rejected' || pending
            ? await o.store.read(partKey) : null;
          let lastRejectedWav: Uint8Array | null = null;
          if (entry?.status === 'rejected' && wav) {
            try {
              state[partKey] = entry = await check(entry, wav);
              await save();
            } catch (err) {
              stopStt(part, err);
              break sentences;
            }
            if (entry.status === 'rejected') {
              lastRejectedWav = wav;
              wav = null;
            }
          }
          // Giữ số lần thử khi dừng giữa lượt vì giới hạn TTS hoặc lỗi nhà cung cấp.
          while (!(entry?.status === 'ok' && wav) && (wav || (canSynthesize && attempts < partMaxTries))) {
            if (!wav) {
              if (o.limit !== undefined && ttsCalls >= o.limit) {
                stoppedBy = 'limit';
                break sentences;
              }
              try {
                ttsCalls++;
                const req = candidateTarget > 0
                  ? { text: part, dialect: o.dialect, seed: round * 100 + attempts + 1 }
                  : { text: part, dialect: o.dialect };
                wav = (await o.tts.synthesize(req)).wav;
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
              lastRejectedWav = wav;
              wav = null;
            }
          }
          if (wav && entry?.status === 'ok') {
            chunks.push(wav);
            checkedParts.push(entry);
            candidateChunks.push(wav);
            candidateEntries.push(entry);
          } else {
            rejectedHeard ??= entry?.heard ?? '';
            const fallbackWav = lastRejectedWav ?? wav;
            if (fallbackWav) {
              candidateChunks.push(fallbackWav);
              candidateEntries.push(entry);
            }
          }
          if (entry?.heard2 !== undefined) secondaryHeard.push(entry.heard2);
        }
        if (rejectedHeard !== undefined && !canSynthesize) break;
        if (rejectedHeard === undefined) {
          let wav: Uint8Array;
          try {
            wav = joinWavs(chunks, 0.2);
          } catch (err) {
            stopTts(text, err);
            break sentences;
          }
          await o.store.write(key, wav);
          if (candidateTarget > 0) await clearCandidates(o.store, o.pack, text, o.dialect, o.tts, curState);
        }
        if (ttsCalls > callsBefore) synthesized++;
        const rules = [...new Set(checkedParts.flatMap((part) => part.rule ? [part.rule] : []))];
        const checkedBy = checkedParts.some((part) => part.checkedBy === 'gemini') ? 'gemini'
          : checkedParts.some((part) => part.checkedBy === 'whisper') ? 'whisper' : undefined;
        let nextEntry: StateEntry = {
          text, status: rejectedHeard === undefined ? 'ok' : 'rejected',
          heard: rejectedHeard ?? checkedParts.map((part) => part.heard ?? '').join(' '),
          tries: canSynthesize ? round : curState!.tries, byPart: true,
          heard2: secondaryHeard.length ? secondaryHeard.join(' ') : undefined,
          ...(rejectedHeard === undefined && {
            checkedBy, rule: rules.length ? rules.join(' + ') : undefined,
          }),
          ...(rejectedHeard === undefined
            ? carryPreservedCandidates(o.pack, text, o.dialect, o.tts, curState)
            : curState?.candidates !== undefined ? { candidates: curState.candidates } : {}),
          ...(curState?.candidateSeq !== undefined ? { candidateSeq: curState.candidateSeq } : {}),
        };
        if (rejectedHeard !== undefined && candidateTarget > 0 && candidateChunks.length === parts.length) {
          try {
            const fullWav = joinWavs(candidateChunks, 0.2);
            const fullHeard = candidateEntries.map((part) => part?.heard ?? '').join(' ').trim();
            const anyHeard2 = candidateEntries.some((part) => part?.heard2 !== undefined);
            const fullHeard2 = anyHeard2
              ? candidateEntries.map((part) => part?.heard2 ?? part?.heard ?? '').join(' ').trim()
              : undefined;
            nextEntry = await recordCandidate(o.store, o.pack, nextEntry, text, o.dialect, o.tts, fullWav, fullHeard, fullHeard2);
          } catch {
            /* không ghép được WAV ứng viên thì bỏ qua bước lưu ứng viên */
          }
        }
        state[key] = curState = nextEntry;
        await save();
        if (rejectedHeard === undefined) break;
      }
      continue;
    }
    if (parts.length === 1 && !o.humanReview && candidateTarget > 0) {
      let cur = state[key];
      if ((cur?.status === 'unverified' || cur?.status === 'review') && onDisk) {
        const existingWav = await o.store.read(key);
        if (existingWav) {
          if (o.skipSingleWordStt && isSingleWord(text)) {
            const sane = wavLooksSane(existingWav);
            if (sane) {
              await clearCandidates(o.store, o.pack, text, o.dialect, o.tts, cur);
              cur = { text, status: 'ok', tries: cur.tries, rule: 'từ đơn: WAV có tiếng',
                ...carryPreservedCandidates(o.pack, text, o.dialect, o.tts, cur) };
              state[key] = cur;
              log(`ĐẠT “${text}” (từ đơn: tin giọng mẫu, không chạy STT)`);
              await save();
              continue;
            }
            cur = { ...cur, text, status: 'rejected', heard: '' };
            state[key] = cur;
            log(`LOẠI “${text}” (WAV rỗng, im lặng hoặc quá dài)`);
            await save();
          } else {
            try {
              const checked = await check({ ...cur, text, heard: undefined, heard2: undefined }, existingWav);
              if (checked.status === 'ok') {
                await clearCandidates(o.store, o.pack, text, o.dialect, o.tts, checked);
                const done: StateEntry = { ...checked, candidates: undefined,
                  ...carryPreservedCandidates(o.pack, text, o.dialect, o.tts, checked) };
                state[key] = done;
                log(`ĐẠT “${text}” (${done.rule})`);
                await save();
                continue;
              }
              cur = await recordCandidate(o.store, o.pack, checked, text, o.dialect, o.tts, existingWav, checked.heard ?? '', checked.heard2);
              state[key] = cur;
              log(`LOẠI “${text}” — nghe ra “${cur.heard}”`);
              await save();
            } catch (err) {
              stopStt(text, err);
              await save();
              break;
            }
          }
        }
      }

      const seenBefore = cur?.candidateSeq ?? cur?.candidates?.length ?? 0;
      const triesBefore = cur?.tries ?? 0;
      const maxAttempts = triesBefore < maxTries
        ? maxTries - triesBefore
        : seenBefore < candidateTarget
          ? Math.min(candidateTarget - seenBefore, maxTries)
          : 0;
      if (maxAttempts <= 0) continue;

      let stopped = false;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (o.limit !== undefined && ttsCalls + 1 > o.limit) {
          stoppedBy = 'limit';
          stopped = true;
          break;
        }
        const seed = (cur?.tries ?? 0) + 1;
        let wav: Uint8Array;
        try {
          ttsCalls++;
          wav = (await o.tts.synthesize({ text: rimeReading(text) ?? text, dialect: o.dialect, seed })).wav;
        } catch (err) {
          stopTts(text, err);
          stopped = true;
          break;
        }
        synthesized++;
        await o.store.write(key, wav);
        cur = {
          text,
          status: 'unverified',
          tries: (cur?.tries ?? 0) + 1,
          ...(cur?.candidates !== undefined ? { candidates: cur.candidates } : {}),
          ...(cur?.candidateSeq !== undefined ? { candidateSeq: cur.candidateSeq } : {}),
        };
        state[key] = cur;
        await save();

        if (o.skipSingleWordStt && isSingleWord(text)) {
          const sane = wavLooksSane(wav);
          if (sane) {
            await clearCandidates(o.store, o.pack, text, o.dialect, o.tts, cur);
            cur = { text, status: 'ok', tries: cur.tries, rule: 'từ đơn: WAV có tiếng',
                ...carryPreservedCandidates(o.pack, text, o.dialect, o.tts, cur) };
            state[key] = cur;
            log(`ĐẠT “${text}” (từ đơn: tin giọng mẫu, không chạy STT)`);
            await save();
            break;
          }
          cur = { ...cur, status: 'rejected', heard: '' };
          state[key] = cur;
          log(`LOẠI “${text}” (WAV rỗng, im lặng hoặc quá dài)`);
          await save();
          continue;
        }

        try {
          const checked = await check({ ...cur, text, heard: undefined, heard2: undefined }, wav);
          if (checked.status === 'ok') {
            await clearCandidates(o.store, o.pack, text, o.dialect, o.tts, checked);
            const done: StateEntry = { ...checked, candidates: undefined,
              ...carryPreservedCandidates(o.pack, text, o.dialect, o.tts, checked) };
            state[key] = done;
            log(`ĐẠT “${text}” (${done.rule})`);
            await save();
            break;
          }
          cur = await recordCandidate(o.store, o.pack, checked, text, o.dialect, o.tts, wav, checked.heard ?? '', checked.heard2);
          state[key] = cur;
          log(`LOẠI “${text}” — nghe ra “${cur.heard}”`);
          await save();
        } catch (err) {
          stopStt(text, err);
          await save();
          stopped = true;
          break;
        }
      }
      if (stopped) break;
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
      state[key] = { text, status: 'unverified', tries: (st?.tries ?? 0) + 1,
        ...carryPreservedCandidates(o.pack, text, o.dialect, o.tts, st) };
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
  const manifest = await writePackManifest(o.store, o.pack, o.dialect, o.texts, o.tts, state);
  return { total: o.texts.length, ...manifest, synthesized, verified, stoppedBy };
}

export interface ApplyPicksResult {
  picked: number;
  keptRejected: number;
  skipped: number;
  errors: string[];
  passedBy: Record<string, number>;
}

/**
 * Áp dụng lựa chọn ứng viên do chủ dự án nghe bằng tai: chỉ nhận khóa nằm trong `candidates` của câu.
 * Chép WAV ứng viên sang khóa chính, đặt `status: 'ok'`, `checkedBy: 'nguoi-nghe'`, rồi ghi lại manifest gói.
 */
export async function applyCandidatePicks(o: {
  store: FileAudioStore;
  pack: string;
  dialect: Dialect;
  texts: readonly string[];
  tts: TtsProvider;
  picks: Readonly<Record<string, string | null>>;
}): Promise<ApplyPicksResult> {
  const stateName = `state/${packFileName(o.pack, o.dialect)}`;
  const state = (await o.store.readJson<Record<string, StateEntry>>(stateName)) ?? {};
  const keyByText = new Map<string, string>();
  for (const raw of o.texts) {
    const text = raw.normalize('NFC').trim();
    keyByText.set(text, prebuildAudioKey(text, o.dialect, o.tts));
  }

  let picked = 0;
  let keptRejected = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const [rawText, chosenKey] of Object.entries(o.picks)) {
    const text = rawText.normalize('NFC').trim();
    const mainKey = keyByText.get(text);
    if (!mainKey) {
      errors.push(`Câu không thuộc gói ${o.pack}-${o.dialect}: “${text}”`);
      skipped++;
      continue;
    }
    const entry = state[mainKey];
    if (!entry) {
      errors.push(`Chưa có trạng thái cho câu: “${text}”`);
      skipped++;
      continue;
    }
    if (entry.status !== 'rejected') {
      errors.push(`Câu không còn bị loại, không ghi đè WAV đã kiểm: “${text}”`);
      skipped++;
      continue;
    }
    if (chosenKey === null) {
      keptRejected++;
      continue;
    }
    if (typeof chosenKey !== 'string' || !KEY_RE.test(chosenKey)) {
      errors.push('Khóa ứng viên không đúng định dạng');
      skipped++;
      continue;
    }
    const candidate = entry.candidates?.find((c) => c && c.key === chosenKey);
    if (!candidate) {
      errors.push(`Khóa ứng viên không có trong candidates của “${text}”`);
      skipped++;
      continue;
    }
    if (!isPackCandidate(o.pack, text, o.dialect, o.tts, candidate)) {
      errors.push(`Ứng viên cũ hoặc sai gói, không xác minh được khóa: ${candidate.key}`);
      skipped++;
      continue;
    }
    const wav = await o.store.read(candidate.key);
    if (!wav) {
      errors.push(`Không tìm thấy tệp WAV ứng viên ${candidate.key} cho “${text}”`);
      skipped++;
      continue;
    }
    if (wavSha256(wav) !== candidate.wavSha256) {
      errors.push(`WAV ứng viên đã thay đổi: ${candidate.key}`);
      skipped++;
      continue;
    }
    await o.store.write(mainKey, wav);
    const next: StateEntry = {
      ...entry,
      text,
      status: 'ok',
      heard: candidate.heard,
      checkedBy: 'nguoi-nghe',
      rule: 'chủ dự án chọn bằng tai',
    };
    if (candidate.heard2 !== undefined) next.heard2 = candidate.heard2;
    else delete next.heard2;
    state[mainKey] = next;
    picked++;
  }

  if (picked > 0) await o.store.writeJson(stateName, state);
  const manifest = await writePackManifest(o.store, o.pack, o.dialect, o.texts, o.tts, state, picked > 0);
  return { picked, keptRejected, skipped, errors, passedBy: manifest.passedBy };
}

/**
 * Người nghe đã duyệt (vd. giọng Trung): chuyển các tệp `review` sang `ok`, trừ những câu trong `reject`
 * (bị đánh dấu đọc sai => `rejected`, lần chạy sau tổng hợp lại). Gọi runPrebuild lại để ghi manifest.
 */
export async function approveReviewed(
  store: FileAudioStore, pack: string, dialect: Dialect, reject: readonly string[] = [], currentKeys?: ReadonlySet<string>
) {
  const stateName = `state/${packFileName(pack, dialect)}`;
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
