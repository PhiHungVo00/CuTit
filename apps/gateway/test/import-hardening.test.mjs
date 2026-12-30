import test from 'node:test';
import assert from 'node:assert/strict';
import { maskContacts } from '../dist/lib/logRedact.js';
import { xlsxReader } from '../dist/services/content/import/xlsx.js';
import { OpenAiCompatSttProvider } from '../dist/providers/stt.js';

/** Zip một mục, không nén */
function oneEntryZip(name, data) {
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + n.length, 12);
  end.writeUInt32LE(local.length + n.length + data.length, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}

test('xlsx giải nén quá 50 MB bị từ chối trước khi nạp vào ExcelJS', async () => {
  const bytes = oneEntryZip('xl/worksheets/sheet1.xml', Buffer.alloc(51 * 1024 * 1024));
  await assert.rejects(xlsxReader.read({ name: 'words.xlsx', bytes }), { code: 'zip_limit' });
});

test('nhật ký kiểm toán che email và số điện thoại, giữ phần lý do', () => {
  assert.equal(maskContacts('Sai dấu, hỏi a.b+c@mail.example.vn hoặc 0912 345 678.'), 'Sai dấu, hỏi [email] hoặc [số điện thoại].');
  assert.equal(maskContacts('Bài 2 có 10 câu, mã s000012345.'), 'Bài 2 có 10 câu, mã s000012345.');
});

test('STT trả thân hỏng: lỗi không chép lại nội dung phản hồi', async () => {
  const stt = new OpenAiCompatSttProvider('http://stt.test/v1', 'vi', 1000, async () => new Response('lời riêng tư của người học'));
  await assert.rejects(stt.transcribe({ bytes: Buffer.from('x'), mimetype: 'audio/wav' }), (err) => !err.message.includes('riêng') && /định dạng/.test(err.message));
});
