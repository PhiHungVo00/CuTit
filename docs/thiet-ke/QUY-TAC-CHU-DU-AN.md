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
| 5 | Gọi thoại theo **kiểu iMessage**, **avatar người gọi ở giữa**. **Gọi video toàn màn hình kiểu Zalo** (chủ dự án đổi ý 13/12/2026, PR #163): hình người kia phủ màn (gọi Cu Tít thì Cu Tít phủ màn), hình mình là ô nhỏ kéo được ở góc, tên + trạng thái + giờ ở trên, nút tròn đè ở đáy, chạm vào hình để ẩn/hiện nút. Chỉ lấy Zalo làm mẫu bố cục, không dùng logo, màu hay hình của Zalo. |
| 6 | **Không vượt ngân sách CSS.** Mỗi nhóm CSS lười giữ trần riêng của nhóm đó; 14.6 kB là trần của nhóm đầu tiên ("CSS lười theo nhóm màn"), không phải tổng của mọi CSS lười. Nâng bất kỳ trần nào cũng cần chủ dự án duyệt. |

Ngoài hình nhân vật Cu Tít, prototype HTML là chuẩn về hình ảnh. Dữ liệu giả trong prototype không được đưa vào app (xem [SAN-PHAM-UI.md](SAN-PHAM-UI.md)).
Báo cáo thay đổi nhìn thấy được bằng bảng hoặc ảnh so sánh: mẫu bên trái, app bên phải.

## Giao việc viết code

Claude chỉ rà soát thay đổi. Codex hoặc OpenCode chịu trách nhiệm viết mã, chạy kiểm thử, đẩy và gộp nhánh.

Khi Codex hết hạn mức, dùng tạm OpenCode. Chủ dự án chấp thuận chạy OpenCode không cần sandbox. Phải kiểm tra định kỳ hạn mức Codex và chuyển phần việc chưa xong về Codex ngay khi hạn mức được khôi phục.

| Thứ tự | Công cụ | Model | Mức suy luận |
|---|---|---|---|
| Chính | Codex CLI | Sol 6.2 (`gpt-6.2-sol`) | `medium` |
| Khi Codex hết quota | OpenCode CLI | Ember Muse 1.1 (`opencode/muse-ember-1.1-free`) | tối đa (`max`) |

```powershell
codex exec -m gpt-6.2-sol -c model_reasoning_effort="medium" --sandbox workspace-write -C <thư-mục> "<việc>"
```

```powershell
opencode run -m "opencode/muse-ember-1.1-free#max" "<việc>"
```

- Không chạy Codex với `--dangerously-bypass-approvals-and-sandbox`.
- Lệnh OpenCode ở trên **chưa chạy thử**; kiểm mức `max` có được model nhận không trong lần dùng đầu.
- Model có đuôi `-free` có thể cho nhà cung cấp giữ dữ liệu gửi lên (chưa kiểm). Hỏi chủ dự án trước lần dùng đầu.
- Không gửi khóa, token hay dữ liệu người dùng cho công cụ nào.

## Gộp nhánh

Hỏi chủ dự án trước khi gộp bất cứ gì vào `main`.
