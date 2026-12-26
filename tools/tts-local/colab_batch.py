"""
Chạy trên máy ảo GitHub Actions (CPU, xem .github/workflows/dung-giong.yml): tổng hợp + chép lời một lô câu trong jobs.json. Không mở cổng, không làm dịch vụ web.
  python colab_batch.py --jobs jobs.json --out out
Ra: out/wav/<khóa>-<vế>.wav và out/results.jsonl. Chạy lại thì bỏ qua câu đã xong.
Tham số tổng hợp / chép lời phải giống server.py; ghép vế và đệm phải giống prebuild.ts.
"""
import argparse
import json
import os
import time

import numpy as np
import soundfile as sf
import soxr

OUT_RATE = 24000
TEMPERATURE = 0.8


def silence(seconds):
    return np.zeros(int(round(OUT_RATE * seconds)), dtype=np.float32)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--jobs', default='jobs.json')
    ap.add_argument('--out', default='out')
    a = ap.parse_args()

    from faster_whisper import WhisperModel
    from vieneu import Vieneu

    with open(a.jobs, encoding='utf-8') as f:
        batch = json.load(f)
    jobs = batch['jobs']
    wav_dir = os.path.join(a.out, 'wav')
    os.makedirs(wav_dir, exist_ok=True)
    results = os.path.join(a.out, 'results.jsonl')
    with open(results, 'a+b') as f:  # lần trước bị ngắt giữa dòng: xuống dòng trước khi ghi tiếp
        if f.tell():
            f.seek(-1, os.SEEK_END)
            if f.read(1) != b'\n':
                f.write(b'\n')
    by_key = {j['key']: j for j in jobs}
    done = set()
    if os.path.exists(results):
        with open(results, encoding='utf-8') as f:
            for line in f:
                try:
                    key = json.loads(line)['key']
                except (ValueError, KeyError, TypeError):
                    continue
                job = by_key.get(key)
                if job and all(os.path.exists(os.path.join(wav_dir, f"{key}-{i}.wav")) for i in range(len(job['parts']))):
                    done.add(key)

    engine = Vieneu()
    print('backend:', engine.backend, flush=True)
    # Mặc định giống server.py; một lô khó có thể ghi "stt": "large-v3" trong jobs.json (luật duyệt không đổi).
    stt = WhisperModel(batch.get('stt', 'medium'), device='cpu', compute_type='int8')
    check = os.path.join(a.out, 'check.wav')
    known = {vid for _, vid in engine.list_preset_voices()}  # như server.py
    unknown = sorted({j['voice'] for j in jobs} - known)
    if unknown:
        raise SystemExit(f'giọng không có: {unknown}')

    todo = [j for k, j in by_key.items() if k not in done]  # cùng khóa ở hai gói chỉ dựng một lần
    for n, job in enumerate(todo, 1):
        start = time.time()
        chunks = []
        for i, part in enumerate(job['parts']):
            audio = np.asarray(engine.infer(part, voice=job['voice'], temperature=TEMPERATURE), dtype=np.float32).reshape(-1)
            if engine.sample_rate != OUT_RATE:
                audio = soxr.resample(audio, engine.sample_rate, OUT_RATE)
            audio = np.clip(audio, -1, 1)
            path = os.path.join(wav_dir, f"{job['key']}-{i}.wav")
            sf.write(path, audio, OUT_RATE, format='WAV', subtype='PCM_16')
            chunks.append(sf.read(path, dtype='float32')[0])

        joined = chunks[0]
        for chunk in chunks[1:]:
            joined = np.concatenate([joined, silence(0.2), chunk])
        if job['pad']:
            joined = np.concatenate([silence(0.5), joined, silence(0.5)])
        sf.write(check, np.concatenate([silence(0.5), joined, silence(0.5)]), OUT_RATE, format='WAV', subtype='PCM_16')
        segs, _ = stt.transcribe(
            check, language='vi', beam_size=5, vad_filter=False,
            condition_on_previous_text=False, temperature=0.0, without_timestamps=True,
        )
        heard = ' '.join(s.text.strip() for s in segs).strip()
        with open(results, 'a', encoding='utf-8') as f:
            f.write(json.dumps({'key': job['key'], 'heard': heard, 'seconds': round(time.time() - start, 2)}, ensure_ascii=False) + '\n')
        done.add(job['key'])
        print(f"{n}/{len(todo)} {job['dialect']} “{job['text']}” -> “{heard}”", flush=True)


if __name__ == '__main__':
    main()
