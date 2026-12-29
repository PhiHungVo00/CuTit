# Chuyển khâu đóng gói Gateway sang máy ảo (25/12/2026)

## Mục tiêu
Chuyển riêng khâu **đóng gói bản phát hành Gateway** (`gateway-<tag>.tar.gz` và `.sha256`) từ WSL Ubuntu trên máy cá nhân lên máy ảo miễn phí trên đám mây, không cần nhập thẻ thanh toán. Nhánh PR 119 (`origin/claude/project-thread-m69ilg`) vẫn **không bao giờ được gộp vào `main`**; chỉ ghép tạm lúc đóng gói rồi xuất artifact.

## So sánh các giải pháp miễn phí (không nhập thẻ)

Đã tra tài liệu hiện hành ngày 25/12/2026:

| Giải pháp | Gói miễn phí cho repo công khai | Cần thẻ thanh toán? | Hỗ trợ artifact | Lý do chọn / loại |
|---|---|---|---|---|
| **GitHub Actions** (`ubuntu-latest`) | Runner chuẩn miễn phí, không giới hạn phút cho repo công khai (runner lớn mới tính tiền). Lưu trữ artifact/package gộp chung 500 MB ở gói Free; vượt mức tính 0,25 USD/GB-tháng. Giữ artifact 1–90 ngày (mặc định 90 ngày). | Không | Có (`actions/upload-artifact@v4`) | **Chọn.** Cùng nơi chứa repo và PR, khớp sẵn với `ci.yml` và `phat-hanh.yml`, không cần tài khoản/nền tảng thứ hai. Đặt `retention-days: 14` để không chiếm dung lượng lưu trữ. |
| **CircleCI** (Free / Open Source) | Repo công khai (mã nguồn mở) được tới 400.000 credit/tháng cho Linux/Arm/Docker và 30.000 credit/tháng cho macOS/Windows (gói Free thường là 30.000 credit/tháng). | Không | Có (`store_artifacts`) | Đủ dùng nhưng phải liên kết thêm dịch vụ CI ngoài GitHub, thêm tệp cấu hình riêng (`.circleci/config.yml`), tách lịch sử chạy và artifact khỏi GitHub. |
| **GitLab CI/CD** (Free) | 400 phút/tháng trên shared runner của GitLab (vượt mức phải dùng self-hosted runner). | Có thể bị yêu cầu xác minh danh tính bằng thẻ (tạm giữ 1 USD) tùy mức rủi ro tài khoản. | Có (`artifacts:`) | Bị giới hạn phút, có rủi ro đòi thẻ xác minh, lại phải đồng bộ repo sang GitLab. |
| **Cirrus CI** | Trước đây miễn phí cho repo công khai. | — | — | **Đã ngừng hoạt động ngày 01/06/2026** (nhóm Cirrus Labs gia nhập OpenAI), không dùng được nữa. |

**Nguồn đã tra:**
- GitHub Actions billing: https://docs.github.com/en/billing/managing-billing-for-github-actions/about-billing-for-github-actions
- GitHub Actions artifact retention: tìm hiểu qua tài liệu `docs.github.com/en/actions/using-workflows/storing-workflow-data-as-artifacts` (tối đa 90 ngày cho repo công khai).
- CircleCI pricing / Free & Open Source: https://circleci.com/pricing/
- GitLab Identity Verification: https://docs.gitlab.com/ee/security/identity_verification.html
- GitLab Compute Minutes: https://docs.gitlab.com/ee/ci/pipelines/compute_minutes.html
- Cirrus CI shutdown: https://cirruslabs.org/

## Lựa chọn và tệp đã tạo

- Chọn **GitHub Actions** (`ubuntu-latest`, Node 24 kèm Corepack, quyền `permissions: contents: read`, `persist-credentials: false`, không dùng secret nào).
- Tệp workflow: [`.github/workflows/dong-goi-gateway.yml`](../../../.github/workflows/dong-goi-gateway.yml).
- Cách chạy:
  - `workflow_dispatch`: nhận đầu vào `tag` (kiểm chặt `^[A-Za-z0-9._-]+$`, chặn `.` và `..`, truyền qua `env:` chứ không chèn thẳng vào `run:`).
  - `pull_request`: chỉ chạy khi đổi `.github/workflows/dong-goi-gateway.yml`, tự dùng tag giả `thu-pr-<số PR>-<run_id>`.
  - Ghép `HEAD` (nhánh đang checkout, bình thường là `main`) với `origin/claude/project-thread-m69ilg` bằng `git merge-tree --write-tree` và xuất qua `git archive` ra `$RUNNER_TEMP/src-dong-goi` — không tạo nhánh mới, không commit, không đẩy gì lên repo.
  - Gọi `corepack pnpm install --frozen-lockfile` rồi `node apps/gateway/scripts/pack-release.mjs "$TAG"` (không dùng `pnpm/action-setup` hay `cache: pnpm` vì `pack-release.mjs` gọi thẳng `corepack pnpm`).
  - Kiểm `sha256sum -c`, xác nhận gói có `apps/gateway/dist/index.js` và `apps/gateway/drizzle/`, không chứa `.env`/`.env.*` (trừ `.env.example`) hay `.data/`.
  - Tải hai tệp `gateway-<tag>.tar.gz` và `gateway-<tag>.tar.gz.sha256` lên artifact `gateway-<tag>` (`retention-days: 14`, `compression-level: 0`). **Không triển khai và không tạo GitHub Release.**
- Repo công khai nên log, artifact và phần tóm tắt đều là công khai: workflow không chạm khóa, token, tài khoản thật hay dữ liệu người dùng.

## Lệnh cài artifact lên máy chủ bằng `update.sh`

`update.sh` tải từ `"$BECUTIT_RELEASE_BASE_URL/$TAG/gateway-$TAG.tar.gz"` và `"$BECUTIT_RELEASE_BASE_URL/$TAG/gateway-$TAG.tar.gz.sha256"`, nên cần đặt hai tệp trong thư mục con `<TAG>/` và dùng **3 dấu gạch chéo** `file:///...` cho đường dẫn tuyệt đối.

### Bước 1: Tải artifact về máy (hoặc máy khác có `gh` / trình duyệt)

Nếu dùng `gh` (tự giải nén lớp zip ngoài của GitHub Actions):

```bash
TAG="trien-khai-20261225"   # thay bằng đúng tag đã nhập khi chạy workflow
RUN_ID="<run_id>"           # lấy trên URL lượt chạy trong tab Actions
gh run download "$RUN_ID" -n "gateway-$TAG" -D "./$TAG"
ls -lh "./$TAG"
```

Nếu tải bằng trình duyệt: mở lượt chạy trong tab **Actions**, tải artifact `gateway-<tag>` (nhận về tệp `gateway-<tag>.zip`), rồi giải nén ra thư mục `./$TAG`:

```bash
TAG="trien-khai-20261225"
mkdir -p "./$TAG"
unzip -o "gateway-${TAG}.zip" -d "./$TAG"
```

### Bước 2: Chép lên máy chủ và cài bằng `update.sh`

Chép thư mục `./$TAG` lên máy chủ (thay `<user>@<may-chu>` bằng thông tin SSH thật của bạn):

```bash
scp -r "./$TAG" "<user>@<may-chu>:/tmp/becutit-goi-$TAG"
```

Trên máy chủ, kiểm mã băm rồi chạy `update.sh` với `BECUTIT_RELEASE_BASE_URL=file://...`:

```bash
TAG="trien-khai-20261225"   # thay bằng đúng tag
DIR="$(mktemp -d /tmp/becutit-release.XXXXXX)"
mv "/tmp/becutit-goi-$TAG" "$DIR/$TAG"
(cd "$DIR/$TAG" && sha256sum -c "gateway-${TAG}.tar.gz.sha256")
sudo BECUTIT_RELEASE_BASE_URL="file://$DIR" /opt/becutit/update.sh "$TAG"
rm -rf "$DIR"
```

Ghi chú: vì `$DIR` bắt đầu bằng `/tmp/...`, nên `"file://$DIR"` sẽ tự mở thành `file:///tmp/becutit-release.XXXXXX` (3 dấu gạch chéo). Nếu `update.sh` báo lỗi, giữ nguyên thông báo lỗi và bản đang chạy sẽ tự quay lui; nếu thành công (`OK: đang chạy <TAG>`), lệnh `rm -rf "$DIR"` sẽ dọn thư mục tạm.

## Phần chưa kiểm chứng

- Chưa chạy workflow này trên GitHub Actions thật (chưa commit/push theo yêu cầu).
- Chưa kiểm thực tế trên runner `ubuntu-latest`:
  - `git fetch --no-tags origin refs/heads/claude/project-thread-m69ilg:...` sau `actions/checkout@v4` với `persist-credentials: false`.
  - Việc ghép `main` với `origin/claude/project-thread-m69ilg` hiện tại có phát sinh xung đột hay không.
  - Phiên bản Corepack đi kèm Node 24 có tải và xác minh được `pnpm@12.9.1` mà không gặp lỗi chữ ký (`Cannot find matching keyid`) hay không.
  - `pack-release.mjs` chạy trong thư mục không có `.git` (xuất từ `git archive`) trên runner Linux có hoàn tất và qua kiểm tra tài nguyên Fluent hay không.
  - Dung lượng gói thực tế để chắc chắn nằm gọn trong hạn mức 500 MB lưu trữ artifact miễn phí.
- Chưa kiểm thực tế lệnh cài `BECUTIT_RELEASE_BASE_URL="file://$DIR" /opt/becutit/update.sh "$TAG"` trên máy chủ Azure (chỉ đối chiếu cú pháp trong `.thamkhao/update.sh`).
- Chưa chạy bất kỳ lệnh cài gói, build, test, linter hay commit/push nào trên máy cá nhân.
