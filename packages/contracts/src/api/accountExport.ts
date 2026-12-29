import { z } from 'zod';
import { IsoDateTimeSchema } from './wire-formats.js';

/** `GET /v1/me/export` — toàn bộ dữ liệu máy chủ giữ về CHÍNH người đang đăng nhập (S4.1). Tệp JSON, tải một lần. */
export const ACCOUNT_EXPORT_PATH = '/me/export';
export const ACCOUNT_EXPORT_FORMAT = 'becutit-account-export';
export const ACCOUNT_EXPORT_VERSION = 1;
/** Số lần tải tối đa mỗi giờ cho một tài khoản */
export const ACCOUNT_EXPORT_PER_HOUR = 5;

const Rows = z.array(z.record(z.string(), z.unknown()));
export const AccountExportSchema = z.object({
  format: z.literal(ACCOUNT_EXPORT_FORMAT),
  version: z.literal(ACCOUNT_EXPORT_VERSION),
  exportedAt: IsoDateTimeSchema,
  /** Giải thích cho người đọc tệp: có gì, không có gì */
  about: z.object({ vi: z.string(), en: z.string() }),
  account: z.record(z.string(), z.unknown()),
  /** tên bảng dữ liệu => các dòng của người này (đã bỏ khóa bí mật và danh tính người khác) */
  data: z.record(z.string(), Rows)
});
export type AccountExport = z.infer<typeof AccountExportSchema>;
