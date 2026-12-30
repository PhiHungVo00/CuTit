/**
 * Dựng âm thanh theo lô ở máy khác (GitHub Actions): xuất danh sách việc -> chạy
 * `tools/tts-local/colab_batch.py` -> nhập kết quả vào kho. Khóa tệp, chia vế, ghép WAV và `autoVerdict`
 * dùng lại đúng mã của dựng tại máy; phía Python chỉ tổng hợp và chép lời.
 * Khác một chỗ: câu nhiều vế được chép lời và duyệt MỘT lần trên bản đã ghép (dựng tại máy duyệt từng vế),
 * nên chặt hơn: câu bị loại ở đây vẫn có thể đạt khi dựng tại máy.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getCourse } from '@vietlearning/content';
import type { Dialect, TtsProvider } from '../../providers/tts.js';
import { syllables } from '../assessment/text.js';
import { PACK_FILE_RE, type FileAudioStore } from './audioStore.js';
import { autoVerdict, prebuildAudioKey, runPrebuild, type StateEntry } from './prebuild.js';
import { rimeReading, synthesisParts } from './prebuildText.js';
import { joinWavs } from './prebuildWav.js';

export interface ColabJob {
  key: string;
  pack: string;
  dialect: Dialect;
  voice: string;
  text: string;
  parts: string[];
  /** đệm thêm lặng trước khi chép lời (câu rất ngắn, giống prebuild.ts) */
  pad: boolean;
}

export interface ColabJobs {
  version: 1;
  model: string;
  jobs: ColabJob[];
}

export interface ColabSource {
  pack: string;
  dialect: Dialect;
  texts: readonly string[];
}

export interface ExportOptions {
  sources: readonly ColabSource[];
  tts: TtsProvider;
  store: FileAudioStore;
  maxTries: number;
  /** chạy thử: lấy N câu ĐÃ đạt tại máy cho mỗi miền để so hai bên */
  sample?: number;
}

const voiceOf = (tts: TtsProvider, dialect: Dialect) => tts.voiceFor?.(dialect) ?? tts.voice;

function toJob(text: string, pack: string, dialect: Dialect, tts: TtsProvider): ColabJob {
  return {
    key: prebuildAudioKey(text, dialect, tts),
    pack,
    dialect,
    voice: voiceOf(tts, dialect),
    text,
    parts: synthesisParts(rimeReading(text) ?? text), // vần trơ đọc theo dạng thêm sắc, như runPrebuild
    pad: syllables(text).length <= 2,
  };
}

/** Lấy xen kẽ từ đơn / câu một vế / câu nhiều vế, rải đều trong danh sách (chạy lại ra y hệt). */
function pickSample(jobs: ColabJob[], n: number): ColabJob[] {
  const kinds = [
    jobs.filter((j) => syllables(j.text).length === 1),
    jobs.filter((j) => syllables(j.text).length > 1 && j.parts.length === 1),
    jobs.filter((j) => j.parts.length > 1),
  ].filter((k) => k.length);
  const want = Math.ceil(n / Math.max(kinds.length, 1));
  const spread = kinds.map((k) => {
    const step = Math.max(1, Math.floor(k.length / want));
    return k.filter((_, i) => i % step === 0);
  });
  const out: ColabJob[] = [];
  for (let i = 0; out.length < n && spread.some((k) => i < k.length); i++)
    for (const k of spread) if (i < k.length && out.length < n) out.push(k[i]);
  return out;
}

export async function exportJobs(o: ExportOptions): Promise<ColabJobs> {
  const jobs: ColabJob[] = [];
  const done: ColabJob[] = [];
  const seen = new Set<string>();
  for (const { pack, dialect, texts } of o.sources) {
    const state = (await o.store.readJson<Record<string, StateEntry>>(`state/${pack}-${dialect}.json`)) ?? {};
    for (const raw of texts) {
      const job = toJob(raw.normalize('NFC').trim(), pack, dialect, o.tts);
      const id = `${job.pack}\u0000${job.dialect}\u0000${job.key}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const st = state[job.key];
      const onDisk = await o.store.has(job.key);
      if (st?.status === 'ok' && onDisk) done.push(job);
      else if (st?.status === 'review' && onDisk) continue;
      else if (!(st?.status === 'rejected' && st.tries >= o.maxTries)) jobs.push(job);
    }
  }
  const picked = o.sample
    ? [...new Set(done.map((j) => j.dialect))].flatMap((d) => pickSample(done.filter((j) => j.dialect === d), o.sample!))
    : jobs;
  return { version: 1, model: o.tts.model, jobs: picked };
}

export interface ImportSummary {
  ok: number;
  rejected: number;
  /** đã nhập từ lần trước */
  unchanged: number;
  /** kể cả câu có tệp WAV hỏng, không ghép được */
  missing: number;
  averageSeconds: number;
}

/** Tệp WAV dùng chung cho mọi gói có cùng câu và miền: đã đạt ở gói nào đó thì không được ghi đè. */
async function approvedElsewhere(store: FileAudioStore, key: string, dialect: Dialect): Promise<boolean> {
  const files = await readdir(join(store.dir, 'state')).catch(() => [] as string[]);
  for (const file of files.filter((f) => f.endsWith(`-${dialect}.json`))) {
    const state = await store.readJson<Record<string, StateEntry>>(`state/${file}`);
    if (state?.[key]?.status === 'ok') return true;
  }
  return false;
}

/** Python worker emits complete RIFF/WAV PCM16 mono 24 kHz files. Do not
 * trust the accompanying transcription if the new audio itself is malformed,
 * has fewer than two complete frames, or is entirely digital silence. This
 * validates bytes only; it is not a pronunciation or voice-identity test. */
function validColabWav(bytes: Uint8Array): boolean {
  if (bytes.length < 48) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || view.getUint32(4, true) !== bytes.length - 8) return false;
  let fmt = false, data = false, offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = tag(offset), size = view.getUint32(offset + 4, true), start = offset + 8;
    offset = start + size + size % 2;
    if (offset > bytes.length) return false;
    if (id === 'fmt ') {
      if (fmt || size < 16 || view.getUint16(start, true) !== 1 || view.getUint16(start + 2, true) !== 1 ||
          view.getUint32(start + 4, true) !== 24000 || view.getUint32(start + 8, true) !== 48000 ||
          view.getUint16(start + 12, true) !== 2 || view.getUint16(start + 14, true) !== 16) return false;
      fmt = true;
    } else if (id === 'data') {
      if (!fmt || data || size < 4 || size % 2 !== 0 || !bytes.subarray(start, start + size).some(byte => byte !== 0)) return false;
      data = true;
    }
  }
  return fmt && data && offset === bytes.length;
}

/** Treat a returned batch as untrusted. Validate the entire exporter contract
 * before using a job's pack or key in a path, and require the current selected
 * source texts (including an explicit --texts-file for a custom list). */
function validateImportJobs(raw: unknown, tts: TtsProvider, texts: (pack: string, dialect: Dialect) => readonly string[]): ColabJob[] {
  const invalid = () => new Error('Lô âm thanh không khớp cấu hình hoặc nội dung hiện tại');
  if (!raw || typeof raw !== 'object') throw invalid();
  const batch = raw as Partial<ColabJobs>;
  if (batch.version !== 1 || batch.model !== tts.model || !Array.isArray(batch.jobs)) throw invalid();
  const known = new Set([...getCourse().units.map(unit => unit.id), 'tones', 'chung']);
  const selected = new Map<string, ReadonlySet<string>>();
  const seen = new Set<string>();
  for (const job of batch.jobs) {
    if (!job || typeof job !== 'object' || typeof job.pack !== 'string' || !known.has(job.pack) ||
        !['north', 'central', 'south'].includes(job.dialect) || !PACK_FILE_RE.test(`${job.pack}-${job.dialect}.json`) ||
        typeof job.text !== 'string' || !job.text || job.text !== job.text.normalize('NFC').trim()) throw invalid();
    const scope = JSON.stringify([job.pack, job.dialect]);
    let allowed = selected.get(scope);
    if (!allowed) {
      allowed = new Set(texts(job.pack, job.dialect).map(text => text.normalize('NFC').trim()));
      selected.set(scope, allowed);
    }
    if (!allowed.has(job.text)) throw invalid();
    const expected = toJob(job.text, job.pack, job.dialect, tts);
    if (job.key !== expected.key || job.voice !== expected.voice || job.pad !== expected.pad ||
        !Array.isArray(job.parts) || job.parts.length !== expected.parts.length ||
        !job.parts.every((part, i) => part === expected.parts[i])) throw invalid();
    const id = JSON.stringify([job.pack, job.dialect, job.key]);
    if (seen.has(id)) throw invalid();
    seen.add(id);
  }
  return batch.jobs;
}

export async function importResults(o: {
  dir: string;
  tts: TtsProvider;
  store: FileAudioStore;
  texts: (pack: string, dialect: Dialect) => readonly string[];
}): Promise<ImportSummary> {
  const jobs = validateImportJobs(JSON.parse(await readFile(join(o.dir, 'jobs.json'), 'utf8')), o.tts, o.texts);
  const keys = new Set(jobs.map(job => job.key));
  const results = new Map<string, { heard: string; seconds: number }>();
  for (const line of (await readFile(join(o.dir, 'results.jsonl'), 'utf8')).split('\n')) {
    if (!line.trim()) continue;
    // Colab ngắt giữa chừng có thể để lại dòng cụt: bỏ qua, câu đó tính là thiếu.
    try {
      const r = JSON.parse(line) as { key?: unknown; heard?: unknown; seconds?: unknown } | null;
      if (!r || typeof r.key !== 'string' || !keys.has(r.key) || typeof r.heard !== 'string' ||
          typeof r.seconds !== 'number' || !Number.isFinite(r.seconds) || r.seconds < 0) continue;
      results.set(r.key, { heard: r.heard, seconds: r.seconds });
    } catch {
      continue;
    }
  }

  const sum: ImportSummary = { ok: 0, rejected: 0, unchanged: 0, missing: 0, averageSeconds: 0 };
  let seconds = 0;
  let timed = 0;
  const touched = new Map<string, { pack: string; dialect: Dialect }>();

  for (const job of jobs) {
    const result = results.get(job.key);
    const chunks: Uint8Array[] = [];
    if (result) {
      try {
        for (let i = 0; i < job.parts.length; i++) chunks.push(await readFile(join(o.dir, 'wav', `${job.key}-${i}.wav`)));
      } catch {
        chunks.length = 0;
      }
    }
    let wav: Uint8Array | null = null;
    if (result && chunks.length === job.parts.length && chunks.every(validColabWav)) {
      try {
        const joined = chunks.length > 1 ? joinWavs(chunks, 0.2) : chunks[0];
        wav = joined && validColabWav(joined) ? joined : null;
      } catch {
        wav = null; // một vế hỏng: bỏ câu này, các câu khác vẫn nhập
      }
    }
    if (!result || !wav) {
      sum.missing++;
      continue;
    }
    seconds += result.seconds;
    timed++;
    touched.set(`${job.pack}-${job.dialect}`, { pack: job.pack, dialect: job.dialect });

    const stateName = `state/${job.pack}-${job.dialect}.json`;
    const state = (await o.store.readJson<Record<string, StateEntry>>(stateName)) ?? {};
    const old = await o.store.read(job.key);
    // Mục chờ người nghe duyệt không bị lô mới ghi đè.
    if (state[job.key]?.status === 'review' && old) {
      sum.unchanged++;
      continue;
    }
    if (state[job.key] && old?.equals(wav)) {
      sum.unchanged++;
      continue;
    }
    // Bản đã đạt (ở gói này hay gói khác) không bị lô mới ghi đè.
    if (old && (await approvedElsewhere(o.store, job.key, job.dialect))) {
      if (state[job.key]?.status !== 'ok') {
        state[job.key] = { text: job.text, status: 'ok', tries: state[job.key]?.tries ?? 0 };
        await o.store.writeJson(stateName, state);
      }
      sum.unchanged++;
      continue;
    }
    const ok = autoVerdict(job.text, result.heard, job.dialect).ok;
    await o.store.write(job.key, wav);
    state[job.key] = {
      text: job.text,
      status: ok ? 'ok' : 'rejected',
      heard: result.heard,
      tries: (state[job.key]?.tries ?? 0) + 1,
    };
    await o.store.writeJson(stateName, state);
    if (ok) sum.ok++;
    else sum.rejected++;
  }

  // Ghi lại manifest bằng chính runPrebuild, không cho gọi TTS/STT (limit 0; STT ném lỗi là dừng êm).
  const refuse = async (): Promise<never> => {
    throw new Error('nhập lô Colab không gọi TTS/STT');
  };
  for (const { pack, dialect } of touched.values()) {
    // Lô riêng (--texts-file) chỉ liệt kê vài câu: giữ cả những câu manifest đang có.
    const old = await o.store.readJson<{ items?: Record<string, string> }>(`packs/${pack}-${dialect}.json`);
    const mine = jobs.filter((j) => j.pack === pack && j.dialect === dialect).map((j) => j.text);
    await runPrebuild({
      pack,
      dialect,
      texts: [...new Set([...o.texts(pack, dialect), ...mine, ...Object.keys(old?.items ?? {})].map((t) => t.normalize('NFC').trim()))],
      tts: {
        name: o.tts.name,
        model: o.tts.model,
        voice: o.tts.voice,
        promptVersion: o.tts.promptVersion,
        voiceFor: o.tts.voiceFor?.bind(o.tts),
        synthesize: refuse,
      },
      stt: { name: 'none', transcribe: refuse },
      store: o.store,
      limit: 0,
      maxTries: Number.MAX_SAFE_INTEGER,
    });
  }

  sum.averageSeconds = timed ? seconds / timed : 0;
  return sum;
}
