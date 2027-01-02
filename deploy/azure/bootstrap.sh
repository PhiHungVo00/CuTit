#!/usr/bin/env bash
# Cài máy ảo Ubuntu 24.04 cho Gateway Bé Cu Tít. Chạy MỘT lần với sudo (chạy lại nhiều lần vẫn an toàn).
# Kế hoạch: docs/superpowers/plans/2026-12-04-gateway-azure.md (Task 2). KHÔNG chứa bí mật.
#   sudo bash bootstrap.sh
set -euo pipefail

NODE_MAJOR=24                 # cố định phiên bản Node (khớp CI)
SWAP_SIZE=2G
APP_USER=becutit

[ "$(id -u)" -eq 0 ] || { echo "Cần chạy bằng sudo" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "==> Gói nền + tự cập nhật bảo mật"
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw unattended-upgrades openssl
systemctl enable --now unattended-upgrades

echo "==> User hệ thống ${APP_USER}"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "/home/${APP_USER}" --shell /usr/sbin/nologin "$APP_USER"

echo "==> Swap ${SWAP_SIZE}"
if ! swapon --show=NAME --noheadings | grep -q '^/swapfile$'; then
  [ -f /swapfile ] || { fallocate -l "$SWAP_SIZE" /swapfile && chmod 600 /swapfile && mkswap /swapfile; }
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

echo "==> Node ${NODE_MAJOR} (NodeSource, kho apt chính thức)"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" != "$NODE_MAJOR" ]; then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -y
  apt-get install -y nodejs
fi

echo "==> cloudflared (kho apt Cloudflare)"
if ! command -v cloudflared >/dev/null 2>&1; then
  install -d -m 0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
  echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/cloudflared.list
  apt-get update -y
  apt-get install -y cloudflared
fi

echo "==> Thư mục"
# Mã chạy và các script root (update.sh, gen-secrets.sh) nằm trong /opt/becutit: CHỈ root ghi được.
# User dịch vụ chỉ cần đọc mã; nếu nó ghi được thư mục này thì có thể thay update.sh, và lần
# `sudo /opt/becutit/update.sh` tiếp theo sẽ chạy mã của nó bằng quyền root.
# Gateway chỉ ghi ở /var/lib/becutit (xem ReadWritePaths trong becutit-gateway.service).
install -d -m 0755 -o root -g root /opt/becutit /opt/becutit/releases
# Máy đã cài bằng bản bootstrap cũ (thư mục thuộc becutit): trả các bản đã giải nén về root.
chown -R root:root /opt/becutit/releases
install -d -m 0750 -o "$APP_USER" -g "$APP_USER" /var/lib/becutit /var/lib/becutit/blobs /var/lib/becutit/tts
# /etc/becutit thuộc root:$APP_USER (0750) để user dịch vụ chỉ đọc cấu hình, không cài tệp/symlink cho root.
install -d -m 0750 -o root -g "$APP_USER" /etc/becutit

echo "==> Tường lửa: chỉ SSH"
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw --force enable

echo "==> Tắt SSH bằng mật khẩu (chỉ khóa SSH)"
install -d -m 0755 /etc/ssh/sshd_config.d
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/10-becutit.conf
sshd -t && systemctl reload ssh

echo "==> Dịch vụ systemd + update.sh"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$here/becutit-gateway.service" ]; then
  install -m 0644 "$here/becutit-gateway.service" /etc/systemd/system/becutit-gateway.service
  systemctl daemon-reload
  systemctl enable becutit-gateway   # chưa start: cần /etc/becutit/gateway.env và bản release đầu tiên
fi
[ -f "$here/update.sh" ] && install -m 0755 -o root -g root "$here/update.sh" /opt/becutit/update.sh
[ -f "$here/gen-secrets.sh" ] && install -m 0700 -o root -g root "$here/gen-secrets.sh" /opt/becutit/gen-secrets.sh
[ -f "$here/gateway.env.example" ] && install -m 0644 -o root -g root "$here/gateway.env.example" /opt/becutit/gateway.env.example

echo "Xong. node: $(node -v)"
echo "Bước tiếp: tạo /etc/becutit/gateway.env (xem README.md), cài tunnel, rồi: sudo /opt/becutit/update.sh <tag>"
