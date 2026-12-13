import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const fixture = (name) => readFile(new URL('./fixtures/import/' + name, import.meta.url));

test('bảng chuẩn hóa tiêu đề và dữ liệu NFC, chuyển cột câu theo schema', async () => {
  const { TableRows } = await import('../dist/services/content/import/table.js');
  const table = new TableRows();
  table.add(['Cụm từ'.normalize('NFD'), 'Đáp án', 'Bản dịch']);
  table.add(['Tôi | ăn | cơm', '0,1,2; 2,0,1', 'I eat rice.']);
  table.add([' ', '', '']);
  assert.deepEqual(table.finish(), [{ kind: 'sentence', doc: {
    tokens: ['Tôi', 'ăn', 'cơm'].map((text) => ({ text, tag: '' })),
    accepted: [[0, 1, 2], [2, 0, 1]], translation: 'I eat rice.', level: 1, topic: 'general',
  } }]);
});

test('CSV Excel nhận BOM, dấu chấm phẩy và NFC, bỏ dòng trống', async () => {
  const { csvReader } = await import('../dist/services/content/import/csv.js');
  const rows = await csvReader.read({ name: 'words.csv', bytes: await fixture('words.csv') });
  assert.deepEqual(rows, [{ kind: 'word', doc: { vi: 'cà', en: 'eggplant' } }]);
  await assert.rejects(csvReader.read({ name: 'words.csv', bytes: Buffer.from([0xe0]) }), { code: 'invalid_utf8' });
  await assert.rejects(csvReader.read({ name: 'words.csv', bytes: Buffer.from('vi,en\na,b\n'.concat('a,b\n'.repeat(1000))) }), {
    code: 'too_many_rows',
  });
});

test('XLSX mẫu dùng được và chọn sheet theo loại', async () => {
  const { xlsxReader } = await import('../dist/services/content/import/xlsx.js');
  const { importTemplate } = await import('../dist/services/content/import/templates.js');
  const rows = await xlsxReader.read({ name: 'words.xlsx', bytes: await fixture('words.xlsx') });
  assert.deepEqual(rows.map(({ doc }) => doc.vi), ['cà', 'ổi', undefined]);
  const sample = await xlsxReader.read({ name: 'word.xlsx', bytes: await importTemplate('word', 'xlsx') });
  assert.equal(sample.length, 1);
  assert.equal(sample[0].doc.id, undefined);
  assert.equal(sample[0].doc.reviewed, undefined);
});

test('ZIP từ chối đường dẫn sai và dung lượng khai báo vượt trần', async () => {
  const { readZip } = await import('../dist/services/content/import/zip.js');
  await assert.rejects(readZip(await fixture('unsafe.zip')), { code: 'zip_unsafe_path' });
  const bytes = await fixture('assets.zip');
  const header = bytes.indexOf(Buffer.from('504b0102', 'hex'));
  bytes.writeUInt32LE(201 * 1024 ** 2, header + 24);
  await assert.rejects(readZip(bytes), { code: 'zip_limit' });
  bytes.writeUInt32LE(1, header + 24);
  await assert.rejects(readZip(bytes), { code: 'invalid_zip' });

  const tooMany = await fixture('assets.zip');
  const end = tooMany.lastIndexOf(Buffer.from('504b0506', 'hex'));
  tooMany.writeUInt16LE(2001, end + 8);
  tooMany.writeUInt16LE(2001, end + 10);
  await assert.rejects(readZip(tooMany), { code: 'zip_limit' });
});

test('ZIP báo tên tệp âm thanh sai loại', async () => {
  const { readZip } = await import('../dist/services/content/import/zip.js');
  const bytes = await fixture('assets.zip');
  const original = Buffer.from('audio/ca.wav');
  for (let offset = bytes.indexOf(original); offset >= 0; offset = bytes.indexOf(original, offset + original.length)) {
    bytes.write('audio/ca.mp3', offset);
  }
  await assert.rejects(readZip(bytes), { code: 'zip_file_type', detail: 'audio/ca.mp3' });
});
