import { basename, extname } from 'node:path';
import { validateAudioWav } from '../audio.js';
import { imageFileName, normalizeImage } from '../images.js';
import { CONTENT_LIMITS } from '../limits.js';
import { readArchive } from './archive.js';
import { csvReader } from './csv.js';
import { isRecord, jsonReader } from './json.js';
import { tableText } from './table.js';
import { ImportReadError, type RawRow } from './types.js';
import { xlsxReader } from './xlsx.js';

const dataReaders = { '.csv': csvReader, '.xlsx': xlsxReader, '.json': jsonReader };
const imageExtension = /\.(png|jpe?g|webp)$/i;

function entryLimit(name: string) {
  if (name.startsWith('images/')) {
    if (name.endsWith('/')) return 0;
    if (imageExtension.test(name)) return CONTENT_LIMITS.imageBytes;
  }
  if (name.startsWith('audio/')) {
    if (name.endsWith('/')) return 0;
    if (/\.wav$/i.test(name)) return CONTENT_LIMITS.audioBytes;
  }
  if (!name.includes('/') && Object.hasOwn(dataReaders, extname(name).toLowerCase())) return CONTENT_LIMITS.importFileBytes;
}

export async function readZip(bytes: Buffer) {
  const files = new Map<string, Buffer>();
  await readArchive(bytes, entryLimit, (name, data) => files.set(name, data));
  const tables = [...files].filter(([path]) => !path.includes('/'));
  if (tables.length !== 1) throw new ImportReadError('invalid_zip', 'ZIP cần đúng một tệp dữ liệu ở thư mục gốc.');
  const [[name, table]] = tables;
  const reader = dataReaders[extname(name).toLowerCase() as keyof typeof dataReaders];
  const rows = await reader.read({ name, bytes: table });
  files.delete(name);
  for (const [path, data] of files) {
    if (path.startsWith('images/')) {
      try {
        files.set(path, await normalizeImage(data));
      } catch {
        throw new ImportReadError('zip_invalid_image', path);
      }
    } else {
      try {
        validateAudioWav(data);
      } catch {
        throw new ImportReadError('zip_invalid_wav', path);
      }
    }
  }
  return { rows, files };
}

const normalize = (value: unknown) => typeof value === 'string' ? tableText(value) : value;

export function zipRows(rows: RawRow[], files: ReadonlyMap<string, Buffer>) {
  const images = new Map<number, string>();
  const audio = new Map<number, { path: string; dialect: unknown }>();
  const imageIds = new Map<string, string>();
  const generated: RawRow[] = [];
  const pathFor = (value: unknown, folder: string) => {
    if (typeof value !== 'string' || !value.trim()) return undefined;
    const name = tableText(value);
    const path = name.startsWith(folder) ? name : folder + name;
    return files.has(path) ? path : undefined;
  };
  // Mục tranh khai báo riêng có thể được tham chiếu bởi các dòng khác trong gói.
  rows.forEach(({ kind, doc }, index) => {
    if (normalize(kind) !== 'media' || !isRecord(doc)) return;
    const path = pathFor(doc.imageFile, 'images/');
    if (path) imageIds.set(path, typeof doc.id === 'string' && doc.id.trim() ? tableText(doc.id) : `new:${index + 1}`);
  });
  const input = rows.map((raw, index): RawRow => {
    if (!isRecord(raw.doc) || raw.issue) return raw;
    const kind = normalize(raw.kind);
    if (typeof kind !== 'string') return raw;
    const { imageFile: rawImage, audioFile: rawAudio, audioDialect, ...doc } = raw.doc;
    const imageFile = normalize(rawImage);
    const audioFile = normalize(rawAudio);
    const row = index + 1;
    const image = pathFor(imageFile, 'images/');
    const wav = pathFor(audioFile, 'audio/');
    const issue = (column: string, message: string): RawRow => ({
      kind, doc, issue: { code: 'invalid_value', column, message },
    });
    if (imageFile !== undefined && imageFile !== '' && (!image || !['word', 'syllable', 'media'].includes(kind))) {
      return issue('imageFile', 'Tệp tranh phải nằm trong thư mục images/ và thuộc mục từ, tiếng hoặc tranh.');
    }
    if (audioFile !== undefined && audioFile !== '' && (!wav || !['word', 'syllable', 'sentence'].includes(kind))) {
      return issue('audioFile', 'Tệp WAV phải nằm trong thư mục audio/ và thuộc mục từ, tiếng hoặc câu.');
    }
    if (audioDialect && !wav) return issue('audioDialect', 'Cần chỉ định tệp WAV cho phương ngữ này.');
    if (wav) audio.set(row, { path: wav, dialect: normalize(audioDialect) || 'north' });
    if (image && kind === 'media') {
      images.set(row, image);
      Object.assign(doc, { kind: 'image', source: 'other', file: imageFileName(files.get(image)!, 'webp') });
    } else if (image) {
      let id = imageIds.get(image);
      if (!id) {
        const newRow = rows.length + generated.length + 1;
        if (newRow > CONTENT_LIMITS.importItems) throw new ImportReadError('too_many_rows');
        const name = basename(image, extname(image));
        const altVi = doc.vi || doc.text || name;
        generated.push({ kind: 'media', doc: {
          kind: 'image', source: 'other', altVi, altEn: doc.en || altVi, file: imageFileName(files.get(image)!, 'webp'),
        } });
        images.set(newRow, image);
        id = `new:${newRow}`;
        imageIds.set(image, id);
      }
      doc.image = id;
    }
    return { kind, doc };
  });
  return { rows: [...input, ...generated], images, audio };
}

