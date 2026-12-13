"""
Trạm dựng âm thanh cho Bé Cu Tít (Task 14) — tiến trình riêng chạy trên máy nhóm.

Vòng lặp: xin một văn bản từ hàng chờ của Gateway (POST /v1/station/jobs/claim, khóa 10 phút)
-> dựng giọng bằng VieNeu-TTS tại máy -> tự kiểm bằng faster-whisper -> gửi WAV về
(POST /v1/station/jobs/:id/result) thành bản `in_review` chờ người duyệt trong trang quản trị.
Không có việc thì ngủ 30 giây rồi hỏi lại.

Mã trạm nằm ở biến môi trường BECUTIT_STATION_TOKEN và KHÔNG bao giờ được ghi vào log hay lỗi in ra.

Cài một lần (venv ngoài repo, như skill dung-am-thanh):
  uv venv --python 3.11 %USERPROFILE%/.becutit/tts
  uv pip install --python %USERPROFILE%/.becutit/tts/Scripts/python.exe vieneu faster-whisper soundfile soxr
Chạy:
  $env:BECUTIT_GATEWAY_URL = 'http://localhost:4000'
  $env:BECUTIT_STATION_TOKEN = '<mã trạm do trang Trạm cấp>'
  %USERPROFILE%/.becutit/tts/Scripts/python.exe -X utf8 tools/tts-worker/worker.py
"""
import io
import json
import os
import re
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.error
import urllib.request
import uuid

OUT_RATE = 24000  # 48 kHz của model -> 24 kHz, như tools/tts-local/server.py
TEMPERATURE = 0.8  # khuyến nghị của model card
MAX_ATTEMPTS = 3  # dựng lại tối đa 3 lần khi STT nghe sai chữ (tinh thần prebuild của D9)
WER_NEEDS_HUMAN = 0.2  # sai lệch chữ trên ngưỡng này thì gửi kèm cờ "cần người nghe"
IDLE_SLEEP_SECONDS = 30

DEFAULT_VOICES = {
    'north': 'Trúc Ly',
    'central': 'Ngọc Trân',
    'south': 'Thùy Dung',
}


def log(message):
    print(f'[tts-worker] {message}', flush=True)


def normalize_words(text):
    """NFC + chữ thường + bỏ dấu câu, tách theo khoảng trắng (đơn vị so khớp là âm tiết)."""
    lowered = unicodedata.normalize('NFC', text).casefold()
    return re.sub(r'[^\w\s]', ' ', lowered, flags=re.UNICODE).split()


def syllable_count(text):
    return len(normalize_words(text))


def needs_human(text, dialect):
    """Tiếng đơn (một âm tiết) và giọng miền Trung luôn cần người nghe: STT tự chấm hai nhóm này kém."""
    return dialect == 'central' or syllable_count(text) <= 1


def word_error_rate(reference, heard):
    """WER theo âm tiết: khoảng cách sửa / số âm tiết của câu gốc."""
    ref = normalize_words(reference)
    got = normalize_words(heard)
    if not ref:
        return 0.0 if not got else 1.0
    previous = list(range(len(got) + 1))
    for i, ref_word in enumerate(ref, start=1):
        current = [i]
        for j, got_word in enumerate(got, start=1):
            current.append(min(
                previous[j] + 1,
                current[j - 1] + 1,
                previous[j - 1] + (0 if ref_word == got_word else 1),
            ))
        previous = current
    return previous[-1] / len(ref)


def build_result_body(wav, wer, needs):
    """Thân multipart gửi kết quả: tệp WAV + wer + needsHuman."""
    boundary = 'becutit-' + uuid.uuid4().hex
    chunks = []
    for name, value in (('wer', f'{wer:.4f}'), ('needsHuman', 'true' if needs else 'false')):
        chunks.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
        )
    chunks.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="result.wav"\r\n'
        f'Content-Type: audio/wav\r\n\r\n'.encode()
    )
    chunks.append(wav)
    chunks.append(f'\r\n--{boundary}--\r\n'.encode())
    return b''.join(chunks), f'multipart/form-data; boundary={boundary}'


class Unauthorized(Exception):
    pass


class GatewayUnavailable(Exception):
    pass


class GatewayClient:
    """Gọi API trạm của Gateway bằng thư viện chuẩn. Token chỉ nằm trong header Authorization."""

    def __init__(self, base_url, token):
        self.base_url = base_url.rstrip('/')
        self.token = token

    def _request(self, method, path, body=None, content_type='application/json', timeout=60):
        request = urllib.request.Request(
            self.base_url + path,
            data=body,
            method=method,
            headers={'Authorization': f'Bearer {self.token}', 'Content-Type': content_type},
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.loads(response.read().decode('utf-8'))
        except urllib.error.HTTPError as error:
            detail = ''
            try:
                detail = str(json.loads(error.read().decode('utf-8')).get('error', ''))
            except Exception:
                detail = ''
            if error.code == 401:
                raise Unauthorized('mã trạm sai hoặc đã thu hồi')
            raise GatewayUnavailable(f'Gateway trả {error.code}' + (f' ({detail})' if detail else ''))
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise GatewayUnavailable(f'không gọi được Gateway ({type(error).__name__})')

    def claim(self):
        result = self._request('POST', '/v1/station/jobs/claim', b'{}', timeout=30)
        return result.get('job')

    def submit(self, job_id, wav, wer, needs):
        body, content_type = build_result_body(wav, wer, needs)
        return self._request('POST', f'/v1/station/jobs/{job_id}/result', body, content_type, timeout=180)


class LocalEngine:
    """VieNeu-TTS + faster-whisper tại máy, dùng lại cách làm của tools/tts-local/server.py (nạp lười)."""

    def __init__(self):
        self._lock = threading.Lock()  # model không an toàn đa luồng: xử lý tuần tự
        self._tts = None
        self._stt = None

    def _vieneu(self):
        if self._tts is None:
            from vieneu import Vieneu

            self._tts = Vieneu()
        return self._tts

    def _whisper(self):
        if self._stt is None:
            from faster_whisper import WhisperModel

            self._stt = WhisperModel(os.environ.get('WHISPER_MODEL', 'medium'), device='cpu', compute_type='int8')
        return self._stt

    def synthesize(self, text, voice):
        import numpy as np
        import soxr
        import soundfile as sf

        with self._lock:
            engine = self._vieneu()
            known = {vid for _, vid in engine.list_preset_voices()}
            if voice not in known:
                raise RuntimeError(f'giọng mẫu không có: {voice}')
            audio = engine.infer(text, voice=voice, temperature=TEMPERATURE)
            rate = engine.sample_rate
        audio = np.asarray(audio, dtype=np.float32).reshape(-1)
        if rate != OUT_RATE:
            audio = soxr.resample(audio, rate, OUT_RATE)
        buffer = io.BytesIO()
        sf.write(buffer, np.clip(audio, -1, 1), OUT_RATE, format='WAV', subtype='PCM_16')
        return buffer.getvalue()

    def transcribe(self, wav):
        import numpy as np
        import soundfile as sf

        # Không đưa câu mong đợi làm prompt cho Whisper: như vậy là tự chấm đúng cho mình.
        # Đoạn rất ngắn làm Whisper "ảo giác": đệm 0,5 s lặng hai đầu, tắt nối ngữ cảnh.
        audio, rate = sf.read(io.BytesIO(wav), dtype='float32', always_2d=False)
        if audio.ndim > 1:
            audio = audio.mean(axis=1)
        pad = np.zeros(int(rate * 0.5), dtype=np.float32)
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as handle:
            sf.write(handle, np.concatenate([pad, audio, pad]), rate, format='WAV', subtype='PCM_16')
            path = handle.name
        try:
            with self._lock:
                segments, _ = self._whisper().transcribe(
                    path, language='vi', beam_size=5, vad_filter=False,
                    condition_on_previous_text=False, temperature=0.0, without_timestamps=True,
                )
                return ' '.join(segment.text.strip() for segment in segments).strip()
        finally:
            os.unlink(path)


def voice_for(dialect):
    env_name = {'north': 'TTS_VOICE_NORTH', 'central': 'TTS_VOICE_CENTRAL', 'south': 'TTS_VOICE_SOUTH'}[dialect]
    return os.environ.get(env_name) or DEFAULT_VOICES[dialect]


def build_one(engine, job):
    """Dựng một văn bản: thử tới MAX_ATTEMPTS lần, giữ bản nghe đúng nhất (WER thấp nhất)."""
    text = unicodedata.normalize('NFC', job['text']).strip()
    voice = voice_for(job['dialect'])
    best_wav = None
    best_wer = 1.0
    for _attempt in range(MAX_ATTEMPTS):
        wav = engine.synthesize(text, voice)
        try:
            heard = engine.transcribe(wav)
        except Exception:
            heard = ''
        wer = word_error_rate(text, heard)
        if best_wav is None or wer < best_wer:
            best_wav, best_wer = wav, wer
        # Tiếng đơn: STT chép một âm tiết đứng riêng rất kém, dựng lại cũng không hơn -> dừng sớm.
        if wer == 0 or syllable_count(text) <= 1:
            break
    needs = needs_human(text, job['dialect']) or best_wer > WER_NEEDS_HUMAN
    return best_wav, best_wer, needs


def process_job(client, engine, job):
    wav, wer, needs = build_one(engine, job)
    client.submit(job['id'], wav, wer, needs)
    human_note = ', cần người nghe' if needs else ''
    log(f"đã gửi việc {str(job['id'])[:8]}… ({job['dialect']}, {wer:.2f} WER{human_note})")


def main():
    base_url = os.environ.get('BECUTIT_GATEWAY_URL', '').strip()
    token = os.environ.get('BECUTIT_STATION_TOKEN', '').strip()
    if not base_url or not token:
        print('Thiếu BECUTIT_GATEWAY_URL hoặc BECUTIT_STATION_TOKEN.', file=sys.stderr)
        return 2
    if not token.startswith('bct_st_'):
        print('BECUTIT_STATION_TOKEN sai định dạng (phải bắt đầu bằng bct_st_).', file=sys.stderr)
        return 2
    client = GatewayClient(base_url, token)
    engine = LocalEngine()
    log('bắt đầu nhận việc từ Gateway…')
    while True:
        try:
            job = client.claim()
        except Unauthorized:
            log('mã trạm sai hoặc đã thu hồi — dừng chương trình. Hãy cấp mã mới ở trang Trạm.')
            return 1
        except GatewayUnavailable as error:
            log(f'{error}; ngủ {IDLE_SLEEP_SECONDS} giây rồi thử lại.')
            time.sleep(IDLE_SLEEP_SECONDS)
            continue
        if not job:
            time.sleep(IDLE_SLEEP_SECONDS)
            continue
        try:
            process_job(client, engine, job)
        except Unauthorized:
            log('mã trạm sai hoặc đã thu hồi — dừng chương trình. Hãy cấp mã mới ở trang Trạm.')
            return 1
        except GatewayUnavailable as error:
            log(f'{error}; việc sẽ được nhặt lại khi hết hạn khóa.')
            time.sleep(IDLE_SLEEP_SECONDS)
        except Exception as error:  # dựng/check lỗi ở máy này: in loại lỗi, không in token
            log(f'lỗi khi dựng việc {str(job.get("id", "?"))[:8]}…: {type(error).__name__}: {error}')
            time.sleep(IDLE_SLEEP_SECONDS)


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print('\nĐã dừng theo Ctrl+C.', file=sys.stderr)
        raise SystemExit(130)
