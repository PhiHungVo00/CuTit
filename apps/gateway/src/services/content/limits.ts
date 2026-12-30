import { sql } from 'drizzle-orm';
import type { Tx } from '../admin/audit.js';
import type { BlobStore } from '../blob/BlobStore.js';

/** Giới hạn của quản trị soạn bài (một nơi, để route và test cùng dùng). */
const MB = 1024 * 1024;

export const CONTENT_LIMITS = {
  /** tệp nhập (bảng tính, CSV, JSON, docx, pdf) */
  importFileBytes: 20 * MB,
  importPendingPerEditor: 5,
  importPendingTotal: 25,
  /** tệp zip nhập */
  zipBytes: 100 * MB,
  /** zip: tổng dung lượng sau giải nén và số tệp */
  zipExtractedBytes: 200 * MB,
  zipFiles: 2_000,
  /** xlsx: tổng sau giải nén. ExcelJS giữ cả bảng trong bộ nhớ (gấp nhiều lần), 1.000 dòng chỉ cần vài MB */
  xlsxExtractedBytes: 50 * MB,
  /** pdf: quá số trang này thì chắc chắn vượt trần chữ gửi AI, từ chối trước khi trích */
  pdfPages: 500,
  /** chữ trích ra mỗi lần gửi AI */
  aiTextChars: 50_000,
  /** số phần gửi AI tối đa mỗi tài liệu (mỗi phần là một lượt gọi AI tính vào hạn mức chung) */
  aiChunks: 6,
  /** Trần thời gian xử lý một đoạn AI, dùng chung cho cấu hình và gia hạn khóa tác vụ. */
  aiChunkMaxMs: 300_000,
  /** số mục mỗi lần nhập */
  importItems: 1_000,
  /** ảnh tải lên */
  imageBytes: 5 * MB,
  imagePixels: 40_000_000,
  /** âm thanh tải lên */
  audioBytes: 5 * MB,
  audioSeconds: 15
} as const;

/** Khóa chung cho các luồng ghi tệp nội dung có kiểm dung lượng. */
export async function lockContentStorage(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('content-storage', 0))`);
}

export async function contentBytesRemaining(blob: BlobStore, capBytes: number): Promise<number> {
  return Math.max(0, Math.floor(capBytes - await blob.totalBytes('content/', { fresh: true })));
}
