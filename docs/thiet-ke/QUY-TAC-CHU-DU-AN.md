# Quy tắc chủ dự án đã chốt (giao diện và giao việc)

> **Đọc trước khi sửa giao diện hoặc giao việc viết code.** Ghi ngày 11/12/2026 để các phiên sau không quên.
> Chủ dự án đổi ý thì sửa ngay tệp này, ghi ngày. Khi tệp này trái với tài liệu cũ hơn, tệp này thắng.

## Giao diện

| # | Quy tắc |
|---|---|
| 1 | Dùng **bộ Cu Tít 11 tư thế viền sticker** đã duyệt ngày 12/12/2026 ([PR #138](https://github.com/PhiHungVo00/CuTit/pull/138), `packages/ui/assets/cutit/`). Bốn tư thế trích từ prototype HTML không được dùng làm ảnh nhân vật. [Ảnh nền xanh lá do chủ dự án gửi ngày 12/12/2026](nhan-vat/BO-NHAN-VAT-DUNG-12-12.webp) là mẫu bộ nhân vật đúng. |
| 2 | **Chỉ làm theme sáng.** Theme tối làm sau cùng. |
| 3 | Desktop dùng **khung 3 cột**. |
| 4 | Màn toàn màn hình (bài học, nhập vai, kiểm tra, tin nhắn…) **vẫn giữ tab trái**, nội dung **giãn hết khung**. |
| 5 | Màn gọi giữa người với người theo **kiểu iMessage**, **avatar người gọi ở giữa**. Màn gọi thoại và gọi video với Cu Tít theo **kiểu Gemini Live** (24/12/2026): Cu Tít ở giữa, thanh gọi dưới cùng, video phủ kín màn. |
| 6 | **Không vượt ngân sách CSS.** Mỗi nhóm CSS lười giữ trần riêng của nhóm đó; 14.6 kB là trần của nhóm đầu tiên ("CSS lười theo nhóm màn"), không phải tổng của mọi CSS lười. Nâng bất kỳ trần nào cũng cần chủ dự án duyệt. |
| 7 | Bố cục màn điện thoại theo [`QUY-TAC-MOBILE.md`](QUY-TAC-MOBILE.md) (18/12/2026). Câu nhắc chỉ hiện trong bong bóng Cu Tít khi vào app, không là dòng chữ tĩnh. |

Ngoài hình nhân vật Cu Tít, prototype HTML là chuẩn về hình ảnh. Dữ liệu giả trong prototype không được đưa vào app (xem [SAN-PHAM-UI.md](SAN-PHAM-UI.md)).
Báo cáo thay đổi nhìn thấy được bằng bảng hoặc ảnh so sánh: mẫu bên trái, app bên phải.

## Giao việc viết code

Claude rà soát, chạy kiểm thử và làm git; công cụ ngoài viết mã. **Ngoại lệ tới hết 31/12/2026** (23/12): Claude được viết code không đổi giao diện.

Chủ dự án chốt 25/12/2026 (thay các thứ tự công cụ trước đó):

| Việc | Công cụ | Model | Mức |
|---|---|---|---|
| Giao diện | agy CLI (Antigravity) | `gemini-helium-high` | high |
| Logic (chính) | OpenCode | `opencode/deepseek-v4.1-flash-free` (bản 1214) | `low` |
| Logic (thêm) | agy CLI | `claude-sonnet-5-5-medium` | medium |

```powershell
& "$env:LOCALAPPDATA\agy\bin\agy.exe" --gemini_dir="C:/Users/ADMIN/.gemini-cutit" --mode accept-edits --model gemini-helium-high --output-format json -p "<việc>"
```

```powershell
opencode run --standalone --auto -m "opencode/deepseek-v4.1-flash-free#low" "<việc>"
```

- Logic giao OpenCode trước, agy Sonnet 5.5 sau (cách phiên điều phối hiểu lời dặn).
- agy phải có `--gemini_dir` riêng (thiếu thì treo vì nạp nhiều MCP), hạn chờ từ 7 phút. Kèm `--settings` chặn `command(*)` và `mcp(*)`; người giao tự chạy test và chụp ảnh.
- Codex không còn trong bảng. Nếu được giao lại thì chạy **không sandbox** (25/12).
- Model có đuôi `-free` có thể cho nhà cung cấp giữ dữ liệu gửi lên (chưa kiểm). Model `-free` khác thì hỏi trước lần dùng đầu. Không nạp tiền.
- Không gửi khóa, token hay dữ liệu người dùng cho công cụ nào.

## Chạy ở đâu (25/12/2026)

- Khâu nào chạy được trên máy ảo hoặc đám mây thì không chạy trên máy cá nhân; việc chuyển đổi giao CLI nghiên cứu (so vài giải pháp) rồi làm.
- Chỉ dùng gói miễn phí, không nhập thẻ, khóa không vào repo. Repo công khai nên log, artifact và Release coi như công khai: chỉ dùng tài khoản thử, không đưa dữ liệu thật lên.
- Máy ảo Azure đang chạy máy chủ app, không dùng để dựng.

## Gộp nhánh

- PR **không đổi giao diện**: được tự gộp vào `main` khi CI xanh (chủ dự án cho phép 18/12/2026). Test thật bị đỏ hoặc bị bỏ qua thì không tính là xanh.
- PR **đổi giao diện**: chờ chủ dự án duyệt ảnh.
- PR mà chủ dự án đã dặn không gộp thì lệnh dừng đó vẫn còn hiệu lực.
