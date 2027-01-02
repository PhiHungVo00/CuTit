# Tự dựng ứng viên RN Android khi nâng số phiên bản

- **Ngày:** 2027-01-02
- **Người / phiên agent:** Gemini Helium (PHẦN B — chỉ đọc và sửa tệp, không chạy lệnh, không commit/push).

## Việc đã làm
- Khai báo tệp phiên bản RN `apps/mobile/rn-version.json` với `{"version":"1.1.0"}` đúng bản đang phát hành (`apps/landing/rn-release.json`) để hiện tại không kích hoạt lượt dựng nào.
- Thêm script `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.mjs`:
  - `xet`: kiểm chặt phiên bản `x.y.z`, xét diff `HEAD^1..HEAD` đối với `apps/mobile/rn-version.json` hoặc artifact chờ thử lại `rn-cho-lai-<version>` (chỉ ở `workflow_run`), bỏ qua khi không cao hơn live / đã có Release (kể cả draft) hoặc tag `rn-v<version>` / đã có artifact `rn-signed-candidate-<version>` chưa hết hạn từ `mobile-rn-release.yml` thành công, hoặc trả `cho_lai` khi `main` đã sang SHA khác.
  - `dung`: xác nhận `ci.yml` (`push`/`verify`) xanh đúng SHA `main`, dispatch không trùng 3 cổng (`mobile-rn-apk.yml`, `mobile-rn-ios.yml`, `mobile-rn-migration.yml` với `source_commit`), chờ đúng job/bước bắt buộc, rồi dispatch và chờ `mobile-rn-release.yml` (`source_commit`, `release_version`, `confirm_candidate=true`); `main` đi khỏi SHA thì trả `main_moved` để lưu `rn-cho-lai-<version>`, cổng đỏ thật thì ném lỗi.
  - `summary`: ghi `candidate_run_id` và danh sách việc người thật cần làm vào `GITHUB_STEP_SUMMARY`.
- Thêm unit test và kiểm tĩnh workflow `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs` (`node:test`, giả lập `gh`, không mạng).
- Thêm workflow `.github/workflows/chuan-bi-phat-hanh-rn.yml`:
  - `permissions: {}` ở cấp workflow; `xet` chỉ `contents: read`, `actions: read`; chỉ `dung-ung-vien` có `actions: write`.
  - Mọi action ghim SHA 40 ký tự dùng lại từ repo (`checkout`, `setup-node`, `upload-artifact`).
  - Không nội suy `${{ }}` trong `run:`, `concurrency` riêng `cancel-in-progress: false`, chạy kiểm chỉ đọc `rn-release-gate.mjs verify-run` sau khi dựng xong.
  - Không gọi `phat-hanh-rn.yml`, không đặt `da_thu_cai_de_may_that`, không tạo Release/tag/PR.
- Cập nhật mục 6 trong `docs/van-hanh/PHAT-HANH-RN.md` ghi rõ chỗ khai báo phiên bản `apps/mobile/rn-version.json` và luồng vận hành.

## Tệp đã tạo / sửa
- `apps/mobile/rn-version.json` (mới)
- `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.mjs` (mới)
- `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs` (mới)
- `.github/workflows/chuan-bi-phat-hanh-rn.yml` (mới)
- `docs/van-hanh/PHAT-HANH-RN.md` (sửa)
- `docs/nhat-ky/viec/2027-01-02-tu-dung-ung-vien-rn.md` (mới)

Không sửa `AGENTS.md`, `mobile-rn-release.yml`, `phat-hanh-rn.yml`, hay các workflow `mobile-rn-*.yml`.

## Đã kiểm thế nào / chưa kiểm gì
- **Chưa chạy lệnh/test:** phiên này bị giới hạn không được chạy lệnh; đã rà tĩnh toàn bộ đường dẫn, input của 4 workflow (`mobile-rn-apk.yml`, `mobile-rn-ios.yml`, `mobile-rn-migration.yml`, `mobile-rn-release.yml`), tên job/bước khớp `apps/mobile/scripts/verify-rn-apk-release.mjs`, quyền tối thiểu, SHA 40 ký tự và quy tắc không nội suy `${{ }}` trong `run:`.
- **Cần người giao chạy:** `node --test apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs` (và kiểm YAML workflow trên GitHub Actions).

## Chỗ còn rủi ro / cần lưu ý
- `mobile-rn-apk.yml` và `mobile-rn-ios.yml` không nhận `source_commit`, chỉ chạy trên `ref: main`. Nếu có commit khác đẩy lên `main` đúng khoảnh khắc giữa lúc kiểm SHA và lúc GitHub tạo run, lượt đó sẽ mang `head_sha` mới; script xử lý bằng cách kiểm `origin/main !== sourceSha` rồi lưu `rn-cho-lai-<version>` để lượt `CI` xanh kế tiếp thử lại.
- `GITHUB_TOKEN` có giới hạn không kích hoạt dây chuyền `workflow_run` mới, nhưng vẫn cho phép `workflow_dispatch` khi job có `actions: write` và repo cho phép (cần xác nhận cài đặt *Workflow permissions* và thực tế chạy trên GitHub).
- Thời lượng chờ mặc định (`gate-timeout-min=120`, `candidate-timeout-min=100`, `timeout-minutes=240`) dài hơn mức dự kiến (~85–90 phút cho mỗi pha) nhưng vẫn dưới trần 360 phút của GitHub runner; cần theo dõi ở lượt nâng phiên bản đầu tiên.
- Artifact `rn-cho-lai-<version>` lưu 7 ngày; nếu 7 ngày sau khi `main` di chuyển vẫn chưa có lượt `CI` xanh nào thì cần bấm tay `workflow_dispatch` của `chuan-bi-phat-hanh-rn.yml`.

## Kiểm sau khi agy viết (phiên Claude, issue #685)
- Người viết: agy (Gemini Helium high, chế độ chỉ sửa tệp). Codex không sandbox bị chế độ tự động chặn; Sonnet trên agy hết lượt.
- Trên Windows: test phát kho bài và triển khai Azure 19 đạt, 11 bỏ qua (chỉ Linux); `apps/host-shell/scripts/*.test.mjs` 94/95 (một test cũ về `phat-hanh-rn.yml` hỏng do CRLF trên máy này, tệp không đổi).
- Chưa chạy thật: chưa có lượt tự phát kho bài hay tự dựng ứng viên nào; chờ lượt đầu sau khi gộp.

## Sửa sau rà soát (xét theo trạng thái, 2027-01-02)
- Lý do: `ci.yml` hủy lượt cũ trên `main` nên xét theo diff `HEAD^1` + artifact `rn-cho-lai-<version>` có thể làm mất lượt nâng phiên bản.
- Đổi `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.mjs` và `.github/workflows/chuan-bi-phat-hanh-rn.yml` sang xét **theo trạng thái**: mỗi lượt `CI` push xanh trên `main` (hoặc bấm tay), nếu `apps/mobile/rn-version.json` cao hơn `apps/landing/rn-release.json`, chưa có Release/tag `rn-v<version>` và chưa có artifact `rn-signed-candidate-<version>` còn hạn thì dựng.
- Bỏ hẳn diff tệp, `changed-files`, `fetch-depth: 2` và toàn bộ dấu `rn-cho-lai` (artifact, `upload-artifact`, `marker-dir`, `RETRY_ARTIFACT_PREFIX`, `didVersionFileChange`, `hasActiveRetryMarker`, `writeRetryMarker` và các test liên quan).
- Khi `main` đã đi khỏi SHA đang dựng, workflow vẫn kết thúc xanh kèm `::warning::` để lượt `CI` xanh kế tiếp trên SHA mới tự thử lại.
- Khi cổng đỏ trên đúng SHA `main`, lượt đó đỏ, không thử lại trên cùng SHA, nhưng `CI` xanh kế tiếp trên SHA mới sẽ thử lại cho tới khi có ứng viên.
- Giữ nguyên các ràng buộc cũ: không gọi `phat-hanh-rn.yml`, không đặt `da_thu_cai_de_may_that`, không tạo Release/tag/PR.
- Cập nhật mục 6 trong `docs/van-hanh/PHAT-HANH-RN.md` và `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs`.
- **Chưa kiểm chứng thực thi:** phiên sửa không được phép chạy lệnh; cần người giao chạy lại test `apps/host-shell/scripts/chuan-bi-phat-hanh-rn.test.mjs` và `apps/gateway/test/phat-kho-bai.test.mjs`.
