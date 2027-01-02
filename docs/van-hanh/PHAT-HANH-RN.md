# Ứng viên APK React Native nâng cấp app Android cũ

> Chưa phải quy trình tự đăng. Không chạy ký/chuyển nút tải cho tới khi chủ dự án cho phép đúng bước. Không lưu khóa, mã hay dữ liệu người học trong repo/log/artifact.

## 1. Giữ dữ liệu và định danh

- Android chỉ cho cài đè cùng applicationId, chứng chỉ và versionCode không thấp hơn. APK Capacitor 1.0.70 công khai đã được kiểm: `vn.edu.uit.becutit`, build 1000070, SDK tối thiểu 23, target 35, duy nhất chứng chỉ SHA-256 `a4bb2dff036097982f9f7d83bae524c2ea457cd40c41aa45d16eb23dd4e9776d` (vân tay công khai, không phải khóa). Không gỡ app, không hạ versionCode.
- RN production dùng cùng applicationId, cùng chứng chỉ, versionCode mới cao hơn **bản APK/RN công khai lúc ký và lúc chuyển**. Namespace Kotlin vẫn `vn.edu.uit.becutit.rn`, debug cài riêng `vn.edu.uit.becutit.rn` như trước. RN min SDK 24 (Android 7), target 36; Android 6 còn cần bản cũ, không ép cập nhật.
- Cùng package giữ sandbox cũ nhưng RN không tự hiểu Capacitor Preferences, WebView localStorage/IndexedDB, hàng đợi, dữ liệu học/chat/đồng ý. Việc migration riêng phải kiểm trực tiếp nâng cấp từ dữ liệu cũ, không giả định người dùng đã cài một bản trung gian; không xóa dữ liệu cũ khi chưa xác nhận, không lộ phiên/mã. Test lỗi gián đoạn, chạy lại, chủ tài khoản, đăng xuất/chuyển tài khoản, giữ và gửi lại hàng đợi không trùng.
- Chỉ fixture cô lập: `-PrnMigrationFixture=true` trên release tạo ID `vn.edu.uit.becutit.migrationfixture`, cờ compile-time `MIGRATION_FIXTURE=true`, ký hai APK fixture bằng chứng chỉ thử riêng (không lấy khóa production). Không có đường vô tình đổi package bằng biến môi trường. Không dùng fixture trên điện thoại cá nhân; production luôn false. Release/fixture đều yêu cầu Gateway HTTPS; thử offline không gửi dữ liệu thật. Debug không nhập dữ liệu legacy.

## 2. Dựng và ký ứng viên (không đăng phát hành)

- Sau khi mã RN/migration đã vào main đúng CI, chạy workflow `RN Android · ứng viên đã ký (chưa phát hành)`: tự động khi nâng phiên bản ở `apps/mobile/rn-version.json` (mục 6, chủ dự án duyệt 2/1/2027) hoặc chạy tay như dưới đây. Chọn main, nhập SHA đúng 40 ký tự, phiên bản x.y.z dự kiến (không đặt trước số bản công khai), chọn xác nhận ứng viên. Workflow kiểm SHA đang là main, CI push/verify thành công, versionCode theo công thức x×1.000.000+y×1.000+z, phải cao hơn apk và rn trong manifest live.
- Job build không có khóa ký, dựng unsigned production arm64-v8a + x86_64 bằng SDK RN, nhúng Hermes, bundle MF exercise offline, kiểm kiểu/unit test. Tái dùng cấu hình Firebase **cùng package cũ** qua trình kiểm hiện hữu, OAuth client công khai của release cũ; không tự tạo app Google/FCM mới. Không log cấu hình. Không dùng bản debug hay fixture làm bản phát hành.
- Job sign chỉ trên Environment `phat-hanh` từ main, không cài package hay dùng token Pages. Kiểm SHA artifact unsigned, package/profile/version, min/target SDK, ABI/bundle/Hermes, không debuggable/cleartext/backup, Firebase, ZIP/alignment **trước** khi nạp khóa ký. Ký bằng cùng chứng chỉ app cũ, kiểm đúng một signer, v2, vân tay công khai, băm SHA-256 và số byte của đúng file đã kiểm. Chỉ upload artifact Actions `rn-signed-candidate-<version>` và `rn-candidate.json` (SHA commit, version, build, APK hash/bytes/cert, package/ABI); không đăng GitHub Release hay Cloudflare.
- Nếu main hoặc bản live mới hơn trong lúc làm ứng viên, dừng và dựng/ký/kiểm lại đúng phiên bản. Không đổi tên version trong manifest để hợp thức hóa APK cũ. Không dùng chung khóa production cho fixture.

## 3. Cổng bắt buộc trước khi ký production

- Workflow ứng viên chỉ cho phép main đúng SHA hiện tại, và API GitHub phải cho thấy **lần chạy mới nhất trên chính SHA main đó** của CI push (job verify), Android RN dispatch (android-smoke với Jest/Gateway, smoke app và thoại), iOS RN dispatch (ios-smoke với native/XCUITest đăng ký/đăng nhập), và fixture Android dispatch (legacy-android-upgrade). Không dùng chứng cứ PR/merge-tree cũ, kết quả success cũ khi lần mới còn chạy/thất bại, job/bước bị skip, khác repo/branch/SHA/attempt. Cả bốn kiểm hai lần: plan và ngay trước bước khóa ký. Lưu workflow/run/attempt/job ID công khai vào receipt ứng viên cùng source SHA, không lưu token.
- Workflow fixture `mobile-rn-migration.yml` PR chỉ chạy cho nhánh trong repo, checkout đúng SHA của nhánh. Để đủ cổng production sau gộp, chủ dự án chủ động dispatch fixture trên đúng SHA main; Android/iOS dispatch cùng SHA. Mọi APK fixture là package `vn.edu.uit.becutit.migrationfixture` và test `.test`, dùng duy nhất chứng chỉ sinh tạm trên runner, Gateway `https://fixture.invalid`, AVD riêng `cutit-migration-fixture`, airplane mode, không tải artifact ra ngoài. Không dùng chữ ký production hoặc dữ liệu người dùng. Workflow fixture dùng Gradle release để kiểm đường sản phẩm thật, nhưng testBuildType/runner/dependencies chỉ mở bởi cờ fixture. Runner kiểm version tăng, ID và cert, rồi thực sự cài đè và chạy các assertion dữ liệu/owner/restart.

## 4. Cổng nghiệm thu trước khi chuyển nút tải

- Android/iOS smoke theo đúng nhánh, test dữ liệu synthetic cùng ID + cert fixture bằng cài đè (`adb install -r`, không `-d` hay uninstall). Sau đó APK Capacitor công khai + APK RN production đã ký thực sự cài đè trên thiết bị thử Android 7+ riêng, kiểm lại dữ liệu synthetic trước/sau, gián đoạn/chạy lại, tài khoản & đồng bộ, học/XP/progress, chat/bạn bè, cài đặt/đồng ý, mọi thao tác native cần thiết. Kiểm Google OAuth/FCM đúng package/chứng chỉ với tài khoản thử được duyệt; không đọc dữ liệu thật. Không ghi đè điện thoại cá nhân.
- Số versionCode phải cao hơn bản live mới nhất ngay ở thời điểm chuyển. Kế hoạch sửa lỗi/rollback dùng bản ký cùng ID có versionCode cao hơn (fix-forward), giữ dữ liệu cũ; quay lại Capacitor chỉ nếu có migration ngược đã thử, không hạ bản hoặc xóa dữ liệu.
- Cloudflare Pages giới hạn mỗi asset 25 MiB ([tài liệu](https://developers.cloudflare.com/pages/platform/limits/)); nếu RN lớn hơn, dùng asset GitHub Release theo tag/version cố định dưới 2 GiB ([tài liệu](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)) **chỉ sau phê duyệt đăng**. Tải kiểm đúng SHA/size/cert thực tế. Cổng chờ support timer/landing và CI đã kiểm riêng: cài đúng package qua trang tải, cả kênh apk cũ và rn mới cùng build RN, `downloadUrl` HTTPS landing cố định; nếu chỉ mở trình duyệt thì `apkFile:null` chỉ hợp lệ với cặp RN version đồng nhất đã kiểm, không đổi allowlist. Giữ link APK legacy cuối cho Android 6/chưa nâng; không khuyên gỡ/cài lùi. minBuild giữ nguyên. Web vẫn được phát hành nhưng không được ghi đè metadata RN hoặc tự sinh APK Capacitor mới để cài đè sau chuyển đổi.
- Cho đến khi các cổng này có bằng chứng thật và chủ dự án quyết định, trang `/tai-apk`, manifest, timer và nút tải hiện tại không đổi.

## 5. Nút phát hành và tự kiểm trên GitHub Actions

Phần đuôi sau khi đã có ứng viên đã ký (`mobile-rn-release.yml`) và **người thật đã thử cài đè giữ dữ liệu** được gom thành hai workflow:

1. **Nút phát hành — `.github/workflows/phat-hanh-rn.yml` (`Phát hành RN Android`)**
   - Chỉ bấm tay (`workflow_dispatch`) trên nhánh `main`, với hai đầu vào: `candidate_run_id` (ID lượt chạy `mobile-rn-release.yml` thành công trên `main`, chỉ chữ số) và `da_thu_cai_de_may_that` (bắt buộc chọn `true`).
   - **Cổng người thật:** việc thử cài đè trên máy Android thật, giữ dữ liệu và kiểm các luồng chính vẫn do người thật thực hiện và xác nhận trước khi bấm nút. Không có tự động hóa nào thay bước này.
   - **Job `kiem`** (chỉ đọc: `actions: read`, `contents: read`): xác minh run thuộc `mobile-rn-release.yml` của repo này (`workflow_dispatch`, `main`, `success`), tải artifact `rn-signed-candidate-<version>`, đối chiếu `rn-candidate.json` với APK bằng `apksigner` và `aapt2` (SHA-256, số byte, `applicationId`, công thức `versionCode`, hai ABI `arm64-v8a` + `x86_64`, vân tay chứng chỉ cố định), kiểm `sourceCommit` là tổ tiên của `main`, kiểm số build cao hơn cả `apk` và `rn` trên `https://becutit.me/apk/app-versions.json` (cho phép chạy lại/tiếp tục nếu cùng phiên bản đã phát hành với đúng SHA-256).
   - **Job `phat-hanh`** (`environment: phat-hanh`, chỉ quyền `contents: write`): tạo GitHub Release bất biến `rn-v<version>` theo đúng quy trình `draft → tải đúng APK đã kiểm → phát hành` (nếu đã tồn tại, bất biến và khớp SHA-256 thì tiếp tục; khác thì dừng), sinh `apps/landing/rn-release.json` đúng schema (giữ nguyên `apps/landing/legacy-apk-release.json`), đẩy nhánh `phat-hanh/rn-v<version>` chỉ chứa thay đổi đó, rồi ghi link mở PR một cú nhấp (`quick_pull=1`) vào phần tóm tắt job.
   - Repo không cho `GITHUB_TOKEN` tự tạo hoặc duyệt PR; chủ dự án bấm link mở PR để chạy CI `verify`, xanh thì duyệt gộp (không tự gộp).

2. **Tự kiểm sau phát hành — `.github/workflows/kiem-phat-hanh-rn.yml` (`Kiểm phát hành RN`)**
   - Tự chạy sau khi workflow `Phát hành` hoàn tất thành công trên `main` (hoặc bấm tay `workflow_dispatch`), chỉ đọc (`contents: read`), không dùng secret.
   - Chạy `apps/host-shell/scripts/kiem-phat-hanh-rn.mjs` đối chiếu `apps/landing/rn-release.json` với `https://becutit.me/apk/app-versions.json`, `/apk/rn-release.json`, trang `/tai-apk`, endpoint Gateway `/v1/app/version` (cả kênh `rn` và `apk`, chờ có giới hạn ~7,5 phút theo timer đồng bộ 5 phút + TTL cache 1 phút của `dong-bo-phien-ban.mjs`) và tải stream APK kiểm đúng kích thước + SHA-256. Lệch bất kỳ mục nào đều báo đỏ.

Mã kiểm tra nằm trong `apps/host-shell/scripts/rn-release-gate.mjs` và `apps/host-shell/scripts/kiem-phat-hanh-rn.mjs`, kèm unit test và test tĩnh workflow (`*.test.mjs`) chạy tự động cùng `pnpm --filter @vietlearning/host-shell test`.

## 6. Tự dựng ứng viên đã ký khi nâng số phiên bản RN

Chỗ duy nhất để khai báo phiên bản RN muốn dựng ứng viên là **`apps/mobile/rn-version.json`** (dạng `{"version":"x.y.z"}`). Hiện tệp đặt `{"version":"1.1.0"}` đúng bằng `apps/landing/rn-release.json` để chưa kích hoạt lượt dựng nào.

Workflow **`.github/workflows/chuan-bi-phat-hanh-rn.yml` (`Chuẩn bị phát hành RN Android`)**:

- **Kích hoạt (xét theo trạng thái):** tự chạy sau khi `CI` hoàn tất `success` (`push`, `main`, đúng repo), hoặc bấm tay (`workflow_dispatch`, chỉ `main`). Không xét diff `HEAD^1` và không dùng artifact chờ thử lại (tránh mất lượt nâng phiên bản khi `ci.yml` hủy lượt cũ trên `main`). Mỗi lượt chỉ xét trạng thái hiện tại: nếu phiên bản khai báo cao hơn `apps/landing/rn-release.json`, chưa có release/tag và chưa có ứng viên còn hạn thì dựng.
- **Điều kiện bỏ qua (kết thúc xanh, ghi rõ lý do):** phiên bản khai báo không cao hơn `apps/landing/rn-release.json`; đã có GitHub Release (kể cả draft) hoặc tag `rn-v<version>`; đã có artifact `rn-signed-candidate-<version>` chưa hết hạn từ lượt `mobile-rn-release.yml` thành công trên `main`. Phiên bản sai dạng `x.y.z` thì báo đỏ ngay.
- **Quyền và luồng dựng:**
  - Job `xet` chỉ đọc (`contents: read`, `actions: read`).
  - Job `dung-ung-vien` là job duy nhất có `actions: write`, tự kiểm `ci.yml` (`push`, `verify`) và dispatch không trùng 3 cổng `workflow_dispatch` trên `main` (`mobile-rn-apk.yml`, `mobile-rn-ios.yml`, và `mobile-rn-migration.yml` kèm `source_commit=<SHA>`). Chờ đủ cổng xanh đúng SHA/job/bước bắt buộc rồi mới dispatch `mobile-rn-release.yml` (`source_commit=<SHA>`, `release_version`, `confirm_candidate=true`) và chờ hoàn tất.
  - Sau khi xong, chạy kiểm chỉ đọc `node apps/host-shell/scripts/rn-release-gate.mjs verify-run`, rồi ghi `candidate_run_id` và hướng dẫn việc người thật phải làm vào `GITHUB_STEP_SUMMARY`.
- **An toàn khi `main` di chuyển hoặc cổng đỏ:** nếu `main` đã đi khỏi SHA đang dựng trước khi xong, workflow kết thúc xanh kèm `::warning::` để lượt `CI` xanh kế tiếp trên SHA mới tự thử lại. Cổng kiểm đỏ thật trên đúng SHA `main` thì lượt đó đỏ, không thử lại trên cùng SHA, nhưng lượt `CI` xanh kế tiếp trên SHA mới sẽ thử lại cho tới khi có ứng viên. Workflow dùng `concurrency` riêng với `cancel-in-progress: false`.
- **Ranh giới cổng người thật:** workflow **không** gọi `phat-hanh-rn.yml`, **không** đặt `da_thu_cai_de_may_that`, **không** tạo Release/tag/PR. Sau khi có `candidate_run_id`, người thật tải artifact `rn-signed-candidate-<version>`, thử cài đè trên máy Android thật giữ nguyên dữ liệu, rồi mới bấm tay **Phát hành RN Android** với ID đó.

Mã xử lý và test giả lập (không mạng): `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.mjs` và `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs`.
