/**
 * Dựng âm thanh theo lô ở máy khác (GitHub Actions): xuất danh sách việc -> chạy
 * `tools/tts-local/colab_batch.py` -> nhập kết quả vào kho. Khóa tệp, chia vế, ghép WAV và `autoVerdict`
 * dùng lại đúng mã của dựng tại máy; phía Python chỉ tổng hợp và chép lời.
 * Khác một chỗ: câu nhiều vế được chép lời và duyệt MỘT lần trên bản đã ghép (dựng tại máy duyệt từng vế),
 * nên chặt hơn: câu bị loại ở đây vẫn có thể đạt khi dựng tại máy.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ttsVoiceId, type Dialect, type TtsProvider } from '../../providers/tts.js';
import { syllables } from '../assessment/text.js';
import type { FileAudioStore } from './audioStore.js';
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

export async function importResults(o: {
  dir: string;
  tts: TtsProvider;
  store: FileAudioStore;
  texts: (pack: string, dialect: Dialect) => readonly string[];
}): Promise<ImportSummary> {
  const { jobs } = JSON.parse(await readFile(join(o.dir, 'jobs.json'), 'utf8')) as ColabJobs;
  const results = new Map<string, { heard: string; seconds: number }>();
  for (const line of (await readFile(join(o.dir, 'results.jsonl'), 'utf8')).split('\n')) {
    if (!line.trim()) continue;
    // Colab ngắt giữa chừng có thể để lại dòng cụt: bỏ qua, câu đó tính là thiếu.
    try {
      const r = JSON.parse(line) as { key: string; heard: string; seconds: number };
      results.set(r.key, r);
    } catch {
      continue;
    }
  }

  const sum: ImportSummary = { ok: 0, rejected: 0, unchanged: 0, missing: 0, averageSeconds: 0 };
  let seconds = 0;
  let timed = 0;
  const touched = new Map<string, { pack: string; dialect: Dialect }>();

  // Kiểm hết trước khi ghi: khóa phải khớp giọng/cách chia vế hiện tại, nếu không thì tệp thuộc bản cũ.
  const stale = jobs.find((j) => j.key !== prebuildAudioKey(j.text, j.dialect, o.tts));
  if (stale) throw new Error(`Khóa không khớp cấu hình giọng hiện tại (${ttsVoiceId(o.tts, stale.dialect)}): “${stale.text}”`);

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
    if (result && chunks.length === job.parts.length) {
      try {
        wav = chunks.length > 1 ? joinWavs(chunks, 0.2) : chunks[0];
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
