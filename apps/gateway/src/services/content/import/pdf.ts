import { CONTENT_LIMITS } from '../limits.js';
import { ImportReadError } from './types.js';

/** Trích chữ thuần từ `.pdf` bằng `unpdf` (MIT, gói pdf.js chạy được trên Node, không cần canvas). */
export async function extractPdf(bytes: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
    try {
      if (pdf.numPages > CONTENT_LIMITS.pdfPages) throw new ImportReadError('text_too_long');
      const { text } = await extractText(pdf, { mergePages: false });
      return text.join('\n\n');
    } finally {
      await pdf.loadingTask.destroy().catch(() => undefined);
    }
  } catch (err) {
    if (err instanceof ImportReadError) throw err;
    throw new ImportReadError('invalid_pdf');
  }
}
