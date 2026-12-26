/**
 * Từ apps/gateway, chạy:
 *   node --import tsx scripts/eval-tts-check.ts [--samples 60] [--stt2 gemini] [--stt2-delay-ms 4000]
 * Dùng Whisper local ở TTS_BASE_URL và WAV đã duyệt trong TTS_AUDIO_DIR.
 * Chạy đo cả câu từ WAV có sẵn, không tổng hợp hoặc cập nhật kho âm thanh.
 */
import { parseArgs } from 'node:util';
import { speakableTexts, type Dialect } from '@vietlearning/content';
import { loadConfig } from '../src/config.js';
import { OpenAiCompatSttProvider } from '../src/providers/stt.js';
import { FileAudioStore } from '../src/services/tts/audioStore.js';
import { autoVerdict, prebuildSttAudio, type StateEntry } from '../src/services/tts/prebuild.js';
import { spokenWords } from '../src/services/tts/prebuildText.js';
import { configureSecondListener } from './tts-stt2.js';

const { values } = parseArgs({
  options: {
    samples: { type: 'string', default: '60' },
    stt2: { type: 'string' },
    'stt2-delay-ms': { type: 'string', default: '4000' },
  },
});
const count = Number(values.samples);
if (!Number.isSafeInteger(count) || count < 1) throw new Error('--samples phải là số nguyên dương');
const config = loadConfig();
const store = new FileAudioStore(config.TTS_AUDIO_DIR);
const whisper = new OpenAiCompatSttProvider(config.TTS_BASE_URL, undefined, Number(process.env.TTS_STT_TIMEOUT_MS) || undefined);
const stt2 = configureSecondListener(config, values.stt2, values['stt2-delay-ms']);
const dialects = ['north', 'central', 'south'] as const;

// Hạt giống cố định để hai lần đo trên cùng kho dùng cùng WAV và câu đối chiếu.
let seed = 20261226;
function randomIndex(length: number): number {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * length);
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// Đổi đúng một phụ âm đầu và giữ phần vần/dấu thanh của âm tiết.
const ONSET_PAIRS = [
  ['ch', 'tr'], ['b', 'm'], ['th', 't'], ['nh', 'l'], ['d', 'gi'],
  ['ngh', 'gh'], ['ng', 'g'], ['ph', 'v'], ['kh', 'h'], ['x', 's'], ['c', 'k'],
] as const;
const ONSETS = new Map<string, string>(ONSET_PAIRS.flatMap(([a, b]) => [[a, b], [b, a]]));
const ONSET = new RegExp(`^(${[...ONSETS.keys()].sort((a, b) => b.length - a.length).join('|')})(?=[aăâeêioôơuưy])`, 'u');

function nearSentence(words: string[]): string {
  const options = words.flatMap((word, i) => {
    const changed = word.normalize('NFD').replace(ONSET, (onset) => ONSETS.get(onset)!).normalize('NFC');
    if (changed === word) return [];
    return [words.map((item, j) => j === i ? changed : item).join(' ')];
  });
  if (options.length) return options[randomIndex(options.length)];
  // Với câu thiếu các phụ âm trên, thay cả một âm tiết để vẫn có mẫu âm.
  const i = randomIndex(words.length);
  return words.map((item, j) => j === i ? (item === 'mẹ' ? 'bác' : 'mẹ') : item).join(' ');
}

type Sample = { dialect: Dialect; key: string; expected: [positive: string, different: string, near: string] };
const pools = new Map<Dialect, Sample[]>();
for (const dialect of dialects) {
  const sentences = [...new Set(speakableTexts('chung', dialect).map((text) => text.normalize('NFC').trim()))]
    .sort().map((text) => ({ text, words: spokenWords(text) })).filter(({ words }) => words.length >= 2);
  const state = await store.readJson<Record<string, StateEntry>>(`state/chung-${dialect}.json`) ?? {};
  const byText = new Map<string, string>();
  for (const key of Object.keys(state).sort()) {
    const { status, text, partRound } = state[key];
    if (status === 'ok' && partRound === undefined && !byText.has(text) && await store.has(key)) byText.set(text, key);
  }
  const pool: Sample[] = [];
  for (const { text, words } of shuffle(sentences.slice())) {
    const key = byText.get(text);
    if (!key) continue;
    const candidates = sentences.filter((other) => Math.abs(other.words.length - words.length) <= 2 &&
      other.words.join(' ') !== words.join(' '));
    if (!candidates.length) continue;
    pool.push({ dialect, key, expected: [text, candidates[randomIndex(candidates.length)].text, nearSentence(words)] });
  }
  pools.set(dialect, pool);
}

const samples: Sample[] = [];
for (let i = 0; samples.length < count; i++) {
  const before = samples.length;
  for (const dialect of dialects) {
    const sample = pools.get(dialect)?.[i];
    if (sample) samples.push(sample);
    if (samples.length === count) break;
  }
  if (samples.length === before) break;
}
if (!samples.length) throw new Error('Gói chung chưa có câu đạt kèm WAV để đo trong TTS_AUDIO_DIR');
if (samples.length < count) console.warn(`Kho chỉ có ${samples.length}/${count} mẫu đủ dữ liệu.`);
console.log(dialects.map((d) => `${d}: ${samples.filter((s) => s.dialect === d).length}`).join(' · '));

const oldPassed = [0, 0, 0];
const newPassed = [0, 0, 0];
const fallbackPassed = [0, 0, 0];
const falsePositives: { mode: string; group: string; dialect: Dialect; audio: string; expected: string }[] = [];
let fallbackEligible = 0;
let fallbackHeard = 0;
for (const { dialect, key, expected } of samples) {
  const wav = await store.read(key);
  if (!wav) throw new Error(`WAV mẫu đã biến mất trong lúc đo (${dialect}, ${key})`);
  const audio = prebuildSttAudio(expected[0], wav);
  const { text: heard } = await whisper.transcribe(audio);
  const old = expected.map((text) => autoVerdict(text, heard, dialect, false).ok);
  const current = expected.map((text) => autoVerdict(text, heard, dialect).ok);
  let heard2: string | undefined;
  if (stt2 && current.some((ok) => !ok)) {
    fallbackEligible++;
    heard2 = await stt2(audio);
    if (heard2 !== undefined) fallbackHeard++;
  }
  for (const [i, text] of expected.entries()) {
    const withFallback = current[i] || (heard2 !== undefined && autoVerdict(text, heard2, dialect).ok);
    oldPassed[i] += Number(old[i]);
    newPassed[i] += Number(current[i]);
    fallbackPassed[i] += Number(withFallback);
    if (i > 0 && withFallback) {
      falsePositives.push({
        mode: current[i] ? 'Whisper' : 'Gemini',
        group: i === 1 ? 'Khác câu' : 'Gần giống', dialect, audio: expected[0], expected: text,
      });
    }
  }
}

const rate = (n: number) => `${n}/${samples.length} (${(100 * n / samples.length).toFixed(1)}%)`;
const row = (passed: number[]) => ({
  'Đạt mẫu dương': rate(passed[0]),
  'Đạt sai · khác câu': rate(passed[1]),
  'Đạt sai · gần giống': rate(passed[2]),
});
console.table({
  'Luật cũ · Whisper': row(oldPassed),
  'Luật mới · Whisper': row(newPassed),
  ...(stt2 && { 'Luật mới · Whisper + Gemini': row(fallbackPassed) }),
});
if (stt2) console.log(`Gemini trả bản chép cho ${fallbackHeard}/${fallbackEligible} WAV cần nghe lại.`);
if (falsePositives.length) console.table(falsePositives);
if (fallbackPassed[1] > 0) {
  console.error(`Không đạt ngưỡng 0: ${fallbackPassed[1]} mẫu âm khác câu lọt qua luật mới.`);
  process.exitCode = 1;
}
