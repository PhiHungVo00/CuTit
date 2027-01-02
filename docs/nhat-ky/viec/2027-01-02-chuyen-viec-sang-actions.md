# Chuyển việc lặp lại của phiên agent sang GitHub Actions (02/01/2027)

Phiên Claude cloud, chủ dự án yêu cầu "việc gì github action có thể làm được thì cho nó làm". Việc nhận ở #660.

## Làm gì

- `.github/workflows/kiem-may-chu-thu.yml` + `tools/van-hanh/kiem-may-chu.mjs`: bộ kiểm api-thu (sức khỏe, mã băm gói nội dung, tài khoản khách tạo rồi xóa, chặn route, CORS).
- `.github/workflows/chay-lai-job-do.yml`: CI của PR đỏ lần đầu thì tự chạy lại job hỏng một lần.
- `AGENTS.md`: bảng việc nào giao cho workflow nào.

## Đã kiểm

- Chạy `node tools/van-hanh/kiem-may-chu.mjs` với api-thu thật: 17/17 bước đạt (kho bài bản 18, 11 gói).
- Hai tệp YAML đọc được.

## Chưa kiểm

- `chay-lai-job-do.yml` chỉ chạy sau khi vào `main`.

## Còn lại

- "Allow auto-merge": chủ dự án đã bật 02/01.
- Gộp PR #661 sau khi 1.1.0 đã phát hành (main 96358fd5).
- Cập nhật máy chủ thử bằng nút bấm: cần đặt khóa triển khai vào GitHub, chưa làm.
