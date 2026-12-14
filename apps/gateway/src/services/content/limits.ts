/** Giới hạn của quản trị soạn bài (một nơi, để route và test cùng dùng). */
const MB = 1024 * 1024;

export const CONTENT_LIMITS = {
  /** tệp nhập (bảng tính, CSV, JSON, docx, pdf) */
  importFileBytes: 20 * MB,
  /** tệp zip nhập */
  zipBytes: 100 * MB,
  /** zip: tổng dung lượng sau giải nén và số tệp */
  zipExtractedBytes: 200 * MB,
  zipFiles: 2_000,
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
