#!/usr/bin/env bash
# Sinh 4 khóa ngẫu nhiên vào /etc/becutit/gateway.env NGAY TRÊN máy ảo:
#   sudo /opt/becutit/gen-secrets.sh
# Khóa KHÔNG bao giờ nằm trên dòng lệnh (của sudo hay tiến trình con), nên không lọt vào log của sudo
# (/var/log/auth.log, journalctl) hay `ps`: openssl in ra ống dẫn, bash đọc vào biến, rồi ghi tệp bằng printf
# (lệnh dựng sẵn của bash, không tạo tiến trình mới). Không in khóa ra màn hình.
# Chỉ điền khóa đang TRỐNG; khóa đã có thì giữ nguyên (AUDIT_IP_SALT không được đổi về sau).
# Biến đổi được để test: BECUTIT_ENV_FILE (mặc định /etc/becutit/gateway.env).
set -euo pipefail
set +x
umask 077

FILE="${BECUTIT_ENV_FILE:-/etc/becutit/gateway.env}"
KEYS=(JWT_SECRET AUDIT_IP_SALT AUTH_OTP_PEPPER CHAT_BLOB_URL_SECRET)

[ -f "$FILE" ] && [ ! -L "$FILE" ] || { echo "Không thấy $FILE (tạo từ gateway.env.example trước, xem README.md)" >&2; exit 1; }

new_secret() {
  local v=""
  # base64 của 48 byte rồi bỏ '/', '+', '=', xuống dòng: còn khoảng 60 ký tự, luôn ≥ 32.
  while [ "${#v}" -lt 32 ]; do v="$(openssl rand -base64 48 | tr -d '\n/+=')"; done
  printf '%s' "$v"
}

dir="$(dirname "$FILE")"
tmp="$(mktemp "$dir/.gateway.env.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
chown --reference="$FILE" "$tmp"
chmod --reference="$FILE" "$tmp"

made=() kept=()
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"   # tệp sửa trên Windows (CRLF): systemd cũng cần LF
  out="$line"
  for k in "${KEYS[@]}"; do
    if [ "$line" = "$k=" ]; then
      out="$k=$(new_secret)"; made+=("$k")
    elif [[ "$line" == "$k="?* ]]; then
      kept+=("$k")
    fi
  done
  printf '%s\n' "$out" >>"$tmp"
done <"$FILE"

for k in "${KEYS[@]}"; do
  [[ " ${made[*]} ${kept[*]} " == *" $k "* ]] || { echo "!! $FILE thiếu dòng $k= (chép lại từ gateway.env.example)" >&2; exit 1; }
done

mv -f "$tmp" "$FILE"
trap - EXIT
echo "Đã sinh: ${made[*]:-(không có)}"
echo "Giữ nguyên (đã có giá trị): ${kept[*]:-(không có)}"
