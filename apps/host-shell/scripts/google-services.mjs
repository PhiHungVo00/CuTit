/**
 * Ghi android/app/google-services.json lúc phát hành từ biến GOOGLE_SERVICES_JSON_BASE64 (secret repo).
 * Sai hoặc thiếu ⇒ ném lỗi: APK thiếu tệp này vẫn dựng được nhưng không bao giờ nhận thông báo khi đóng app.
 * Lỗi không chứa nội dung tệp. Hướng dẫn: docs/van-hanh/FCM-THIET-LAP.md
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT = 'be-cu-tit';
const PACKAGE = 'vn.edu.uit.becutit';

export function decodeGoogleServices(base64) {
  if (!base64?.trim()) throw new Error('Thiếu secret GOOGLE_SERVICES_JSON_BASE64: APK sẽ không nhận được thông báo.');
  let config;
  try {
    config = JSON.parse(Buffer.from(base64, 'base64').toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('GOOGLE_SERVICES_JSON_BASE64 không phải base64 của một tệp JSON.');
  }
  // Khóa tài khoản dịch vụ gửi được thông báo cho mọi người: không bao giờ được nằm trong APK
  if (config?.private_key || config?.type === 'service_account') throw new Error('Đây là khóa tài khoản dịch vụ, không phải google-services.json.');
  if (config?.project_info?.project_id !== PROJECT) throw new Error(`google-services.json không thuộc dự án Firebase ${PROJECT}.`);
  const client = config.client?.find((c) => c.client_info?.android_client_info?.package_name === PACKAGE);
  if (!client?.client_info.mobilesdk_app_id || !client.api_key?.[0]?.current_key) {
    throw new Error(`google-services.json thiếu cấu hình cho ứng dụng ${PACKAGE}.`);
  }
  return JSON.stringify(config, null, 2) + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = fileURLToPath(new URL('../android/app/google-services.json', import.meta.url));
  writeFileSync(out, decodeGoogleServices(process.env.GOOGLE_SERVICES_JSON_BASE64));
  console.log('Đã đặt cấu hình thông báo đẩy cho bản phát hành.');
}
