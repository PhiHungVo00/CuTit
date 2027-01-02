#!/usr/bin/env bash
# Lệnh SSH bắt buộc (forced command) cài tại /opt/becutit/cap-nhat-tu-github.sh (root:root 0755).
# Được user becutit-deploy gọi qua `sudo -n /opt/becutit/cap-nhat-tu-github.sh` KHÔNG tham số.
# Người giữ khóa SSH chỉ được tin một phần: script tuyệt đối không cho chạy lệnh tùy ý hay leo quyền root.
#
# Giao thức stdin:
#   Nhánh gói cập nhật:
#     Dòng 1: "<tag> <sha256 hex 64 ký tự> <kích thước byte 1..500000000>\n"
#     Phần sau: đúng <kích thước> byte thô của tệp gateway-<tag>.tar.gz
#   Nhánh phát kho bài đóng sẵn:
#     Dòng 1: "kho-bai thu\n" hoặc "kho-bai ghi <1-9 chữ số> <16 ký tự hex thường>\n"
#
# Lưu ý sản xuất: sudo bật env_reset nên mọi biến môi trường BECUTIT_* bên dưới bị xóa khi chạy thật
# qua `sudo -n`. Các biến ghi đè này CHỈ phục vụ kiểm thử tự động trong thư mục tạm.
set -euo pipefail
set +x
umask 022
LC_ALL=C
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export LC_ALL PATH
unset SSH_ORIGINAL_COMMAND

if [ "$#" -ne 0 ]; then
  echo "!! Không chấp nhận tham số dòng lệnh." >&2
  exit 2
fi

ROOT="${BECUTIT_ROOT:-/opt/becutit}"
ENV_FILE="${BECUTIT_ENV_FILE:-/etc/becutit/gateway.env}"
UPDATE_SCRIPT="${BECUTIT_UPDATE_SCRIPT:-$ROOT/update.sh}"
CHECKER="${BECUTIT_CHECKER:-$(dirname "${BASH_SOURCE[0]}")/kiem-goi.py}"
LOCK_FILE="${BECUTIT_LOCK_FILE:-$ROOT/.cap-nhat-tu-github.lock}"
BACKUP_SERVICE="${BECUTIT_BACKUP_SERVICE:-becutit-backup.service}"
GATEWAY_SERVICE="${BECUTIT_GATEWAY_SERVICE:-becutit-gateway}"
APP_USER="${BECUTIT_APP_USER:-becutit}"
APP_GROUP="${BECUTIT_APP_GROUP:-becutit}"
NODE_BIN="${BECUTIT_NODE_BIN:-/usr/bin/node}"
PGREP_BIN="${BECUTIT_PGREP_BIN:-pgrep}"
SYSTEMCTL_BIN="${BECUTIT_SYSTEMCTL_BIN:-systemctl}"
SYSTEMD_RUN_BIN="${BECUTIT_SYSTEMD_RUN_BIN:-systemd-run}"
MAX_SIZE="${BECUTIT_MAX_SIZE:-500000000}"

[ ! -L "$ROOT" ] || { echo "!! $ROOT không được là symlink." >&2; exit 1; }
mkdir -p "$ROOT"
if [ "$(id -u)" -eq 0 ]; then
  if [ "$(stat -c %u "$ROOT")" != 0 ] || (( 8#$(stat -c %a "$ROOT") & 8#022 )); then
    echo "!! $ROOT phải thuộc root và chỉ root ghi được." >&2
    exit 1
  fi
fi

# 1. Khóa chống chạy đồng thời và từ chối nếu có tiến trình phát hành / update.sh khác đang chạy.
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "!! Đang có một lần cập nhật từ GitHub khác chạy." >&2
  exit 1
fi
if "$PGREP_BIN" -f '[p]hat-hanh-|[u]pdate.sh' >/dev/null 2>&1; then
  echo "!! Đang có tiến trình phát hành hoặc update.sh khác chạy." >&2
  exit 1
fi

TMP=""
TRIAL_DIR=""
ENV_TMP=""
ENV_TMP_RESTORE=""
cleanup() {
  if [ -n "$ENV_TMP" ]; then rm -f "$ENV_TMP"; fi
  if [ -n "$ENV_TMP_RESTORE" ]; then rm -f "$ENV_TMP_RESTORE"; fi
  if [ -n "$TRIAL_DIR" ]; then rm -rf "$TRIAL_DIR"; fi
  if [ -n "$TMP" ]; then rm -rf "$TMP"; fi
}
trap cleanup EXIT

# 2. Đọc dòng tiêu đề (giới hạn độ dài), kiểm tra hợp lệ và nhận đúng số byte gói vào thư mục tạm dưới $ROOT.
if ! IFS= read -r -n 256 HEADER; then
  echo "!! Không đọc được dòng tiêu đề hợp lệ từ stdin." >&2
  exit 1
fi
if [ "${#HEADER}" -ge 255 ]; then
  echo "!! Dòng tiêu đề quá dài." >&2
  exit 1
fi
KHO_BAI_RE='^kho-bai (thu|ghi ([1-9][0-9]{0,8}) ([0-9a-f]{16}))$'
if [[ "$HEADER" =~ $KHO_BAI_RE ]]; then
  KB_SUB="${BASH_REMATCH[1]}"
  KB_BASE="${BASH_REMATCH[2]:-}"
  KB_HASH="${BASH_REMATCH[3]:-}"
  if [ "$KB_SUB" = "thu" ]; then
    KB_MODE="thu"
    KB_ARGS=("thu")
  else
    KB_MODE="ghi"
    KB_ARGS=("ghi" "$KB_BASE" "$KB_HASH")
  fi

  TOOL="$ROOT/current/apps/gateway/dist/tools/phat-kho-bai.js"
  if [ ! -f "$TOOL" ] || [ -L "$TOOL" ]; then
    echo "!! Bản Gateway hiện tại thiếu công cụ phát kho bài ($TOOL). Hãy cập nhật Gateway trước." >&2
    exit 1
  fi
  if [ ! -f "$ENV_FILE" ] || [ -L "$ENV_FILE" ]; then
    echo "!! Tệp cấu hình $ENV_FILE không tồn tại hoặc là symlink." >&2
    exit 1
  fi

  READ_WRITE_PROPS=()
  if [ "$KB_MODE" = "ghi" ]; then
    # Đọc riêng BLOB_PROVIDER và BLOB_DIR mà không eval hay in nội dung gateway.env.
    BLOB_PROV="$(awk -F= '/^BLOB_PROVIDER=/{v=substr($0, index($0,"=")+1)} END{print v}' "$ENV_FILE" | tr -d '\r"' | tr -d "'" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
    BLOB_PROV="${BLOB_PROV:-fs}"
    if [ "$BLOB_PROV" = "fs" ]; then
      CFG_BLOB_DIR="$(awk -F= '/^BLOB_DIR=/{v=substr($0, index($0,"=")+1)} END{print v}' "$ENV_FILE" | tr -d '\r"' | tr -d "'" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
      CFG_BLOB_DIR="${CFG_BLOB_DIR:-/var/lib/becutit/blobs}"
      if [[ ! "$CFG_BLOB_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || [[ "$CFG_BLOB_DIR" == *..* ]]; then
        echo "!! BLOB_DIR không hợp lệ cho ReadWritePaths." >&2
        exit 1
      fi
      if [ ! -d "$CFG_BLOB_DIR" ]; then
        echo "!! Thư mục kho tệp $CFG_BLOB_DIR không tồn tại." >&2
        exit 1
      fi
      READ_WRITE_PROPS=(-p "ReadWritePaths=$CFG_BLOB_DIR")
    fi

    echo "==> Chạy sao lưu trước khi phát kho bài ($BACKUP_SERVICE)"
    if ! "$SYSTEMCTL_BIN" start "$BACKUP_SERVICE" 9>&-; then
      echo "!! Lỗi: sao lưu ($BACKUP_SERVICE) thất bại; dừng phát kho bài." >&2
      exit 1
    fi
    echo "OK: đã sao lưu."
    trap '' PIPE HUP
  fi

  echo "==> Chạy phát kho bài ($KB_MODE) bằng user $APP_USER"
  KB_RC=0
  "$SYSTEMD_RUN_BIN" \
    --pipe --wait -q \
    -p "User=$APP_USER" \
    -p "Group=$APP_GROUP" \
    -p "EnvironmentFile=$ENV_FILE" \
    -p "WorkingDirectory=$ROOT/current/apps/gateway" \
    -p ProtectSystem=strict \
    "${READ_WRITE_PROPS[@]}" \
    -p ProtectHome=true \
    -p PrivateTmp=true \
    -p NoNewPrivileges=true \
    "$NODE_BIN" "$TOOL" "${KB_ARGS[@]}" 9>&- || KB_RC=$?
  if [ "$KB_RC" -ne 0 ]; then
    if [ "$KB_MODE" = "ghi" ] && [ "$KB_RC" -eq 3 ]; then
      printf '%s\n' "!! CẢNH BÁO: Kho bài ĐÃ ghi vào DB nhưng kiểm sau commit thất bại (mã 3). Vẫn khởi động lại $GATEWAY_SERVICE và kiểm /healthz." >&2 || true
    else
      echo "!! Phát kho bài ($KB_MODE) thất bại (mã $KB_RC)." >&2
      exit 1
    fi
  fi

  if [ "$KB_MODE" = "ghi" ]; then
    printf '%s\n' "==> Khởi động lại $GATEWAY_SERVICE để nạp bản kho bài mới vào bộ nhớ" || true
    if ! "$SYSTEMCTL_BIN" restart "$GATEWAY_SERVICE" 9>&-; then
      printf '%s\n' "!! CẢNH BÁO: Kho bài ĐÃ ghi xong, nhưng không khởi động lại được $GATEWAY_SERVICE." >&2 || true
      exit 1
    fi
    CFG_PORT="$(awk -F= '/^PORT=/{v=substr($0, index($0,"=")+1)} END{print v}' "$ENV_FILE" | tr -d '\r" ' | tr -d "'")"
    if [[ ! "$CFG_PORT" =~ ^[1-9][0-9]{0,4}$ ]]; then
      CFG_PORT="4000"
    fi
    KB_HEALTH_URL="${BECUTIT_HEALTH_URL:-http://127.0.0.1:${CFG_PORT}/healthz}"
    KB_WAIT_SEC="${BECUTIT_HEALTH_WAIT_SEC:-60}"
    KB_OK=0
    for ((i = 0; i < KB_WAIT_SEC; i++)); do
      if curl -fsS "$KB_HEALTH_URL" >/dev/null 2>&1; then
        KB_OK=1
        break
      fi
      sleep 1
    done
    if [ "$KB_OK" != 1 ]; then
      printf '%s\n' "!! CẢNH BÁO: Kho bài ĐÃ ghi xong, nhưng $GATEWAY_SERVICE không lên /healthz trong ${KB_WAIT_SEC}s." >&2 || true
      exit 1
    fi
    if [ "$KB_RC" -eq 3 ]; then
      printf '%s\n' "!! CẢNH BÁO: Nội dung ĐÃ được ghi vào DB và $GATEWAY_SERVICE đã chạy lại, nhưng bước kiểm sau commit của công cụ báo lỗi (mã 3). Hãy kiểm tra lại kho bài và /v1/content/manifest." >&2 || true
      exit 1
    fi
    printf '%s\n' "OK: $GATEWAY_SERVICE đã chạy lại và nạp bản kho bài mới." || true
  fi
  exit 0
fi
HEADER_RE='^(thu-gh-[0-9]+\.[0-9]+-([0-9a-f]{8})) ([0-9a-f]{64}) ([0-9]{1,9})$'
if [[ ! "$HEADER" =~ $HEADER_RE ]]; then
  echo "!! Dòng tiêu đề không hợp lệ." >&2
  exit 1
fi
TAG="${BASH_REMATCH[1]}"
SHA8="${BASH_REMATCH[2]}"
SHA256="${BASH_REMATCH[3]}"
SIZE="${BASH_REMATCH[4]}"
if [[ "$SIZE" =~ ^0 ]] || [ "$SIZE" -lt 1 ] || [ "$SIZE" -gt "$MAX_SIZE" ]; then
  echo "!! Kích thước gói không hợp lệ: phải từ 1 đến $MAX_SIZE byte." >&2
  exit 1
fi

TMP="$(mktemp -d "$ROOT/.gh-update.XXXXXX")"
BASE_DIR="$TMP/base"
PKG_DIR="$BASE_DIR/$TAG"
mkdir -p "$PKG_DIR"
PKG_NAME="gateway-${TAG}.tar.gz"
PKG="$PKG_DIR/$PKG_NAME"
SUM_FILE="$PKG.sha256"

head -c "$SIZE" > "$PKG"
ACTUAL_SIZE="$(stat -c %s "$PKG")"
if [ "$ACTUAL_SIZE" != "$SIZE" ]; then
  echo "!! Dữ liệu gói bị thiếu (nhận $ACTUAL_SIZE/$SIZE byte)." >&2
  exit 1
fi
printf '%s  %s\n' "$SHA256" "$PKG_NAME" > "$SUM_FILE"
if ! (cd "$PKG_DIR" && sha256sum -c "$PKG_NAME.sha256" >/dev/null 2>&1); then
  echo "!! Sai mã SHA-256 của gói." >&2
  exit 1
fi
echo "OK: đã nhận và kiểm SHA-256 gói $TAG ($SIZE byte)."

# 3. Kiểm tra tarball TRƯỚC KHI giải nén bằng kiem-goi.py (python3 -I) và dựng lại gói sạch.
# Chỉ một trình phân tích (Python tarfile) quyết định nội dung được giải nén; cả bước thử cấu hình
# lẫn update.sh đều chỉ nhận bản gói sạch cùng mã SHA-256 tính lại từ byte sạch.
# 4. Sau khi qua bước kiểm, in danh sách migration mới / bị thiếu (đã làm sạch tên tệp).
if [ ! -f "$CHECKER" ] || [ -L "$CHECKER" ]; then
  echo "!! Không thấy bộ kiểm gói $CHECKER hoặc là symlink." >&2
  exit 1
fi
CLEAN_PKG="$TMP/clean-${PKG_NAME}"
python3 -I "$CHECKER" "$PKG" "$ROOT/current/apps/gateway/drizzle" "$CLEAN_PKG"
if [ ! -s "$CLEAN_PKG" ] || [ -L "$CLEAN_PKG" ]; then
  echo "!! Không tạo được gói sạch hợp lệ." >&2
  exit 1
fi
mv -f "$CLEAN_PKG" "$PKG"
(cd "$PKG_DIR" && sha256sum "$PKG_NAME" > "$PKG_NAME.sha256")

# 5. Kiểm thử cấu hình bằng user becutit (không bao giờ chạy mã gói bằng root).
# Ẩn toàn bộ stdout/stderr để tránh lộ giá trị cấu hình/bí mật ra log công khai.
echo "==> Kiểm cấu hình bằng user $APP_USER"
TRIAL_DIR="$(mktemp -d "$ROOT/.gh-trial.XXXXXX")"
chmod 0755 "$TRIAL_DIR"
if ! tar --no-same-owner --no-same-permissions -xzf "$PKG" -C "$TRIAL_DIR"; then
  echo "!! Giải nén gói để kiểm cấu hình thất bại." >&2
  exit 1
fi
CONFIG_CHECK_CODE="const {loadConfig}=await import('${TRIAL_DIR}/apps/gateway/dist/config.js'); loadConfig()"
# Cô lập filesystem: máy chủ hiện hữu có thể vẫn để /etc/becutit thuộc user becutit, nên mã
# trong gói không được phép cài cắm tệp/symlink ở đó mà root sẽ đi theo ở các bước sau.
# Bật PrivateTmp vẫn ổn vì TRIAL_DIR nằm dưới $ROOT (/opt/becutit), không nằm trong /tmp.
if "$SYSTEMD_RUN_BIN" \
  --pipe --wait -q \
  -p "User=$APP_USER" \
  -p "Group=$APP_GROUP" \
  -p "EnvironmentFile=$ENV_FILE" \
  -p "WorkingDirectory=$TRIAL_DIR" \
  -p ProtectSystem=strict \
  -p ProtectHome=true \
  -p PrivateTmp=true \
  -p NoNewPrivileges=true \
  "$NODE_BIN" --input-type=module -e "$CONFIG_CHECK_CODE" >/dev/null 2>&1 9>&-; then
  echo "OK: kiểm cấu hình đạt."
else
  echo "!! Lỗi: kiểm cấu hình thất bại (đã ẩn chi tiết để bảo vệ log công khai)." >&2
  exit 1
fi
rm -rf "$TRIAL_DIR"
TRIAL_DIR=""

# 6. Sao lưu DB và tệp trước khi cập nhật.
echo "==> Chạy sao lưu trước khi cập nhật ($BACKUP_SERVICE)"
if ! "$SYSTEMCTL_BIN" start "$BACKUP_SERVICE" 9>&-; then
  echo "!! Lỗi: sao lưu ($BACKUP_SERVICE) thất bại; dừng cập nhật." >&2
  exit 1
fi
echo "OK: đã sao lưu."

# 7. Sao lưu gateway.env và cập nhật SENTRY_RELEASE=<sha8> nếu dòng này tồn tại.
# Chặn SIGPIPE/SIGHUP từ bước 7 tới hết bước 8 để rớt SSH giữa chừng không giết script trước khi khôi phục gateway.env.
say() { printf '%s\n' "$*" || true; }
warn() { printf '%s\n' "$*" >&2 || true; }
trap '' PIPE HUP

if [ ! -f "$ENV_FILE" ] || [ -L "$ENV_FILE" ]; then
  warn "!! Tệp cấu hình $ENV_FILE không tồn tại hoặc là symlink."
  exit 1
fi
TS="$(date -u +%Y%m%dT%H%M%SZ)"
ENV_BACKUP="${ENV_FILE}.truoc-${TAG}-${TS}"
cp -p "$ENV_FILE" "$ENV_BACKUP"
say "OK: đã sao lưu $ENV_FILE."

if grep -q '^SENTRY_RELEASE=' "$ENV_FILE"; then
  ENV_DIR="$(dirname "$ENV_FILE")"
  ENV_TMP="$(mktemp "$ENV_DIR/.gateway.env.tmp.XXXXXX")"
  chown --reference="$ENV_FILE" "$ENV_TMP"
  chmod --reference="$ENV_FILE" "$ENV_TMP"
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ "$line" == SENTRY_RELEASE=* ]]; then
      printf 'SENTRY_RELEASE=%s\n' "$SHA8" >> "$ENV_TMP"
    else
      printf '%s\n' "$line" >> "$ENV_TMP"
    fi
  done < "$ENV_FILE"
  mv -f "$ENV_TMP" "$ENV_FILE"
  ENV_TMP=""
  say "OK: đã cập nhật SENTRY_RELEASE=$SHA8."
fi

# 8. Cài bản mới qua update.sh từ file:// cục bộ; nếu hỏng thì khôi phục gateway.env và khởi động lại dịch vụ.
say "==> Cập nhật Gateway bằng $UPDATE_SCRIPT $TAG"
UPDATE_LOG="$TMP/update.log"
UPDATE_RC=0
BECUTIT_ROOT="$ROOT" BECUTIT_RELEASE_BASE_URL="file://$BASE_DIR" "$UPDATE_SCRIPT" "$TAG" >"$UPDATE_LOG" 2>&1 9>&- || UPDATE_RC=$?
cat "$UPDATE_LOG" || true
if [ "$UPDATE_RC" -ne 0 ]; then
  warn "!! Cập nhật thất bại; khôi phục $ENV_FILE từ bản sao lưu."
  ENV_DIR="$(dirname "$ENV_FILE")"
  ENV_TMP_RESTORE="$(mktemp "$ENV_DIR/.gateway.env.restore.XXXXXX")"
  cp -p "$ENV_BACKUP" "$ENV_TMP_RESTORE"
  mv -f "$ENV_TMP_RESTORE" "$ENV_FILE"
  ENV_TMP_RESTORE=""
  "$SYSTEMCTL_BIN" restart "$GATEWAY_SERVICE" 9>&- || \
    warn "!! Không khởi động lại được $GATEWAY_SERVICE sau khi khôi phục cấu hình."
  exit 1
fi
say "OK: đã cập nhật máy chủ thử lên $TAG."
