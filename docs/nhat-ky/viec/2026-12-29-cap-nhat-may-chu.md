# Cập nhật máy chủ thử `becutit-kr` lên main `debb4b11` (29/12)

Chủ dự án đồng ý ngày 29/12 lúc 15:04: cập nhật máy chủ cho các phần đã gộp (#515, #523, #527, #529, #537). Phần kết bạn (#533, #535) cập nhật lượt sau, khi đã gộp. **Không** gồm #551, #554, #555, #557.

## Trạng thái: chưa cài

Phiên đám mây không có khóa SSH của máy chủ (khóa nằm trên máy tính chủ dự án, cổng 22 chỉ mở cho IP nhà), nên bước cài chạy từ máy đó. Tệp này đủ để phiên trên máy tính làm một mình. Làm xong ghi kết quả vào mục "Kết quả" cuối tệp rồi commit và đẩy lên nhánh `claude/cap-nhat-may-chu-20261229` (`git pull` trước khi sửa).

Quy tắc: repo công khai, không chép khóa, mật khẩu, chuỗi kết nối, IP hay dữ liệu người dùng vào tệp này, nhật ký hay chat. Không in nội dung `/etc/becutit/*.env`. Không bật thêm cờ. Không xóa nhánh Neon hay bản sao lưu cũ.

## Bản nào

| | Bản |
|---|---|
| Mới | tag `thu-ha-tang-19-debb4b11`, main `debb4b11`, có ghép #119 (không xung đột mã) |
| Lấy ở | lượt "Đóng gói Gateway" `52479001651`, artifact `gateway-thu-ha-tang-19-debb4b11` (giữ 14 ngày) |
| Mã băm | sha256 `d03c5f9f1305c7f09a2935b7602e6f36744273202d910f71fd4346626101355b`; đóng gói đã đạt lúc 15:22 |
| Đang chạy | có lẽ `thu-ha-tang-18-90aacc7f`, suy từ gói đóng gần nhất. **Xác nhận bằng bước 1** |

- Cơ sở dữ liệu (nhánh Neon `thu-ha-tang`) đang có 33 migration, mã mới có 34.
- Migration `0033` chỉ thêm ba cột cho phép trống: `refresh_tokens.app_channel`, `refresh_tokens.app_build`, `feedback_reports.app_channel`. Bản cũ vẫn chạy được sau khi đã áp, nên quay lui không cần khôi phục dữ liệu.
- Gateway tự áp migration ở lần đầu mở DB (gọi `/healthz/db` là đủ).
- Không cần biến môi trường mới, chỉ đổi `SENTRY_RELEASE`.
- Web, app và trang quản trị bản cũ hay mới đều chạy được với máy chủ cũ hay mới, vì trường mới không bắt buộc. Thứ tự cập nhật nào cũng được.

## Được cài khi đủ cả ba (thiếu một thì dừng)

```bash
R=PhiHungVo00/CuTit
gh api repos/$R/actions/runs/52477197166 --jq '[.name,.head_sha,.conclusion]'   # CI của main: success
gh api "repos/$R/actions/workflows/phat-hanh.yml/runs?per_page=5" --jq '.workflow_runs[]|[.head_sha[0:8],.status,.conclusion]'   # debb4b11: completed, success
gh api repos/$R/actions/runs/52479001651 --jq '[.name,.head_sha,.conclusion]'   # đóng gói: success
```

1. CI của `debb4b11` là `success`.
2. "Phát hành" của `debb4b11` đã xong.
3. Lượt đóng gói là `success`, và không có ai đang cập nhật hay phát hành nội dung trên máy chủ (`who`, `ps`).

Lượt CI còn chạy thì chờ, đừng cài sớm. Lượt đỏ thì không cài, ghi lại rồi báo chủ dự án.

## 1. Ghi lại bản đang chạy

```bash
readlink -f /opt/becutit/current
ls -1t /opt/becutit/releases
systemctl show becutit-gateway -p ActiveState -p NRestarts
df -h /opt /var/lib/becutit
```

## 2. Sao lưu (bắt buộc, xong mới được đi tiếp)

```bash
# a) DB và kho tệp lên kho Azure ngoài máy chủ
sudo systemctl start becutit-backup.service
systemctl show becutit-backup.service -p Result -p ExecMainStatus       # Result=success, 0
sudo journalctl -u becutit-backup.service -n 10 --no-pager             # có hai dòng "Đã sao lưu ..." của hôm nay
# b) cấu hình
T=$(date -u +%Y%m%d%H%M%S)
sudo cp -p /etc/becutit/gateway.env /etc/becutit/gateway.env.truoc-thu19-$T
```

- c) Thêm một tệp `pg_dump` (định dạng custom) để trên máy chủ như lượt 27/12, quyền `600`, rồi `pg_restore --list <tệp>` phải đọc hết được và có đủ các bảng. Dùng host Neon trực tiếp, không phải `-pooler`, và đừng để chuỗi kết nối hiện ra màn hình.
- d) Ghi lại giờ UTC ngay trước khi cài. Neon giữ lịch sử 6 giờ, nên trong 6 giờ đầu khôi phục được nhánh `thu-ha-tang` về đúng mốc này. Không dựa vào nhánh hay snapshot: đã đủ 10 nhánh, và gói miễn phí không cho chụp snapshot nhánh con (đã thử 15:25).
- a, b hoặc c hỏng thì **dừng**, không cài.

## 3. Cài

Trên máy tính:

```bash
TAG=thu-ha-tang-19-debb4b11
gh run download 52479001651 -R PhiHungVo00/CuTit -n gateway-$TAG -D ./$TAG
scp -r ./$TAG <user>@<may-chu>:/tmp/becutit-goi-$TAG
```

Trên máy chủ:

```bash
TAG=thu-ha-tang-19-debb4b11
DIR=$(mktemp -d /tmp/becutit-release.XXXXXX)
mv /tmp/becutit-goi-$TAG "$DIR/$TAG"
(cd "$DIR/$TAG" && sha256sum -c gateway-$TAG.tar.gz.sha256)            # phải OK
# đổi SENTRY_RELEASE trong /etc/becutit/gateway.env sang mã debb4b11 theo đúng dạng đang có
sudo BECUTIT_RELEASE_BASE_URL="file://$DIR" /opt/becutit/update.sh "$TAG"   # "OK: đang chạy ..."
```

`update.sh` tự quay về bản cũ nếu `/healthz` không lên trong 60 giây. Nó giữ 3 bản mới nhất, nên gói cũ vẫn còn trong `releases`. Giữ lại `$DIR` tới khi kiểm xong.

## 4. Kiểm

- [ ] `curl -fsS https://api-thu.becutit.me/healthz` và `/healthz/db`: 200.
- [ ] `drizzle.__drizzle_migrations` có 34 dòng.
- [ ] `systemctl show becutit-gateway -p NRestarts` không tăng; `journalctl -u becutit-gateway` từ lúc cài không có lỗi mới, không có 500.
- [ ] Khách mới, làm mới token, đăng xuất; `/v1/sync` một lô rồi đọc lại; `/v1/me/export`; xóa tài khoản thử. Không để lại tài khoản thử.
- [ ] CORS: `app.becutit.me` và `admin.becutit.me` được, nguồn lạ không.
- [ ] #505: khách chưa đồng ý `live` gọi `POST /v1/live/words` bị từ chối, không phải 200 hay 500.
- [ ] #529: khách mới gọi các đường luyện tập không còn nhận dữ liệu mẫu (xem PR #529).
- [ ] #537: khách gọi với đầu `x-app-channel: web` và `x-app-build` thì dòng phiên có `app_channel`, `app_build`.
- [ ] Cần chủ dự án tự đăng nhập: trang quản trị có đủ 12 dòng dịch vụ không còn ghi "Máy chủ chưa báo" (#507); mục Số liệu có bảng "Người học đang dùng app nào"; ép nâng APK khi chưa có tệp bị từ chối (#509, chỉ xem, đừng lưu thật).
- #501 (AI nhập tài liệu trùng mã tạm) chỉ gặp khi AI trả sai; đã có kiểm thử tự động, không cần thử trên máy chủ.

## 5. Quay lui

Khi `/healthz/db` lỗi, có 500 mới, hoặc dịch vụ khởi động lại liên tục:

```bash
OLD=<tag ghi ở bước 1>
sudo cp -p /etc/becutit/gateway.env.truoc-thu19-<T> /etc/becutit/gateway.env
sudo ln -sfn /opt/becutit/releases/$OLD /opt/becutit/.current.tmp && sudo mv -T /opt/becutit/.current.tmp /opt/becutit/current
sudo systemctl restart becutit-gateway
curl -fsS https://api-thu.becutit.me/healthz/db
```

Giữ nguyên ba cột mới, không cần khôi phục cơ sở dữ liệu. Chỉ khôi phục dữ liệu khi có mất mát thật, theo `docs/van-hanh/BACKUP.md` mục 5, và hỏi chủ dự án trước.

## Kết quả

Chưa có.
