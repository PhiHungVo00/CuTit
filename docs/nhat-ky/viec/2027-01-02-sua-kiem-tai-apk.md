# Sửa bước kiểm sau khi đăng bản RN

Phiên Claude. Lượt `phat-hanh` đầu ở chế độ RN (main `96358fd5`) báo đỏ ở bước "Kiểm Web và hai kênh RN đã đăng": Cloudflare trả 308 từ `/tai-apk` sang `/tai-apk/`, `curl` không đi theo nên tệp rỗng. Đã đăng đúng; chỉ bước kiểm sai. Thêm `-L` (chỉ theo https) trong `.github/workflows/phat-hanh.yml`.

Đã kiểm: lệnh mới tải được trang thật và thấy đủ hai link. Chưa kiểm: lượt workflow sau khi gộp.
