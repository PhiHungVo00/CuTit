#!/usr/bin/env bash
# Cài khóa triển khai GitHub Actions cho máy chủ thử Azure. Chạy MỘT lần với sudo (chạy lại vẫn an toàn):
#   sudo bash cai-khoa-github.sh <tệp khóa công khai ssh-ed25519>
# Thư mục hiện tại phải có cả cai-khoa-github.sh, cap-nhat-tu-github.sh và kiem-goi.py.
# KHÔNG sửa cấu hình sshd và KHÔNG đụng tới user khác.
set -euo pipefail
umask 022

[ "$(id -u)" -eq 0 ] || { echo "!! Cần chạy bằng sudo." >&2; exit 1; }
[ "$#" -eq 1 ] || { echo "Dùng: sudo bash cai-khoa-github.sh <tệp khóa công khai>" >&2; exit 2; }

PUBKEY_FILE="$1"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UPDATE_SRC="$HERE/cap-nhat-tu-github.sh"
CHECKER_SRC="$HERE/kiem-goi.py"

DEPLOY_USER="becutit-deploy"
DEPLOY_HOME="/var/lib/becutit-deploy"
SCRIPT_DST="/opt/becutit/cap-nhat-tu-github.sh"
CHECKER_DST="/opt/becutit/kiem-goi.py"
SUDOERS_DST="/etc/sudoers.d/91-becutit-deploy"

[ -f "$PUBKEY_FILE" ] && [ ! -L "$PUBKEY_FILE" ] || { echo "!! Tệp khóa công khai không tồn tại hoặc là symlink." >&2; exit 1; }
[ -f "$UPDATE_SRC" ] && [ ! -L "$UPDATE_SRC" ] || { echo "!! Không thấy cap-nhat-tu-github.sh cạnh cai-khoa-github.sh." >&2; exit 1; }
[ -f "$CHECKER_SRC" ] && [ ! -L "$CHECKER_SRC" ] || { echo "!! Không thấy kiem-goi.py cạnh cai-khoa-github.sh." >&2; exit 1; }

RAW_LINES="$(awk 'END { print NR }' "$PUBKEY_FILE")"
if [ "$RAW_LINES" -ne 1 ]; then
  echo "!! Tệp khóa công khai phải chứa đúng 1 dòng khóa ssh-ed25519 (hiện có $RAW_LINES dòng)." >&2
  exit 1
fi
KEY_LINE="$(tr -d '\r' < "$PUBKEY_FILE")"
KEY_RE='^ssh-ed25519 ([A-Za-z0-9+/]+={0,2})( [A-Za-z0-9._@:+/=-][A-Za-z0-9._@:+/= -]*)?$'
if [[ ! "$KEY_LINE" =~ $KEY_RE ]]; then
  echo "!! Khóa công khai không hợp lệ: chỉ chấp nhận một dòng 'ssh-ed25519 <base64> [chú-thích]'." >&2
  exit 1
fi
if command -v ssh-keygen >/dev/null 2>&1; then
  ssh-keygen -l -f "$PUBKEY_FILE" >/dev/null || {
    echo "!! ssh-keygen từ chối khóa công khai này." >&2
    exit 1
  }
fi

AUTH_TMP=""
SUDOERS_TMP=""
cleanup() {
  if [ -n "$AUTH_TMP" ]; then rm -f "$AUTH_TMP"; fi
  if [ -n "$SUDOERS_TMP" ]; then rm -f "$SUDOERS_TMP"; fi
}
trap cleanup EXIT

# Tạo hoặc chuẩn hóa user hệ thống becutit-deploy: shell /bin/sh để chạy forced command,
# khóa mật khẩu '*', không nhóm phụ.
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir "$DEPLOY_HOME" --shell /bin/sh "$DEPLOY_USER"
fi
usermod --home "$DEPLOY_HOME" --shell /bin/sh -p '*' --groups "" "$DEPLOY_USER"

# Home và .ssh/authorized_keys thuộc root để user triển khai không tự sửa forced command.
install -d -m 0755 -o root -g root "$DEPLOY_HOME"
install -d -m 0755 -o root -g root "$DEPLOY_HOME/.ssh"
AUTH_TMP="$(mktemp "$DEPLOY_HOME/.ssh/.authorized_keys.XXXXXX")"
printf 'restrict,command="sudo -n /opt/becutit/cap-nhat-tu-github.sh" %s\n' "$KEY_LINE" > "$AUTH_TMP"
chown root:root "$AUTH_TMP"
chmod 0644 "$AUTH_TMP"
mv -f "$AUTH_TMP" "$DEPLOY_HOME/.ssh/authorized_keys"
AUTH_TMP=""

# Cài script cập nhật và bộ kiểm gói (chỉ root ghi được).
install -d -m 0755 -o root -g root /opt/becutit
install -m 0755 -o root -g root "$UPDATE_SRC" "$SCRIPT_DST"
install -m 0644 -o root -g root "$CHECKER_SRC" "$CHECKER_DST"

# Ghi luật sudoers qua tệp tạm và kiểm bằng visudo -cf trước khi cài (mode 0440).
# Dấu "" cuối dòng cấm truyền mọi tham số dòng lệnh.
SUDOERS_TMP="$(mktemp /tmp/91-becutit-deploy.XXXXXX)"
printf 'becutit-deploy ALL=(root) NOPASSWD: /opt/becutit/cap-nhat-tu-github.sh ""\n' > "$SUDOERS_TMP"
chown root:root "$SUDOERS_TMP"
chmod 0440 "$SUDOERS_TMP"
visudo -cf "$SUDOERS_TMP"
install -m 0440 -o root -g root "$SUDOERS_TMP" "$SUDOERS_DST"
rm -f "$SUDOERS_TMP"
SUDOERS_TMP=""

echo "OK: đã cài khóa triển khai GitHub cho user $DEPLOY_USER."
echo ""
echo "Cách gỡ bỏ toàn bộ:"
echo "  sudo rm -f $SUDOERS_DST $SCRIPT_DST $CHECKER_DST"
echo "  sudo userdel $DEPLOY_USER"
echo "  sudo rm -rf $DEPLOY_HOME"
echo "  # Xóa thêm secret MAY_CHU_THU_SSH_KEY trong GitHub (environment may-chu-thu)."
