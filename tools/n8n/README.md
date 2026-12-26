# Chạy n8n trên Windows

Hai bản tổng hợp phát hành và việc đang mở hiện chạy bằng GitHub Actions. Xem tại **Actions → Tổng hợp CuTit → chọn lượt chạy → Summary**. Cấu hình n8n bên dưới được giữ để dành, hiện không cần cài.

n8n chỉ mở trên máy này tại `http://127.0.0.1:5678`. Múi giờ là `Asia/Ho_Chi_Minh` và tính năng gửi dữ liệu chẩn đoán đã tắt trong cấu hình. **Máy tắt thì n8n không chạy**, kể cả các quy trình đã hẹn giờ. [Cài n8n bằng Docker](https://docs.n8n.io/deploy/host-n8n/install-options/install-with-docker) · [Tắt telemetry](https://docs.n8n.io/deploy/host-n8n/configure-n8n/security/control-telemetry)

## Yêu cầu

- **RAM** — Docker Desktop trên Windows yêu cầu máy có ít nhất 8 GB RAM. RAM n8n dùng tùy quy trình và lượng dữ liệu xử lý. Mức tối thiểu riêng cho n8n **chưa kiểm**. [Yêu cầu Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) · [Bộ nhớ n8n](https://docs.n8n.io/deploy/host-n8n/configure-n8n/scaling/fix-memory-issues)
- **Đĩa** — Chừa chỗ cho Docker Desktop, image n8n, dữ liệu và bản sao lưu. Mức dung lượng tối thiểu riêng cho n8n **chưa kiểm**. [Dữ liệu n8n lưu ở đâu](https://docs.n8n.io/deploy/host-n8n/install-options/install-with-docker#using-with-postgresql)

## Khởi động và dừng

Mở Docker Desktop ở chế độ Linux containers. Mở PowerShell tại thư mục gốc của repo rồi vào thư mục n8n.

```powershell
Set-Location .\tools\n8n
```

Nếu cổng 5678 đang bận và chưa có `.env`, sao chép tệp mẫu bằng lệnh dưới đây. Sau đó mở `.env` và đổi số cổng. Tệp `.gitignore` ở gốc repo đã bỏ qua `.env`. Không commit tệp `.env` thật.

```powershell
Copy-Item -LiteralPath .env.example -Destination .env
```

Khởi động, rồi mở [n8n trên máy này](http://127.0.0.1:5678) và tạo tài khoản chủ. Nếu đã đổi cổng, dùng số mới trong địa chỉ.

```powershell
docker compose up -d
```

Để dừng, chạy lệnh sau trong cùng thư mục. Dữ liệu vẫn nằm trong volume `cutit-n8n_n8n_data`.

```powershell
docker compose stop
```

## Nhập workflow

Trong n8n, tạo một workflow trống. Mở menu **⋯** trên màn hình chỉnh sửa, chọn **Import JSON** và chọn tệp `.json` trong `tools/n8n/workflows/`. Nếu chưa có tệp ở đó, cần đặt tệp workflow vào trước. Nhập lại thông tin kết nối nếu được hỏi, rồi lưu và chạy thử. [Hướng dẫn nhập workflow](https://docs.n8n.io/build/manage-workflows/export-and-import)

Sau khi nhập một trong hai workflow tổng hợp, bấm **Execute workflow**, mở node **Bản tổng hợp** và đọc trường `banTin` trong **Output**. Để xem lại, mở **Executions** và chọn lần chạy. Khi được kích hoạt, mỗi workflow chạy hằng ngày lúc 08:00 theo giờ Việt Nam.

## Sao lưu và cập nhật

1. Dừng n8n như trên. Trong giao diện cổ điển của Docker Desktop, đăng nhập rồi chọn **Volumes → cutit-n8n_n8n_data → Exports → Quick export → Local file**. Lưu bản sao ngoài repo vì volume chứa cả cơ sở dữ liệu và khóa mã hóa. Nếu có `.env`, cất một bản ở nơi riêng tư. [Sao lưu volume bằng Docker Desktop](https://docs.docker.com/desktop/use-desktop/volumes/#export-a-volume)
2. Cấu hình đang ghim bản ổn định `3.7.6`. Khi muốn cập nhật, đọc ghi chú phát hành rồi thay số phiên bản ở dòng `image` trong `docker-compose.yml` bằng số bản ổn định mới. [Bản phát hành n8n](https://docs.n8n.io/changelog)
3. Chạy lần lượt hai lệnh dưới đây trong `tools/n8n/`, rồi mở n8n và kiểm tra workflow. [Cập nhật bằng Docker Compose](https://docs.n8n.io/deploy/host-n8n/install-options/install-with-docker#updating-docker-compose)

```powershell
docker compose pull
```

```powershell
docker compose up -d
```

## Giấy phép

**Được dùng nội bộ.** Sustainable Use License cho phép dùng n8n cho công việc nội bộ của chính tổ chức, dùng cá nhân hoặc phi thương mại. Nếu bán quyền truy cập n8n như một dịch vụ, cần thỏa thuận riêng với n8n. [Giấy phép n8n](https://docs.n8n.io/n8n-community-license)
