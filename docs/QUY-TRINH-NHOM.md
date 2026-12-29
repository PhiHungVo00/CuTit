# Quy trình làm việc nhóm (dễ hiểu)

Dành cho cả người không chuyên. Mục tiêu: nhiều người và công cụ AI cùng làm mà không giẫm việc nhau.

## 1. Trước khi làm: kiểm ai đang giữ

- **Trên GitHub:** xem tab **Issues** và **Pull requests**, gõ tên tệp hoặc từ khóa vào ô tìm kiếm. Với Pull request, mở PR rồi xem tab **Files changed** để biết tệp đang sửa.
- **Bằng lệnh:** cần Node và GitHub CLI (`gh`) đã đăng nhập. Chạy `node tools/ai-dang-giu/main.mjs <tệp hoặc từ khóa>`. Lệnh mất khoảng một, hai phút trên máy có nhiều thư mục làm việc. Lệnh chỉ đọc: dò issue mở, PR mở (kể cả tệp trong PR), nhánh mới đẩy lên remote chưa vào `main`, thư mục làm việc trên **chính máy bạn** có thay đổi chưa commit. Nó không thấy máy người khác.

Có người đang giữ (issue, PR, nhánh hoặc thay đổi khớp): **không sửa**, hỏi họ hoặc chờ. Báo "KHÔNG kiểm được..." nghĩa là chưa chắc trống, cần kiểm lại.

## 2. Nhận việc: mở issue trước khi sửa

Vào https://github.com/PhiHungVo00/CuTit/issues/new?template=nhan-viec.md , điền mẫu rồi gửi. Với công cụ AI, có thể nhờ chạy `gh issue create` (mẫu ở `AGENTS.md` mục 7). Hai issue trùng việc thì **issue số nhỏ hơn được giữ**, người kia dừng.

## 3. Đặt tên nhánh

`<tên-bạn>/<việc-ngắn-không-dấu>`, ví dụ `lan/sua-loi-dang-nhap`.

## 4. Mở Pull request nháp sớm

Sau commit đầu tiên, mở ngay Pull request dạng nháp (**Draft**) để người khác biết bạn đang làm gì. Một việc: một nhánh, một Pull request.

## 5. Khi bot nhắc trùng tệp

Bot (CI `nhac-trung-tep`) chỉ bình luận nhắc, **không chặn gộp**, chỉ chạy khi bạn mở hoặc cập nhật Pull request. Khi được nhắc: nhắn người giữ Pull request kia, thống nhất ai gộp trước, người sau cập nhật lại.

## 6. Ghi nhật ký

Mỗi việc một tệp `docs/nhat-ky/viec/YYYY-MM-DD-<ten>.md`, ví dụ `2026-12-25-sua-loi-dang-nhap.md`.

## 7. Khi xong hoặc bỏ việc

Đóng issue lại, ghi rõ lý do nếu bỏ.

## 8. Đoạn dán cho công cụ AI của bạn

```text
Trước khi sửa gì, đọc AGENTS.md và docs/QUY-TRINH-NHOM.md.
Rồi chạy: node tools/ai-dang-giu/main.mjs <tệp hoặc từ khóa>
Có người đang giữ hoặc có nguồn KHÔNG kiểm được thì dừng, báo tôi ai/nhánh/issue nào; không tự sửa.
```

> Repo công khai: không ghi khóa, mật khẩu hay dữ liệu cá nhân vào issue, Pull request hay nhật ký.
