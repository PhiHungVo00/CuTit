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
| 5 | Màn gọi theo **kiểu iMessage**, **avatar người gọi ở giữa**. |
| 6 | **Không vượt ngân sách CSS.** Mỗi nhóm CSS lười giữ trần riêng của nhóm đó; 14.6 kB là trần của nhóm đầu tiên ("CSS lười theo nhóm màn"), không phải tổng của mọi CSS lười. Nâng bất kỳ trần nào cũng cần chủ dự án duyệt. |
| 7 | Bố cục màn điện thoại theo [`QUY-TAC-MOBILE.md`](QUY-TAC-MOBILE.md) (18/12/2026). Câu nhắc chỉ hiện trong bong bóng Cu Tít khi vào app, không là dòng chữ tĩnh. |

Ngoài hình nhân vật Cu Tít, prototype HTML là chuẩn về hình ảnh. Dữ liệu giả trong prototype không được đưa vào app (xem [SAN-PHAM-UI.md](SAN-PHAM-UI.md)).
Báo cáo thay đổi nhìn thấy được bằng bảng hoặc ảnh so sánh: mẫu bên trái, app bên phải.

## Giao việc viết code

Claude chỉ rà soát thay đổi. Codex hoặc OpenCode chịu trách nhiệm viết mã, chạy kiểm thử, đẩy và gộp nhánh.

**Việc giao diện ưu tiên giao Codex** (18/12/2026); Codex hết hạn mức thì việc giao diện chuyển sang Gemini qua Antigravity CLI (chủ dự án nêu 23/12/2026), việc khác chuyển sang OpenCode.

Khi Codex hết hạn mức, dùng tạm OpenCode. Chủ dự án chấp thuận chạy OpenCode không cần sandbox. Phải kiểm tra định kỳ hạn mức Codex và chuyển phần việc chưa xong về Codex ngay khi hạn mức được khôi phục.

| Thứ tự | Công cụ | Model | Mức suy luận |
|---|---|---|---|
| Chính | Codex CLI | Sol 6.2 (`gpt-6.2-sol`) | `medium` |
| Khi Codex hết quota | OpenCode CLI | DeepSeek V4.1 Flash bản miễn phí của chính OpenCode (`opencode/deepseek-v4.1-flash-free`), không qua OpenRouter (18/12/2026) | tối đa (`max`) |

```powershell
codex exec -m gpt-6.2-sol -c model_reasoning_effort="medium" --sandbox workspace-write -C <thư-mục> "<việc>"
```

```powershell
opencode run --standalone --auto -m "opencode/deepseek-v4.1-flash-free#max" "<việc>"
```

Dự phòng giao diện, Gemini qua Antigravity CLI (Git Bash, chạy trong worktree riêng):

```bash
~/AppData/Local/agy/bin/agy.exe --gemini_dir="C:/Users/ADMIN/.gemini-cutit" --mode accept-edits --model gemini-4-hydrogen-high \
  --settings '{"useG1Credits":false,"permissions":{"allow":[],"deny":["command(*)","mcp(*)"]}}' \
  --output-format json -p "<việc>" </dev/null
```

- Phải có `--gemini_dir` riêng: cấu hình chung của máy tải hàng chục MCP nên lệnh treo. Phần đăng nhập vẫn dùng chung.
- Gemini chỉ đọc và sửa tệp, không chạy được lệnh. Bên giao việc phải chạy test, e2e và chụp ảnh. Nhắc nó tìm cả test e2e bị ảnh hưởng.
- Đặt hạn chờ ít nhất 7 phút: việc nhỏ mất 49 đến 265 giây khi máy tải nặng. Tài khoản có trần tuần, xem bằng `agy.exe usage`.
- Không chạy Codex với `--dangerously-bypass-approvals-and-sandbox`.
- Lệnh OpenCode ở trên đã chạy được với mức `max` ngày 18/12/2026.
- Model có đuôi `-free` có thể cho nhà cung cấp giữ dữ liệu gửi lên (chưa kiểm). Chủ dự án đã cho dùng DeepSeek miễn phí nói trên (18/12/2026); model `-free` khác thì hỏi trước lần dùng đầu.
- Không gửi khóa, token hay dữ liệu người dùng cho công cụ nào.

## Gộp nhánh

- PR **không đổi giao diện**: được tự gộp vào `main` khi CI xanh (chủ dự án cho phép 18/12/2026). Test thật bị đỏ hoặc bị bỏ qua thì không tính là xanh.
- PR **đổi giao diện**: chờ chủ dự án duyệt ảnh.
- PR mà chủ dự án đã dặn không gộp thì lệnh dừng đó vẫn còn hiệu lực.
