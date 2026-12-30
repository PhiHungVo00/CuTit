import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeGoogleServices } from './google-services.mjs';

const good = {
  project_info: { project_id: 'be-cu-tit', project_number: '1' },
  client: [{ client_info: { mobilesdk_app_id: '1:1:android:1', android_client_info: { package_name: 'vn.edu.uit.becutit' } }, api_key: [{ current_key: 'khoa-gia' }] }]
};
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64');

test('nhận đúng tệp, kể cả có BOM của Windows', () => {
  assert.deepEqual(JSON.parse(decodeGoogleServices(b64(good))), good);
  assert.deepEqual(JSON.parse(decodeGoogleServices(b64('\uFEFF' + JSON.stringify(good)))), good);
});

test('thiếu, hỏng, sai dự án hoặc sai ứng dụng thì dừng phát hành', () => {
  for (const bad of [undefined, '', '  ', b64('không phải json'), b64('null'), b64({ ...good, project_info: { project_id: 'khac' } }), b64({ ...good, client: [] }), b64({ ...good, client: [{ ...good.client[0], api_key: [] }] })]) {
    assert.throws(() => decodeGoogleServices(bad), Error);
  }
});

test('không nhận nhầm khóa tài khoản dịch vụ và không in nội dung ra lỗi', () => {
  assert.throws(() => decodeGoogleServices(b64({ ...good, type: 'service_account', private_key: 'BI-MAT' })), (e) => /tài khoản dịch vụ/.test(e.message) && !e.message.includes('BI-MAT'));
  assert.throws(() => decodeGoogleServices(b64('BI-MAT')), (e) => !e.message.includes('BI-MAT'));
});
