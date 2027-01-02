#!/usr/bin/env bash
# Xét xem lượt chạy "Cập nhật máy chủ thử" có cần đóng gói và triển khai hay không.
# - workflow_dispatch: luôn chạy (chay=true).
# - workflow_run: chỉ chạy khi head_sha == GITHUB_SHA == đỉnh nhánh main trên origin,
#   và có thay đổi trong các đường dẫn liên quan máy chủ so với deployment thành công
#   gần nhất của môi trường may-chu-thu (hoặc HEAD^1 nếu chưa có).
# Lỗi gọi GitHub API hoặc git ls-remote phải làm job đỏ, không được bỏ qua âm thầm.
set -euo pipefail
set +x
LC_ALL=C
export LC_ALL

DEPLOY_ENV="${DEPLOY_ENV:-may-chu-thu}"
EVENT_NAME="${EVENT_NAME:-}"
HEAD_SHA="${HEAD_SHA:-}"
GITHUB_SHA="${GITHUB_SHA:-}"
GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-}"
GITHUB_OUTPUT="${GITHUB_OUTPUT:-}"
GITHUB_STEP_SUMMARY="${GITHUB_STEP_SUMMARY:-}"
ORIGIN_REMOTE="${ORIGIN_REMOTE:-origin}"

DIFF_PATHS=(
  apps/gateway
  packages/audio-dsp
  packages/content
  packages/contracts
  packages/prompts
  packages/shared
  pnpm-lock.yaml
  pnpm-workspace.yaml
  package.json
  turbo.json
  tsconfig.base.json
  deploy/azure
)

# Loại trừ các tệp không bao giờ đóng gói/đưa lên máy chủ để tránh triển khai lại vô ích:
# thư mục test, tệp kiểm thử *.test.*, mọi tệp tài liệu *.md và chính script này (chỉ chạy trong CI).
DIFF_EXCLUDES=(
  ':(exclude)apps/gateway/test'
  ':(exclude,glob)packages/*/test/**'
  ':(exclude,glob)**/*.test.*'
  ':(exclude,glob)**/*.md'
  ':(exclude)deploy/azure/xet-trien-khai.sh'
)

write_output() {
  local value="$1"
  local summary="$2"
  if [ -n "$GITHUB_OUTPUT" ]; then
    printf 'chay=%s\n' "$value" >> "$GITHUB_OUTPUT"
  fi
  if [ -n "$GITHUB_STEP_SUMMARY" ]; then
    printf '%s\n' "$summary" >> "$GITHUB_STEP_SUMMARY"
  fi
  printf '%s\n' "$summary"
}

is_sha40() {
  [[ "$1" =~ ^[0-9a-f]{40}$ ]]
}

if [ -z "$GITHUB_OUTPUT" ]; then
  echo "::error::Thiếu biến GITHUB_OUTPUT." >&2
  exit 1
fi

case "$EVENT_NAME" in
  workflow_dispatch)
    write_output "true" "Chạy tay (workflow_dispatch): cập nhật máy chủ thử."
    exit 0
    ;;
  workflow_run)
    ;;
  *)
    echo "::error::EVENT_NAME không được hỗ trợ: ${EVENT_NAME:-<trống>}." >&2
    exit 2
    ;;
esac

if ! is_sha40 "$HEAD_SHA"; then
  echo "::error::HEAD_SHA không hợp lệ." >&2
  exit 1
fi
if ! is_sha40 "$GITHUB_SHA"; then
  echo "::error::GITHUB_SHA không hợp lệ." >&2
  exit 1
fi

if [ "$HEAD_SHA" != "$GITHUB_SHA" ]; then
  write_output "false" "Bỏ qua: lượt CI (${HEAD_SHA:0:8}) khác GITHUB_SHA (${GITHUB_SHA:0:8})."
  exit 0
fi

if ! LS_REMOTE_OUT="$(git ls-remote "$ORIGIN_REMOTE" refs/heads/main)"; then
  echo "::error::Không đọc được đỉnh nhánh main từ remote ${ORIGIN_REMOTE}." >&2
  exit 1
fi
MAIN_TIP="$(printf '%s\n' "$LS_REMOTE_OUT" | awk 'NR==1 {print $1}')"
if ! is_sha40 "$MAIN_TIP"; then
  echo "::error::Đỉnh nhánh main trả về không hợp lệ." >&2
  exit 1
fi

if [ "$MAIN_TIP" != "$HEAD_SHA" ]; then
  write_output "false" "Bỏ qua: nhánh main đã tiến tới ${MAIN_TIP:0:8}, bỏ qua lượt cũ ${HEAD_SHA:0:8}."
  exit 0
fi

if [[ ! "$GITHUB_REPOSITORY" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
  echo "::error::GITHUB_REPOSITORY không hợp lệ." >&2
  exit 1
fi
if [ -z "${GH_TOKEN:-}" ]; then
  echo "::error::Thiếu GH_TOKEN để gọi GitHub API." >&2
  exit 1
fi

if ! DEPLOYMENTS_JSON="$(gh api "repos/${GITHUB_REPOSITORY}/deployments?environment=${DEPLOY_ENV}")"; then
  echo "::error::Không gọi được API danh sách deployments của môi trường ${DEPLOY_ENV}." >&2
  exit 1
fi

DEPLOYMENT_PAIRS="$(node -e '
  const fs = require("node:fs");
  const data = JSON.parse(fs.readFileSync(0, "utf8"));
  if (!Array.isArray(data)) {
    console.error("Phản hồi deployments không phải mảng JSON.");
    process.exit(1);
  }
  for (const d of data) {
    if (!d || (typeof d.id !== "number" && typeof d.id !== "string") || typeof d.sha !== "string") {
      console.error("Mục deployment thiếu id hoặc sha.");
      process.exit(1);
    }
    console.log(`${d.id}\t${d.sha}`);
  }
' <<<"$DEPLOYMENTS_JSON")"

BASE=""
BASE_SOURCE=""
while IFS=$'\t' read -r DEP_ID DEP_SHA; do
  [ -n "$DEP_ID" ] || continue
  if [[ ! "$DEP_ID" =~ ^[0-9]+$ ]]; then
    echo "::error::Mã deployment không hợp lệ: ${DEP_ID}." >&2
    exit 1
  fi
  if ! is_sha40 "$DEP_SHA"; then
    echo "::error::SHA của deployment ${DEP_ID} không hợp lệ." >&2
    exit 1
  fi
  if ! STATUSES_JSON="$(gh api "repos/${GITHUB_REPOSITORY}/deployments/${DEP_ID}/statuses")"; then
    echo "::error::Không gọi được API trạng thái của deployment ${DEP_ID}." >&2
    exit 1
  fi
  IS_SUCCESS="$(node -e '
    const fs = require("node:fs");
    const data = JSON.parse(fs.readFileSync(0, "utf8"));
    if (!Array.isArray(data)) {
      console.error("Phản hồi deployment statuses không phải mảng JSON.");
      process.exit(1);
    }
    process.stdout.write(data.some((s) => s && s.state === "success") ? "true" : "false");
  ' <<<"$STATUSES_JSON")"
  if [ "$IS_SUCCESS" = "true" ]; then
    BASE="$DEP_SHA"
    BASE_SOURCE="deployment thành công gần nhất (${DEP_ID})"
    break
  fi
done <<<"$DEPLOYMENT_PAIRS"

if [ -z "$BASE" ]; then
  if ! BASE="$(git rev-parse --verify --quiet HEAD^1)"; then
    echo "::error::Chưa có deployment thành công và không tìm thấy commit cha HEAD^1." >&2
    exit 1
  fi
  BASE_SOURCE="HEAD^1 (chưa có deployment thành công)"
fi

if ! git cat-file -e "${BASE}^{commit}" 2>/dev/null; then
  write_output "true" "Cập nhật: mốc so sánh ${BASE:0:8} (${BASE_SOURCE}) không có trong lịch sử git đã tải."
  exit 0
fi

CHANGED="$(git diff --name-only "$BASE" HEAD -- "${DIFF_PATHS[@]}" "${DIFF_EXCLUDES[@]}")"
if [ -n "$CHANGED" ]; then
  COUNT="$(printf '%s\n' "$CHANGED" | wc -l | tr -d '[:space:]')"
  write_output "true" "Cập nhật: có ${COUNT} tệp máy chủ thay đổi từ ${BASE:0:8} (${BASE_SOURCE}) tới ${HEAD_SHA:0:8}."
else
  write_output "false" "Bỏ qua: không có tệp máy chủ thay đổi từ ${BASE:0:8} (${BASE_SOURCE}) tới ${HEAD_SHA:0:8}."
fi
