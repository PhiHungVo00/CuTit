# Tự phát hành khi gộp vào main

Mỗi lần main có thay đổi của app và CI xanh, GitHub dựng rồi đăng:

| Thứ được đăng | Nơi |
|---|---|
| App web | app.becutit.me |
| Trang giới thiệu, trang tải, APK có chữ ký | becutit.me |
| Trang quản trị | admin.becutit.me |

Máy chủ Gateway tự hỏi becutit.me mỗi 5 phút để biết số phiên bản mới, sau đó app trên điện thoại hiện thẻ cập nhật. Gateway (phần máy chủ) **không** tự triển khai theo luồng này.

Chỉ đổi tài liệu, test hoặc Gateway thì không phát hành. Số phiên bản tự tăng ở số cuối; muốn nhảy số lớn hơn thì sửa `version` trong `apps/host-shell/package.json`.

## Bật lần đầu (chủ dự án làm)

1. **Đăng tay một bản trước** để becutit.me có `/apk/app-versions.json` và `/apk/ban-dang-chay.txt` (mã commit 40 ký tự). Thiếu hai tệp này thì luồng dừng.
2. **Tạo token Cloudflare:** [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens) → *Create Token* → *Create Custom Token*. Chỉ thêm một quyền: **Account / Cloudflare Pages / Edit**, *Account Resources* chọn đúng tài khoản đang giữ becutit.me. Không thêm quyền DNS.
3. **Nạp khóa:** trên máy có keystore, chạy lệnh dưới rồi dán Account ID và token khi được hỏi. Không dán vào chat.

   ```powershell
   pwsh -File tools/van-hanh/nap-khoa-github.ps1
   ```

4. **Bật:**

   ```powershell
   gh variable set PHAT_HANH_BAT --body true --repo PhiHungVo00/CuTit
   ```

Tắt khẩn cấp: chạy lại lệnh ở bước 4 với `false`.

`PHAT_HANH_BAT` còn cho phép tự đăng APK React Native chưa thử máy thật (xem [PHAT-HANH-RN.md mục 6](PHAT-HANH-RN.md)).

## Máy ảo Gateway (một lần)

- Chép `tools/van-hanh/dong-bo-phien-ban.mjs` vào `/opt/becutit/van-hanh/`, hai tệp `becutit-phien-ban.*` vào `/etc/systemd/system/`.
- Chép `app-versions.json` đầu tiên vào `/var/lib/becutit/`, đặt `APP_VERSIONS_FILE=/var/lib/becutit/app-versions.json` và `APK_DOWNLOAD_HOSTS=becutit.me` trong tệp cấu hình Gateway, khởi động lại Gateway.
- `systemctl enable --now becutit-phien-ban.timer`.

Máy ảo từ chối bản lùi số, sai địa chỉ tải hoặc tự đòi ép cập nhật. Ép cập nhật (`minBuild`) chỉ sửa tay trên máy ảo; đã sửa thì lần phát hành sau phải có cùng `minBuild` trong tệp đang đăng.

## Rủi ro cần biết

- **Khóa ký nằm trong GitHub.** Ai đưa được mã vào main thì mã đó được ký và tới máy người dùng. Hiện main chưa có luật bảo vệ và các thành viên có quyền ghi đều đẩy được. Nên bật bảo vệ main (bắt buộc qua PR và CI) trước khi bật luồng này.
- Khóa chỉ mở cho nhánh main, chỉ bước ký nhận được, bước đó không cài thư viện ngoài.
- **Giữ một bản sao keystore ngoài GitHub.** GitHub không cho đọc lại khóa đã nạp. Mất keystore thì người dùng phải gỡ app cài lại.
- Nghi lộ token Cloudflare: thu hồi ở trang token, tạo cái mới, chạy lại bước 3. Nghi lộ keystore: tắt luồng ngay; đổi khóa nghĩa là người dùng phải gỡ app cài lại.
- App cài tay trên Android vẫn cần người dùng bấm "Cài đặt" mỗi lần.
