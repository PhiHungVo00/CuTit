"""
So lô âm thanh dựng thử trên Google Colab với kho âm thanh dựng trên máy.

  python tools/tts-local/compare_colab.py --colab <thư mục results> --local <kho âm thanh> --out <thư mục>

  --colab  thư mục đã giải nén: jobs.json, results.jsonl, wav/<khóa>-<vế>.wav
  --local  kho âm thanh: <khóa>.wav, state/<gói>-<miền>.json
  --out    nơi ghi index.html + wav/ (bản máy và bản Colab đã ghép vế)

Chỉ dùng numpy + soundfile + thư viện chuẩn. Vế Colab được ghép bằng 0,2 s lặng
giống apps/gateway/src/services/tts/prebuildWav.ts.
"""
import argparse
import html
import json
import math
import os
import re
import shutil
import sys

import numpy as np
import soundfile as sf

GAP_SECONDS = 0.2
DIALECT_LABELS = {'north': 'Miền Bắc', 'central': 'Miền Trung', 'south': 'Miền Nam'}
DIALECT_ORDER = ['north', 'central', 'south']


def read_mono(path):
    """Đọc WAV thành mảng float32 mono; trả (mẫu, tần số lấy mẫu)."""
    audio, sr = sf.read(path, dtype='float32', always_2d=False)
    audio = np.asarray(audio, dtype=np.float32)
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    return audio.reshape(-1), int(sr)


def resample_linear(audio, sr_from, sr_to):
    if sr_from == sr_to or len(audio) == 0:
        return audio
    n_out = max(1, int(round(len(audio) * sr_to / sr_from)))
    x_old = np.linspace(0.0, 1.0, len(audio), endpoint=False)
    x_new = np.linspace(0.0, 1.0, n_out, endpoint=False)
    return np.interp(x_new, x_old, audio).astype(np.float32)


def join_wavs(paths):
    """Ghép các vế như joinWavs(prebuildWav.ts): chèn đúng 0,2 s lặng giữa các vế."""
    chunks = []
    sr = None
    for p in paths:
        audio, rate = read_mono(p)
        if sr is None:
            sr = rate
        elif rate != sr:
            audio = resample_linear(audio, rate, sr)
        chunks.append(audio)
    if not chunks:
        return np.zeros(0, dtype=np.float32), 24000
    gap = int(round(GAP_SECONDS * sr))
    total = sum(len(c) for c in chunks) + gap * (len(chunks) - 1)
    out = np.zeros(total, dtype=np.float32)
    offset = 0
    for i, c in enumerate(chunks):
        out[offset:offset + len(c)] = c
        offset += len(c) + gap if i < len(chunks) - 1 else len(c)
    return out, sr


def rms_dbfs(audio):
    if len(audio) == 0:
        return float('-inf')
    rms = float(np.sqrt(np.mean(np.square(audio, dtype=np.float64))))
    if rms <= 0:
        return float('-inf')
    return 20.0 * math.log10(rms)


def median_f0(audio, sr, fmin=60.0, fmax=500.0):
    """F0 trung vị bằng tự tương quan đơn giản theo khung 40 ms, bước 20 ms."""
    if len(audio) < int(sr * 0.04):
        return None
    frame_len = int(round(0.04 * sr))
    hop = max(1, int(round(0.02 * sr)))
    min_lag = max(1, int(sr / fmax))
    max_lag = min(frame_len - 1, int(sr / fmin))
    if max_lag <= min_lag:
        return None
    # Ngưỡng năng lượng: chỉ xét khung có tiếng nói, bỏ khung lặng.
    frame_rms = []
    frames = []
    for start in range(0, len(audio) - frame_len + 1, hop):
        f = audio[start:start + frame_len].astype(np.float64)
        f = f - f.mean()
        frames.append(f)
        frame_rms.append(np.sqrt(np.mean(f * f)))
    if not frames:
        return None
    gate = max(0.005, 0.1 * float(np.max(frame_rms)))
    values = []
    for f, r in zip(frames, frame_rms):
        if r < gate:
            continue
        ac = np.correlate(f, f, mode='full')[frame_len - 1:]
        if ac[0] <= 0:
            continue
        ac = ac / ac[0]
        seg = ac[min_lag:max_lag + 1]
        idx = int(np.argmax(seg))
        peak = float(seg[idx])
        if peak < 0.45:
            continue
        lag = idx + min_lag
        # Nội suy parabole quanh đỉnh để lag mịn hơn.
        if 0 < idx < len(seg) - 1:
            a, b, c = float(seg[idx - 1]), peak, float(seg[idx + 1])
            denom = a - 2 * b + c
            if abs(denom) > 1e-12:
                lag = lag + 0.5 * (a - c) / denom
        if lag > 0:
            values.append(sr / lag)
    if not values:
        return None
    return float(np.median(values))


def load_local_state(local_dir):
    """Gom mọi state/<gói>-<miền>.json thành map khóa -> mục trạng thái."""
    by_key = {}
    pack_files = {}
    state_dir = os.path.join(local_dir, 'state')
    if os.path.isdir(state_dir):
        for name in sorted(os.listdir(state_dir)):
            if not name.endswith('.json'):
                continue
            path = os.path.join(state_dir, name)
            try:
                with open(path, encoding='utf-8') as f:
                    data = json.load(f)
            except (OSError, ValueError):
                continue
            if not isinstance(data, dict):
                continue
            stem = name[:-5]
            for key, entry in data.items():
                if isinstance(entry, dict):
                    by_key.setdefault(key, entry)
                    pack_files.setdefault((stem, key), entry)
    return by_key, pack_files


def load_results(path):
    results = {}
    if not os.path.exists(path):
        return results
    with open(path, encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if isinstance(r, dict) and isinstance(r.get('key'), str):
                results[r['key']] = r
    return results


def safe_file_stem(key):
    return re.sub(r'[^A-Za-z0-9_-]', '_', key)[:128] or 'key'


def fmt(value, digits=2, suffix=''):
    if value is None or (isinstance(value, float) and (math.isnan(value) or math.isinf(value))):
        return '—'
    return f'{value:.{digits}f}{suffix}'


def mean(values):
    vals = [v for v in values if v is not None and not (isinstance(v, float) and (math.isnan(v) or math.isinf(v)))]
    return sum(vals) / len(vals) if vals else None


def playable_rel(path):
    return path.replace(os.sep, '/')


def write_html(out_dir, rows, groups):
    esc = html.escape
    parts = []
    parts.append('''<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>So giọng Máy và Colab</title>
<style>
  :root { color-scheme: light; }
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; margin: 0; background: #f6f7f9; color: #1f2430; line-height: 1.45; }
  main { max-width: 960px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 1.5rem; margin: 0 0 4px; }
  .sub { color: #5b6472; margin: 0 0 20px; font-size: 0.92rem; }
  h2 { font-size: 1.15rem; margin: 28px 0 10px; padding-bottom: 6px; border-bottom: 1px solid #dde1e7; }
  .card { background: #fff; border: 1px solid #dde1e7; border-radius: 10px; padding: 14px 16px; margin: 0 0 12px; }
  .text { font-weight: 600; margin: 0 0 8px; }
  .meta { display: flex; flex-wrap: wrap; gap: 8px 18px; font-size: 0.85rem; color: #414a58; margin: 0 0 10px; }
  .heard { display: grid; grid-template-columns: 68px 1fr; gap: 4px 8px; font-size: 0.88rem; margin: 0 0 10px; }
  .heard dt { color: #5b6472; }
  .heard dd { margin: 0; }
  .buttons { display: flex; gap: 10px; flex-wrap: wrap; }
  button { font: inherit; font-size: 0.9rem; padding: 7px 16px; border-radius: 8px; border: 1px solid #2f6fd6; background: #2f6fd6; color: #fff; cursor: pointer; }
  button.colab { background: #fff; color: #2f6fd6; }
  button:hover { filter: brightness(0.96); }
  button:active { transform: translateY(1px); }
  .muted { color: #7a8391; font-size: 0.85rem; }
  @media (max-width: 560px) { .heard { grid-template-columns: 1fr; } .heard dt { margin-top: 4px; } }
</style>
</head>
<body>
<main>
<h1>So giọng đọc: Máy và Colab</h1>
<p class="sub">Bấm “Máy” hoặc “Colab” để nghe từng câu. Số liệu: độ dài, RMS dBFS, F0 trung vị.</p>
''')
    for dialect in groups:
        label = DIALECT_LABELS.get(dialect, dialect)
        rows_d = [r for r in rows if r['dialect'] == dialect]
        parts.append(f'<h2>{esc(label)} ({len(rows_d)} câu)</h2>\n')
        for r in rows_d:
            parts.append('<article class="card">\n')
            parts.append(f'  <p class="text">{esc(r["text"] or "(không có văn bản)")}</p>\n')
            parts.append('  <div class="meta">')
            parts.append(f'<span>Máy: {esc(fmt(r["local"].get("duration"), 2, " s"))} · {esc(fmt(r["local"].get("rms"), 1, " dBFS"))} · F0 {esc(fmt(r["local"].get("f0"), 0, " Hz"))}</span>')
            parts.append(f'<span>Colab: {esc(fmt(r["colab"].get("duration"), 2, " s"))} · {esc(fmt(r["colab"].get("rms"), 1, " dBFS"))} · F0 {esc(fmt(r["colab"].get("f0"), 0, " Hz"))}</span>')
            parts.append('</div>\n')
            parts.append('  <dl class="heard">\n')
            parts.append(f'    <dt>Máy nghe</dt><dd>{esc(r["localHeard"] or "—")}</dd>\n')
            parts.append(f'    <dt>Colab nghe</dt><dd>{esc(r["colabHeard"] or "—")}</dd>\n')
            parts.append('  </dl>\n')
            parts.append('  <div class="buttons">\n')
            if r['localAudio']:
                src = esc(playable_rel(r['localAudio']), quote=True)
                parts.append(f'    <button type="button" onclick="playAudio(this, \'{src}\')">Máy</button>\n')
            else:
                parts.append('    <button type="button" disabled>Máy (thiếu tệp)</button>\n')
            if r['colabAudio']:
                src = esc(playable_rel(r['colabAudio']), quote=True)
                parts.append(f'    <button type="button" class="colab" onclick="playAudio(this, \'{src}\')">Colab</button>\n')
            else:
                parts.append('    <button type="button" class="colab" disabled>Colab (thiếu tệp)</button>\n')
            parts.append('  </div>\n</article>\n')
    parts.append('''</main>
<script>
let current = null;
function playAudio(btn, src) {
  if (current) { current.pause(); current = null; }
  const audio = new Audio(src);
  current = audio;
  audio.play().catch(function () {});
}
</script>
</body>
</html>
''')
    target = os.path.join(out_dir, 'index.html')
    with open(target, 'w', encoding='utf-8') as f:
        f.write(''.join(parts))


def main():
    # Bảng có tiếng Việt: tránh lỗi mã hóa trên console Windows mặc định cp1252.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8', errors='replace')
        except (AttributeError, ValueError, OSError):
            pass
    ap = argparse.ArgumentParser(description='So âm thanh dựng trên Colab với kho dựng trên máy.')
    ap.add_argument('--colab', required=True, help='thư mục results đã giải nén (jobs.json, results.jsonl, wav/)')
    ap.add_argument('--local', required=True, help='kho âm thanh (<khóa>.wav, state/)')
    ap.add_argument('--out', required=True, help='thư mục ghi báo cáo')
    args = ap.parse_args()

    colab_dir = os.path.abspath(args.colab)
    local_dir = os.path.abspath(args.local)
    out_dir = os.path.abspath(args.out)
    os.makedirs(out_dir, exist_ok=True)
    local_out_dir = os.path.join(out_dir, 'local')
    colab_out_dir = os.path.join(out_dir, 'colab')
    os.makedirs(local_out_dir, exist_ok=True)
    os.makedirs(colab_out_dir, exist_ok=True)

    with open(os.path.join(colab_dir, 'jobs.json'), encoding='utf-8') as f:
        jobs_doc = json.load(f)
    jobs = jobs_doc.get('jobs', []) if isinstance(jobs_doc, dict) else []

    results = load_results(os.path.join(colab_dir, 'results.jsonl'))
    local_state, local_state_by_pack = load_local_state(local_dir)

    rows = []
    seen = set()
    for job in jobs:
        if not isinstance(job, dict):
            continue
        key = str(job.get('key', ''))
        dialect = str(job.get('dialect', ''))
        text = str(job.get('text', ''))
        parts = job.get('parts') or []
        stem = safe_file_stem(key)
        row_id = f'{stem}-{len(rows)}'
        # Chống trùng đúng khóa trong cùng một danh sách việc.
        if key in seen:
            continue
        seen.add(key)

        row = {
            'id': row_id,
            'key': key,
            'pack': job.get('pack', ''),
            'dialect': dialect,
            'text': text,
            'local': {},
            'colab': {},
            'localHeard': '',
            'colabHeard': '',
            'colabSeconds': None,
            'localAudio': '',
            'colabAudio': '',
        }

        state_name = f"{job.get('pack', '')}-{dialect}"
        entry = local_state_by_pack.get((state_name, key)) or local_state.get(key)
        if entry:
            row['localHeard'] = str(entry.get('heard') or '')
            row['localStatus'] = str(entry.get('status') or '')

        result = results.get(key)
        if result:
            row['colabHeard'] = str(result.get('heard') or '')
            sec = result.get('seconds')
            if isinstance(sec, (int, float)) and math.isfinite(sec):
                row['colabSeconds'] = float(sec)

        # Bản máy.
        local_wav = os.path.join(local_dir, f'{key}.wav')
        if os.path.isfile(local_wav):
            dst = os.path.join(local_out_dir, f'{row_id}.wav')
            shutil.copyfile(local_wav, dst)
            row['localAudio'] = os.path.join('local', f'{row_id}.wav')
            audio, sr = read_mono(local_wav)
            row['local'] = {
                'duration': len(audio) / sr if sr else None,
                'rms': rms_dbfs(audio),
                'f0': median_f0(audio, sr),
            }

        # Bản Colab: ghép các vế bằng 0,2 s lặng, giống joinWavs(prebuildWav.ts).
        part_count = len(parts) if isinstance(parts, list) and parts else 0
        if part_count == 0:
            idx = 0
            while os.path.isfile(os.path.join(colab_dir, 'wav', f'{key}-{idx}.wav')):
                idx += 1
            part_count = idx
        part_paths = [os.path.join(colab_dir, 'wav', f'{key}-{i}.wav') for i in range(part_count)]
        if part_count and all(os.path.isfile(p) for p in part_paths):
            joined, sr = join_wavs(part_paths)
            dst = os.path.join(colab_out_dir, f'{row_id}.wav')
            sf.write(dst, np.clip(joined, -1.0, 1.0), sr, format='WAV', subtype='PCM_16')
            row['colabAudio'] = os.path.join('colab', f'{row_id}.wav')
            row['colab'] = {
                'duration': len(joined) / sr if sr else None,
                'rms': rms_dbfs(joined),
                'f0': median_f0(joined, sr),
            }

        rows.append(row)

    # Bảng trung bình theo miền.
    present = []
    for d in DIALECT_ORDER:
        if any(r['dialect'] == d for r in rows):
            present.append(d)
    for d in sorted({r['dialect'] for r in rows}):
        if d not in present:
            present.append(d)

    def summary(label, dialect_filter=None):
        rs = [r for r in rows if dialect_filter is None or r['dialect'] == dialect_filter]
        colab_times = [r['colabSeconds'] for r in rs if r['colabSeconds'] is not None]
        return {
            'label': label,
            'n': len(rs),
            'localDur': mean([r['local'].get('duration') for r in rs]),
            'colabDur': mean([r['colab'].get('duration') for r in rs]),
            'localRms': mean([r['local'].get('rms') for r in rs]),
            'colabRms': mean([r['colab'].get('rms') for r in rs]),
            'localF0': mean([r['local'].get('f0') for r in rs]),
            'colabF0': mean([r['colab'].get('f0') for r in rs]),
            'colabSecPerSentence': mean(colab_times),
            'totalColabSec': sum(colab_times) if colab_times else None,
        }

    print(f"Tổng số câu trong lô: {len(rows)}")
    print('\nTừng câu:')
    for r in rows:
        lm, cm = r['local'], r['colab']
        print(
            f"- [{DIALECT_LABELS.get(r['dialect'], r['dialect'] or r['dialect'])}] {r['text']}\n"
            f"  Máy:   dài {fmt(lm.get('duration'), 2)} s · RMS {fmt(lm.get('rms'), 1)} dBFS · F0 {fmt(lm.get('f0'), 0)} Hz · nghe: {r['localHeard'] or '—'}\n"
            f"  Colab: dài {fmt(cm.get('duration'), 2)} s · RMS {fmt(cm.get('rms'), 1)} dBFS · F0 {fmt(cm.get('f0'), 0)} Hz · nghe: {r['colabHeard'] or '—'}"
            + (f" · tổng hợp {fmt(r['colabSeconds'], 2)} s" if r['colabSeconds'] is not None else '')
        )
    print('\nTrung bình theo miền + giây/câu:')
    header = (
        f"{'Miền':<14} {'Câu':>4} | {'Máy dài (s)':>11} {'Colab dài (s)':>13} | "
        f"{'Máy dBFS':>8} {'Colab dBFS':>10} | {'Máy F0':>7} {'Colab F0':>8} | "
        f"{'Tổng hợp/câu (s)':>16}"
    )
    print(header)
    print('-' * len(header))
    lines = []
    for d in present:
        s = summary(DIALECT_LABELS.get(d, d), d)
        lines.append((
            s['label'], s['n'], s['localDur'], s['colabDur'], s['localRms'], s['colabRms'],
            s['localF0'], s['colabF0'], s['colabSecPerSentence'],
        ))
    overall = summary('Tất cả')
    lines.append((
        overall['label'], overall['n'], overall['localDur'], overall['colabDur'], overall['localRms'],
        overall['colabRms'], overall['localF0'], overall['colabF0'], overall['colabSecPerSentence'],
    ))
    for name, n, ld, cd, lr, cr, lf, cf, sec in lines:
        print(
            f"{name:<14} {n:>4} | {fmt(ld, 2):>11} {fmt(cd, 2):>13} | "
            f"{fmt(lr, 1):>8} {fmt(cr, 1):>10} | {fmt(lf, 0):>7} {fmt(cf, 0):>8} | "
            f"{fmt(sec, 2):>16}"
        )
    print()
    print('Ghi chú: “Tổng hợp/câu (s)” là thời gian Colab báo trong results.jsonl (tổng hợp + chép lời).')

    write_html(out_dir, rows, present)
    print(f"Đã ghi {os.path.join(out_dir, 'index.html')} (và thư mục local/, colab/).")


if __name__ == '__main__':
    main()
