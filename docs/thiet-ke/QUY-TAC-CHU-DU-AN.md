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

Claude rà soát và điều phối; Codex/OpenCode viết mã, chạy kiểm thử, đẩy và gộp nhánh. **Ngoại lệ tới hết 31/12/2026** (23/12): Claude được viết code không đổi giao diện; giao diện vẫn giao Codex.

| Việc | Công cụ, theo thứ tự | Mức suy luận |
|---|---|---|
| Giao diện | Codex CLI `gpt-6.2-sol`; hết hạn mức thì Gemini qua Antigravity CLI (23/12) | Codex `medium` |
| Logic | Codex khi còn hạn mức; rồi `opencode/deepseek-v4.1-flash-free` → `orcarouter/deepseek/deepseek-v4.1-flash-1214-free` → `opencode/muse-ember-1.1-free` | DeepSeek `low` (24/12), Muse `max` |

```powershell
codex exec -m gpt-6.2-sol -c model_reasoning_effort="medium" --dangerously-bypass-approvals-and-sandbox -C <thư-mục> "<việc>"
```

```powershell
opencode run --standalone --auto -m "opencode/deepseek-v4.1-flash-free#low" "<việc>"
```

- **Codex và OpenCode chạy không sandbox** (chủ dự án chốt 25/12/2026). Giao đề bài rõ thư mục làm việc và rà diff sau mỗi lượt.
- Model có đuôi `-free` có thể cho nhà cung cấp giữ dữ liệu gửi lên (chưa kiểm). Model `-free` ngoài danh sách trên thì hỏi trước lần dùng đầu. Không nạp tiền.
- Không gửi khóa, token hay dữ liệu người dùng cho công cụ nào.

## Gộp nhánh

- PR **không đổi giao diện**: được tự gộp vào `main` khi CI xanh (chủ dự án cho phép 18/12/2026). Test thật bị đỏ hoặc bị bỏ qua thì không tính là xanh.
- PR **đổi giao diện**: chờ chủ dự án duyệt ảnh.
- PR mà chủ dự án đã dặn không gộp thì lệnh dừng đó vẫn còn hiệu lực.
