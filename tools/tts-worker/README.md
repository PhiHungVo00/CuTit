# Trạm dựng âm thanh (`tools/tts-worker`)

Một tiến trình chạy trên máy nhóm: nhận văn bản từ hàng chờ của Gateway, dựng giọng bằng
VieNeu-TTS tại máy, tự kiểm bằng faster-whisper, rồi gửi WAV về thành bản **chờ duyệt**.
Người duyệt nghe và duyệt trong trang quản trị (mục Nội dung → Âm thanh) trước khi phát hành.

## Cấp mã trạm

1. Đăng nhập trang quản trị bằng tài khoản **chủ app (owner)**, mở mục **Trạm dựng âm thanh**.
2. Đặt tên trạm (ví dụ `Máy nhóm`) rồi bấm **Tạo trạm**.
3. Chép mã `bct_st_…` hiện ra **một lần duy nhất** và giữ bí mật như mật khẩu: máy chủ chỉ lưu
   băm của mã nên không xem lại được. Mất mã thì vào trang Trạm thu hồi trạm đó và tạo trạm mới.

## Cài đặt (một lần, venv ngoài repo — như skill `dung-am-thanh`)

```powershell
uv venv --python 3.11 %USERPROFILE%\.becutit\tts
uv pip install --python %USERPROFILE%\.becutit\tts\Scripts\python.exe vieneu faster-whisper soundfile soxr
```

## Chạy

```powershell
$env:BECUTIT_GATEWAY_URL = 'http://localhost:4000'
$env:BECUTIT_STATION_TOKEN = '<mã trạm>'
%USERPROFILE%\.becutit\tts\Scripts\python.exe -X utf8 tools/tts-worker/worker.py
```

Bấm `Ctrl+C` để dừng. Máy tắt thì việc nằm chờ trong hàng chờ; app người học đọc bằng
giọng máy cho tới khi có bản ghi đã duyệt.

## Biến môi trường

| Biến | Ý nghĩa |
|---|---|
| `BECUTIT_GATEWAY_URL` | Địa chỉ Gateway (bắt buộc) |
| `BECUTIT_STATION_TOKEN` | Mã trạm `bct_st_…` (bắt buộc, giữ bí mật, không ghi vào log) |
| `TTS_VOICE_NORTH` / `TTS_VOICE_CENTRAL` / `TTS_VOICE_SOUTH` | Tên giọng mẫu VieNeu theo miền (mặc định như `tools/tts-local/server.py` dùng với Gateway) |
| `WHISPER_MODEL` | Model faster-whisper để tự kiểm (mặc định `medium`) |

## Hành vi

- Hỏi việc (`POST /v1/station/jobs/claim`): Gateway khóa văn bản cho trạm này **10 phút** để
  hai trạm không dựng trùng; hết khóa mà chưa nộp thì trạm khác (hoặc lần chạy sau) nhặt lại.
  Không có việc thì ngủ **30 giây** rồi hỏi lại.
- Dựng bằng VieNeu-TTS và kiểm bằng faster-whisper, cùng cách với `tools/tts-local/server.py`
  và skill `dung-am-thanh` (không đưa câu mong đợi làm gợi ý cho Whisper).
- **Tiếng một âm tiết và miền Trung luôn gửi kèm cờ "cần người nghe"** (`needsHuman`), máy chủ
  cũng tự ép cờ này — người duyệt phải nghe trước khi duyệt. Câu nghe sai chữ nhiều (WER > 0,2)
  cũng mang cờ này.
- Dựng lại tối đa 3 lần khi nghe sai chữ, giữ bản đúng nhất để gửi về.
- Mã sai hoặc đã thu hồi: chương trình dừng kèm thông báo, không thử lại vô hạn.
- Mã trạm không bao giờ xuất hiện trong log của chương trình.
