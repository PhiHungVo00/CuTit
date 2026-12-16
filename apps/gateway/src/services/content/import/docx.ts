import { CONTENT_LIMITS } from '../limits.js';
import { readArchive } from './archive.js';
import { ImportReadError } from './types.js';

/**
 * Trích chữ thuần từ `.docx` bằng `mammoth` (BSD-2-Clause). Trước khi giao cho mammoth, đọc thử
 * gói zip bằng bộ đọc có giới hạn của Task 13 (đường dẫn an toàn, ≤ 2 000 tệp, mỗi tệp ≤ 20 MB,
 * tổng giải nén ≤ 200 MB) để tệp nén "bom" không làm cạn bộ nhớ Gateway.
 */
export async function extractDocx(bytes: Buffer): Promise<string> {
  try {
    await readArchive(bytes, (name) => name.endsWith('/') ? 0 : CONTENT_LIMITS.importFileBytes);
  } catch (err) {
    if (err instanceof ImportReadError && err.code === 'zip_limit') throw err;
    throw new ImportReadError('invalid_docx');
  }
  try {
    const { default: mammoth } = await import('mammoth');
    const { value } = await mammoth.extractRawText({ buffer: bytes });
    return value;
  } catch {
    throw new ImportReadError('invalid_docx');
  }
}
