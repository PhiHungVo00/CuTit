/** Giữ nguyên nội dung một ô trong bảng tổng kết Markdown, không làm gãy cột/dòng. */
export function escapeCell(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r\n?|\n/g, ' ');
}
