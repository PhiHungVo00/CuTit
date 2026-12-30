import type { Readable } from 'node:stream';
import type { Entry, ZipFile } from 'yauzl';
import { CONTENT_LIMITS } from '../limits.js';
import { ImportReadError } from './types.js';

export async function readArchive(bytes: Buffer, entryLimit: (name: string) => number | undefined,
  consume?: (name: string, bytes: Buffer) => void,
  totalLimit: number = CONTENT_LIMITS.zipExtractedBytes
) {
  const { default: yauzl } = await import('yauzl');
  let archive: ZipFile | undefined;
  try {
    const zip = archive = await new Promise<ZipFile>((resolve, reject) => {
      // Đếm trực tiếp dữ liệu giải nén để kiểm cả kích thước khai báo lẫn trần của gói.
      yauzl.fromBuffer(bytes, { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: false },
        (err, file) => err ? reject(err) : resolve(file));
    });
    if (zip.entryCount > CONTENT_LIMITS.zipFiles) throw new ImportReadError('zip_limit');
    let extracted = 0;
    const seen = new Set<string>();
    // fromBuffer không mở tệp; mỗi lần đọc chỉ giữ một luồng giải nén.
    let fileError: Error | undefined;
    zip.on('error', (err: Error) => { fileError = err; });
    for (let index = 0; index < zip.entryCount; index++) {
      const entry = await new Promise<Entry>((resolve, reject) => {
        const error = (err: Error) => { zip.removeListener('entry', receive); reject(err); };
        const receive = (item: Entry) => { zip.removeListener('error', error); resolve(item); };
        zip.once('error', error);
        zip.once('entry', receive);
        zip.readEntry();
      });
      const name = entry.fileName.normalize('NFC');
      const directory = name.endsWith('/');
      const key = directory ? name.slice(0, -1) : name;
      const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (/[\\:\u0000-\u001f]/u.test(name) || name.includes('..') || key.split('/').some((part) =>
        !part || part === '.') || (mode && mode !== (directory ? 0x4000 : 0x8000))) {
        throw new ImportReadError('zip_unsafe_path', name);
      }
      if (seen.has(key)) throw new ImportReadError('invalid_zip', name);
      seen.add(key);
      if (entry.uncompressedSize > totalLimit - extracted) throw new ImportReadError('zip_limit', name);
      const max = entryLimit(name);
      if (max === undefined) throw new ImportReadError('zip_file_type', name);
      if (entry.uncompressedSize > max) throw new ImportReadError('zip_limit', name);
      if (fileError) throw fileError;
      if (directory) continue;
      const stream = await new Promise<Readable>((resolve, reject) => {
        zip.openReadStream(entry, (err, data) => err ? reject(err) : resolve(data));
      });
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of stream as AsyncIterable<Buffer>) {
        size += chunk.length;
        extracted += chunk.length;
        if (size > max || extracted > totalLimit) throw new ImportReadError('zip_limit', name);
        if (size > entry.uncompressedSize) throw new ImportReadError('invalid_zip', name);
        if (consume) chunks.push(chunk);
      }
      if (size !== entry.uncompressedSize) throw new ImportReadError('invalid_zip', name);
      if (fileError) throw fileError;
      consume?.(name, Buffer.concat(chunks, size));
    }
  } catch (err) {
    if (err instanceof ImportReadError) throw err;
    if (err instanceof Error && /relative path|absolute path|invalid characters in fileName/i.test(err.message)) {
      throw new ImportReadError('zip_unsafe_path');
    }
    throw new ImportReadError('invalid_zip');
  } finally {
    archive?.close();
  }
}
