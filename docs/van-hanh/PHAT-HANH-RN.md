# Ứng viên APK React Native nâng cấp app Android cũ

> Đã hỗ trợ tự đăng APK React Native từ `chuan-bi-phat-hanh-rn.yml` sang `phat-hanh-rn.yml` khi bật biến repo `PHAT_HANH_BAT=true` (chủ dự án chốt "từ nay tự đăng luôn", 02/01/2027). Đường tự động ghi rõ **Chưa thử trên máy thật**; đường bấm tay vẫn giữ bắt buộc xác nhận cài đè trên máy thật. Không lưu khóa, mã hay dữ liệu người học trong repo/log/artifact.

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

Phần đuôi sau khi đã có ứng viên đã ký (`mobile-rn-release.yml`) được gom thành hai workflow:

1. **Phát hành RN Android — `.github/workflows/phat-hanh-rn.yml`**
   - Hỗ trợ **hai đường**, phân biệt bằng đầu vào `tu_dong` (không dựa vào `github.event_name`, vì trong `workflow_call` giá trị đó là sự kiện của workflow gọi):
     - **Đường bấm tay (`workflow_dispatch` trên `main`):** giữ nguyên hai đầu vào `candidate_run_id` (chỉ chữ số) và `da_thu_cai_de_may_that` (bắt buộc chọn `true` cả ở `if` job `kiem` lẫn phép kiểm shell). Không có trường `tu_dong`. Câu chữ Release, tóm tắt job và nội dung PR giữ nguyên như cũ.
     - **Đường tự động (`workflow_call` từ `chuan-bi-phat-hanh-rn.yml`):** nhận `candidate_run_id` (string, bắt buộc) và `tu_dong: true` (boolean, mặc định `false`); không nhận/không đặt `da_thu_cai_de_may_that`. Ghi rõ **Chưa thử trên máy thật** trong ghi chú GitHub Release, `GITHUB_STEP_SUMMARY` và nội dung PR biên nhận. Không thêm trường mới vào `apps/landing/rn-release.json`.
   - **Job `kiem`** (chỉ đọc: `actions: read`, `contents: read`): xác minh run thuộc `mobile-rn-release.yml` của repo này (`workflow_dispatch`, `main`, `success`), tải artifact `rn-signed-candidate-<version>`, đối chiếu `rn-candidate.json` với APK bằng `apksigner` và `aapt2` (SHA-256, số byte, `applicationId`, công thức `versionCode`, hai ABI `arm64-v8a` + `x86_64`, vân tay chứng chỉ cố định), kiểm `sourceCommit` là tổ tiên của `main`, kiểm số build cao hơn cả `apk` và `rn` trên `https://becutit.me/apk/app-versions.json` (cho phép chạy lại/tiếp tục nếu cùng phiên bản đã phát hành với đúng SHA-256).
   - **Job `phat-hanh`** (`environment: phat-hanh`, chỉ quyền `contents: write`): tạo GitHub Release bất biến `rn-v<version>` theo đúng quy trình `draft → tải đúng APK đã kiểm → phát hành` (nếu đã tồn tại, bất biến và khớp SHA-256 thì bỏ qua tạo Release để tiếp tục; khác thì dừng), sinh `apps/landing/rn-release.json` đúng schema (giữ nguyên `apps/landing/legacy-apk-release.json`), đẩy nhánh `phat-hanh/rn-v<version>` chỉ chứa thay đổi đó (nếu nhánh đã có đúng biên nhận thì không đẩy đè), rồi ghi link mở PR một cú nhấp (`quick_pull=1`) vào phần tóm tắt job.
   - **Mở PR biên nhận (tùy chọn cho đường tự động):** repo không cho `GITHUB_TOKEN` tạo PR và sự kiện do `GITHUB_TOKEN` tạo không kích hoạt CI. Khi chưa cấu hình GitHub App, workflow giữ link mở PR thủ công, in `::warning::` và cảnh báo rõ trong tóm tắt: *"Bản mới đã ở GitHub Release nhưng trang tải và thông báo cập nhật CHƯA đổi cho tới khi PR biên nhận được gộp"*. Khi đã cấu hình App (xem mục 7 bên dưới), bước tùy chọn tạo token ngắn hạn qua `actions/create-github-app-token` (ghim SHA v3.5.0), mở PR nếu chưa có từ `phat-hanh/rn-v<version>` vào `main` và bật `gh pr merge --auto --merge` (CI `verify` vẫn bắt buộc trước khi gộp).
   - `concurrency` riêng `group: phat-hanh-rn`, `cancel-in-progress: false` (khác nhóm `chuan-bi-phat-hanh-rn` để tránh deadlock khi gọi lồng).

2. **Tự kiểm sau phát hành — `.github/workflows/kiem-phat-hanh-rn.yml` (`Kiểm phát hành RN`)**
   - Tự chạy sau khi workflow `Phát hành` hoàn tất thành công trên `main` (hoặc bấm tay `workflow_dispatch`), chỉ đọc (`contents: read`), không dùng secret.
   - Chạy `apps/host-shell/scripts/kiem-phat-hanh-rn.mjs` đối chiếu `apps/landing/rn-release.json` với `https://becutit.me/apk/app-versions.json`, `/apk/rn-release.json`, trang `/tai-apk`, endpoint Gateway `/v1/app/version` (cả kênh `rn` và `apk`, chờ có giới hạn ~7,5 phút theo timer đồng bộ 5 phút + TTL cache 1 phút của `dong-bo-phien-ban.mjs`) và tải stream APK kiểm đúng kích thước + SHA-256. Lệch bất kỳ mục nào đều báo đỏ.

Mã kiểm tra nằm trong `apps/host-shell/scripts/rn-release-gate.mjs` và `apps/host-shell/scripts/kiem-phat-hanh-rn.mjs`, kèm unit test và test tĩnh workflow (`*.test.mjs`) chạy tự động cùng `pnpm --filter @vietlearning/host-shell test`.

## 6. Tự dựng ứng viên đã ký và tự phát hành khi nâng số phiên bản RN

Chỗ duy nhất để khai báo phiên bản RN muốn dựng ứng viên là **`apps/mobile/rn-version.json`** (dạng `{"version":"x.y.z"}`). Hiện tệp đặt `{"version":"1.1.0"}` đúng bằng `apps/landing/rn-release.json` để chưa kích hoạt lượt dựng nào.

Workflow **`.github/workflows/chuan-bi-phat-hanh-rn.yml` (`Chuẩn bị phát hành RN Android`)**:

- **Kích hoạt (xét theo trạng thái):** tự chạy sau khi `CI` hoàn tất `success` (`push`, `main`, đúng repo), hoặc bấm tay (`workflow_dispatch`, chỉ `main`). Không xét diff `HEAD^1` và không dùng artifact chờ thử lại (tránh mất lượt nâng phiên bản khi `ci.yml` hủy lượt cũ trên `main`).
- **Xử lý trạng thái và khôi phục lượt đăng dở:**
  - Phiên bản sai dạng `x.y.z` thì báo đỏ ngay.
  - Phiên bản khai báo không cao hơn `apps/landing/rn-release.json`: bỏ qua (không dựng, không đăng).
  - Release `rn-v<version>` đang ở trạng thái **draft**: báo đỏ, không tự xóa. (Lưu ý: job `xet` chỉ có `contents: read` nên GitHub có thể không liệt kê draft; chốt kiểm draft thật nằm ở `phat-hanh-rn.yml`.)
  - Chỉ có git tag `rn-v<version>` mà chưa có Release: chọn ứng viên còn hạn có `headSha === targetSha` trong **mọi** ứng viên còn hạn (không chỉ cái mới nhất); nếu không có hoặc không khớp thì báo đỏ (không tự xóa); khớp thì bỏ qua dựng và xuất `candidate_run_id` để hoàn tất phát hành.
  - Đã có Release `rn-v<version>` (không draft) nhưng `apps/landing/rn-release.json` trên `main` chưa cập nhật:
    - Nếu ghi chú Release **không** chứa `Chưa thử trên máy thật` (do đường bấm tay tạo): bỏ qua, không đụng vào biên nhận đường tay.
    - Nếu là Release tự động và nhánh `phat-hanh/rn-v<version>` đã tồn tại trong khi chưa cấu hình GitHub App: bỏ qua để tránh chạy lại mỗi lần CI xanh.
    - Nếu cần tiếp tục: chỉ chọn ứng viên còn hạn có `headSha === target_commitish` (SHA 40 hex); không khớp hoặc hết hạn thì bỏ qua không đăng.
  - Chưa có Release/tag nhưng đã có artifact `rn-signed-candidate-<version>` chưa hết hạn từ lượt `mobile-rn-release.yml` thành công trên `main`: nếu `headSha` khác `source_sha`, chỉ dùng lại khi `compare` (`identical` hoặc `ahead`, `files` < 300) không chạm `apps/mobile/`, `packages/`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package.json` gốc; ứng viên cũ hơn mã trên `main` hoặc có đổi mã app thì báo đỏ — **cần nâng `apps/mobile/rn-version.json`**, không tự đăng APK cũ.
  - Chưa có Release/tag/ứng viên: dựng ứng viên mới nếu `main` vẫn ở đúng `source_sha` (khác SHA thì `cho_lai` xanh kèm cảnh báo).
- **Quyền và luồng chạy:**
  - Job `xet` chỉ đọc (`contents: read`, `actions: read`), nhận `APP_CONFIGURED` (`vars.RN_BIEN_NHAN_CLIENT_ID != ''`), xuất `ket_qua`, `version`, `build`, `source_sha`, `candidate_run_id`. Khi bỏ qua dựng nhưng có `candidate_run_id`, tóm tắt job ghi **Dùng lại ứng viên, chuyển sang phát hành** thay vì "Bỏ qua".
  - Job `dung-ung-vien` là job duy nhất có `actions: write`, tự kiểm `ci.yml` (`push`, `verify`) và dispatch không trùng 3 cổng `workflow_dispatch` trên `main` (`mobile-rn-apk.yml`, `mobile-rn-ios.yml`, và `mobile-rn-migration.yml` kèm `source_commit=<SHA>`). Chờ đủ cổng xanh đúng SHA/job/bước bắt buộc rồi mới dispatch `mobile-rn-release.yml` (`source_commit=<SHA>`, `release_version`, `confirm_candidate=true`), chờ hoàn tất và kiểm chỉ đọc bằng `rn-release-gate.mjs verify-run` (xuất `verified=true`).
  - Job `tu-dang` dùng `!cancelled()`, chỉ chạy khi **`vars.PHAT_HANH_BAT == 'true'`** và đủ một trong hai nhánh: (a) `dung-ung-vien` thành công với `ket_qua == 'done'`, `verified == 'true'` và `candidate_run_id` khác rỗng; (b) `xet` trả `skip` kèm `candidate_run_id` khác rỗng (`dung-ung-vien` bị `skipped`). Gọi `uses: ./.github/workflows/phat-hanh-rn.yml` với `tu_dong: true`, quyền `actions: read`, `contents: write`, `secrets: inherit` (để job trong `environment: phat-hanh` đọc secret tùy chọn `RN_BIEN_NHAN_APP_KEY`). Không truyền hay đặt `da_thu_cai_de_may_that`.
- **An toàn khi `main` di chuyển hoặc cổng đỏ:** nếu `main` đã đi khỏi SHA đang dựng trước khi xong, workflow kết thúc xanh kèm `::warning::` và job `tu-dang` không chạy; lượt `CI` xanh kế tiếp trên SHA mới sẽ tự thử lại. Cổng kiểm đỏ thật trên đúng SHA `main` thì lượt đó đỏ, không thử lại trên cùng SHA. Workflow dùng `concurrency` riêng `group: chuan-bi-phat-hanh-rn`, `cancel-in-progress: false`.
- **Chặn một bản / công tắc tắt:** muốn chặn một bản đã tự mở PR biên nhận thì **đóng PR biên nhận** đó (bước mở PR thấy PR `CLOSED` và không có PR `OPEN` sẽ cảnh báo và không tự mở lại). Đặt biến repo `PHAT_HANH_BAT` khác `true` (hoặc xóa biến) để tạm dừng tự đăng mà không cần sửa code; biến này cũng điều khiển `phat-hanh.yml`, nên tắt nó **dừng luôn việc đăng web, quản trị và trang tải**: bấm tay **Phát hành RN Android** vẫn tạo Release, nhưng trang tải không cập nhật cho tới khi bật lại. Chỉ muốn dừng bản RN thì đừng nâng `apps/mobile/rn-version.json`.

Mã xử lý và test giả lập (không mạng): `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.mjs` và `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs`.

## 7. Cấu hình tùy chọn GitHub App để tự mở PR biên nhận

Do `GITHUB_TOKEN` không được tạo PR và sự kiện của nó không kích hoạt CI, đường tự động có bước tùy chọn dùng GitHub App để mở PR từ nhánh `phat-hanh/rn-v<version>` vào `main` và bật tự gộp khi CI `verify` xanh (không nới `ci.yml`, `phat-hanh.yml` hay khóa `main`, không dùng PAT):

1. **Tạo GitHub App riêng** (Settings → Developer settings → GitHub Apps → New GitHub App):
   - Tắt Webhook (không cần server nhận webhook).
   - Quyền Repository tối thiểu: **Contents: Read and write** và **Pull requests: Read and write** (không cấp Administration, Workflows, Actions hay Secrets).
   - Tạo một Private key (`.pem`), lưu tạm an toàn rồi xóa bản trên máy sau khi nạp secret.
   - **Only install on this account → Only select repositories → chọn duy nhất `PhiHungVo00/CuTit`.**
2. **Đặt biến và secret đúng chỗ:**
   - **Biến repo (Actions variables):** `RN_BIEN_NHAN_CLIENT_ID` = **Client ID** của GitHub App (dạng `Iv...`; `actions/create-github-app-token` v3.1+ đã đánh dấu `app-id` là deprecated và khuyến nghị `client-id`).
   - **Secret trong environment `phat-hanh`:** `RN_BIEN_NHAN_APP_KEY` = toàn bộ nội dung private key `.pem`.
3. **Cách workflow dùng token:**
   - Chỉ tạo token khi `inputs.tu_dong == true`, có nhánh biên nhận cần mở PR (`needs_pr == 'true'`) và `vars.RN_BIEN_NHAN_CLIENT_ID != ''`.
   - Hành động `actions/create-github-app-token@acaece7d8da19e4b5d04e168913c70a76932682e # v3.5.0` không truyền `owner`/`repositories` nên mặc định chỉ cấp token cho repo hiện tại, và hạ quyền rõ bằng `permission-contents: write`, `permission-pull-requests: write`.
   - Token chỉ dùng trong bước gọi `gh pr create` (nếu chưa có PR mở) và `gh pr merge --auto --merge`. PR do App mở sẽ kích hoạt CI `verify`; `main` chỉ gộp khi `verify` xanh.
4. **Rủi ro và cách giảm thiểu:**
   - Nếu lộ private key của App, kẻ tấn công có quyền ghi nội dung nhánh và mở/gộp PR trên repo `CuTit` (vẫn chịu ràng buộc branch protection của `main` nếu không được phép bypass). Vì vậy **không** cấp quyền bypass khóa `main`, **không** cấp quyền `workflows`, chỉ cài trên đúng một repo, giữ secret trong environment `phat-hanh`, và xoay/thu hồi key ngay nếu nghi lộ.
   - `chuan-bi-phat-hanh-rn.yml` dùng `secrets: inherit` ở job gọi `tu-dang` để job `phat-hanh` bên trong `environment: phat-hanh` truy cập được `RN_BIEN_NHAN_APP_KEY`; nếu muốn giảm phạm vi hơn nữa, chỉ nên giữ các secret không nhạy cảm hoặc secret dành riêng cho `phat-hanh` trong environment đó.
   - Nếu chưa cài App (hoặc xóa biến `RN_BIEN_NHAN_CLIENT_ID`), bước tạo token và mở PR bị bỏ qua an toàn; Release vẫn tạo nhưng trang tải và thông báo cập nhật chưa đổi cho tới khi người thật bấm link mở PR và duyệt gộp.
