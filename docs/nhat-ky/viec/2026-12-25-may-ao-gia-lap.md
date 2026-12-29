# Thử nhanh trên giả lập Android đám mây · 25/12/2026

| Phương án | Gói miễn phí và khả năng chạy giả lập |
|---|---|
| GitHub Actions | Runner Linux chuẩn miễn phí cho repo công khai, có KVM và dùng được với tài khoản GitHub hiện có, không cần thẻ. Có bộ lọc đường dẫn trên PR và nơi lưu ảnh của từng lượt chạy. [Runner](https://docs.github.com/en/actions/reference/runners/github-hosted-runners), [cú pháp workflow](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax). |
| CircleCI Free | Đăng ký miễn phí không cần thẻ, có 30.000 credit/tháng ở gói Free và Android machine image hỗ trợ ảo hóa lồng nhau. Cần thêm tài khoản, tích hợp repo và theo dõi credit. [Giá](https://circleci.com/pricing/), [máy Android](https://circleci.com/docs/guides/execute/android-machine-image/). |
| Bitrise Hobby | Có 500 phút/tháng nhưng yêu cầu xác minh thẻ, nên loại. [Gói Hobby](https://bitrise.io/hobby-plan). |

**Chọn GitHub Actions** vì repo đã ở GitHub và runner chuẩn đáp ứng cả build lẫn giả lập. Workflow chạy khi PR chạm đúng workflow hoặc script. Nút chạy thủ công có sau khi workflow vào nhánh mặc định. [Sự kiện GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch).

Job dựng Play Debug bằng Node 24, Corepack/pnpm 12.9.1 và JDK 21. Android 35 kết nối Gateway loopback qua `10.0.2.2`. Script dùng WebView thật, yêu cầu cả hai POST từ app trả 2xx, kiểm mã khôi phục qua sự hiện diện của phần tử và mở form đăng ký. Tài khoản khách dùng một lần nằm trong PGlite RAM. Log HTTP chỉ ghi phương thức, đường dẫn và mã trạng thái. Ảnh màn Học, Đăng nhập và Tạo tài khoản được giữ 7 ngày. [Mạng giả lập](https://developer.android.com/studio/run/emulator-networking-address), [gỡ lỗi WebView](https://developer.chrome.com/docs/devtools/remote-debugging/webviews/).

Đã đọc skill, mã nguồn hiện tại và hai tệp của nhánh QA cũ. Lượt QA cuối báo mã thoát 1, phần log chi tiết cần đăng nhập nên chưa xác định được nguyên nhân. Script mới tự viết theo API và tài liệu, không sao chép mã từ nhánh QA hay nguồn ngoài. [Lượt QA cũ](https://github.com/PhiHungVo00/CuTit/actions/runs/50068012624).

**Kiểm chứng** mới đối chiếu tĩnh cấu hình build, tuyến WebView, nhãn hai ngôn ngữ và điều kiện HTTP. Chưa xác minh việc cài phụ thuộc, dựng APK, cấp KVM, boot AVD, hai phản hồi thực tế hoặc tải ảnh trên runner. Chưa chạy build hay kiểm thử trên máy cá nhân. Lượt PR đầu tiên là bước nghiệm thu.
