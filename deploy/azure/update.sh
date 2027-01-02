#!/usr/bin/env bash
# Cập nhật Gateway lên bản <tag> từ GitHub Release; hỏng giữa chừng thì quay về bản cũ. Rollback = chạy với tag cũ.
#   sudo /opt/becutit/update.sh trien-khai-20261220
# Biến đổi được để test: BECUTIT_ROOT (mặc định /opt/becutit), BECUTIT_RELEASE_BASE_URL, BECUTIT_SKIP_SYSTEMCTL=1,
# BECUTIT_HEALTH_URL, BECUTIT_HEALTH_WAIT_SEC (mặc định 60).
set -euo pipefail

TAG="${1:-}"
[[ "$TAG" =~ ^[A-Za-z0-9._-]+$ && "$TAG" != . && "$TAG" != .. ]] || { echo "Dùng: update.sh <tag>" >&2; exit 2; }
ROOT="${BECUTIT_ROOT:-/opt/becutit}"
BASE="${BECUTIT_RELEASE_BASE_URL:-https://github.com/PhiHungVo00/CuTit/releases/download}"
HEALTH="${BECUTIT_HEALTH_URL:-http://127.0.0.1:4000/healthz}"
WAIT="${BECUTIT_HEALTH_WAIT_SEC:-60}"
SERVICE=becutit-gateway
REL="$ROOT/releases"
KEEP=3

restart() { [ "${BECUTIT_SKIP_SYSTEMCTL:-0}" = 1 ] || systemctl restart "$SERVICE"; }
set_current() { ln -sfn "$1" "$ROOT/.current.tmp" && mv -T "$ROOT/.current.tmp" "$ROOT/current"; }

mkdir -p "$REL"
# Chạy bằng root thì thư mục cài đặt phải thuộc root và không ai khác ghi được; nếu không, user khác
# (ví dụ user dịch vụ becutit) có thể thay update.sh hay cài bẫy symlink trong releases/.
if [ "$(id -u)" -eq 0 ]; then
  for d in "$ROOT" "$REL"; do
    if [ -L "$d" ] || [ "$(stat -c %u "$d")" != 0 ] || (( 8#$(stat -c %a "$d") & 8#022 )); then
      echo "!! $d phải thuộc root và chỉ root ghi được. Chạy lại bootstrap.sh rồi thử lại." >&2
      exit 1
    fi
  done
fi
PREV=""
[ -L "$ROOT/current" ] && PREV="$(readlink -f "$ROOT/current")"
TMP="$(mktemp -d "$REL/.dl.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
NEW="$REL/$TAG"
switched=0
rollback() {
  echo "!! Lỗi: $1" >&2
  # Trước khi đổi current, lỗi tải/kiểm tra không được làm gián đoạn bản đang chạy.
  if [ "$switched" = 1 ]; then
    if [ -n "$PREV" ]; then
      set_current "$PREV"
      restart || { echo "!! Đã trả current nhưng không khởi động lại được bản cũ" >&2; exit 1; }
      echo "Đã quay về $PREV" >&2
    else
      # Lần cài đầu chưa có bản dự phòng; không để systemd khởi động lại bản lỗi.
      [ "${BECUTIT_SKIP_SYSTEMCTL:-0}" = 1 ] || systemctl stop "$SERVICE" || true
      rm -f "$ROOT/current"
    fi
  fi
  exit 1
}

F="gateway-$TAG.tar.gz"
curl -fsSL --retry 3 -o "$TMP/$F" "$BASE/$TAG/$F" || rollback "không tải được $F"
curl -fsSL --retry 3 -o "$TMP/$F.sha256" "$BASE/$TAG/$F.sha256" || rollback "không tải được $F.sha256"
(cd "$TMP" && sha256sum -c "$F.sha256") || rollback "sai SHA-256"

# Cài lại cùng tag không được xóa bản đang chạy vì đó cũng chính là bản cần quay lui.
# So khớp checksum với lần cài đầu; gói đã thay đổi phải có tag mới.
if [ "$PREV" = "$NEW" ]; then
  cmp -s "$TMP/$F.sha256" "$NEW/.release.sha256" || rollback "tag đang chạy đã đổi hoặc thiếu dấu kiểm, hãy dùng tag mới"
else
  mkdir "$TMP/stage"
  # --no-same-owner --no-same-permissions: tệp giải nén thuộc người chạy (root), không lấy uid hay bit quyền đặc biệt từ gói.
  tar --no-same-owner --no-same-permissions -xzf "$TMP/$F" -C "$TMP/stage" || rollback "giải nén lỗi"
  [ -f "$TMP/stage/apps/gateway/dist/index.js" ] || rollback "gói thiếu apps/gateway/dist/index.js"
  # Phòng thủ chiều sâu: xóa trước để cp không bao giờ ghi qua symlink .release.sha256 sót lại.
  rm -f "$TMP/stage/.release.sha256"
  cp "$TMP/$F.sha256" "$TMP/stage/.release.sha256"
  rm -rf "$NEW"; mv "$TMP/stage" "$NEW"
  set_current "$NEW"
  switched=1
fi
restart || rollback "systemctl restart lỗi"

ok=0
for ((i = 0; i < WAIT; i++)); do
  if curl -fsS "$HEALTH" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
if [ "$ok" != 1 ]; then
  rollback "/healthz không lên trong ${WAIT}s"
fi

# Giữ KEEP bản mới nhất (luôn giữ bản đang chạy)
cur="$(readlink -f "$ROOT/current")"
ls -1dt "$REL"/*/ 2>/dev/null | sed 's:/$::' | tail -n +$((KEEP + 1)) | while read -r d; do
  [ "$d" = "$cur" ] || rm -rf "$d"
done
echo "OK: đang chạy $TAG"
