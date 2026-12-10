/**
 * Ngân sách trang giới thiệu (spec dự án 7 mục 5.4). Chạy sau build: pnpm --filter @vietlearning/landing size
 * Vượt ngân sách => kiểm tra thất bại. Muốn nâng: ghi lý do trong commit và nhật ký.
 */
module.exports = [
  { name: 'Trang đầu vi: HTML + CSS + JS (gzip, không tính ảnh/font)', path: ['dist/index.html', 'dist/assets/*.css', 'dist/assets/*.js'], limit: '30 kB', gzip: true },
  { name: 'Trang đầu en: HTML + CSS + JS (gzip)', path: ['dist/en/index.html', 'dist/assets/*.css', 'dist/assets/*.js'], limit: '30 kB', gzip: true },
  // Nâng 80 -> 100 kB, rồi 100 -> 120 kB (Phi Hùng duyệt 09/12/2026): thêm Baloo 2 800 và 400 (chữ mảnh của hero) latin + vietnamese (~23 kB) cho tiêu đề theo bản bàn giao thiết kế.
  { name: 'Font Be Vietnam Pro 400 + 800 và Baloo 2 400 + 800, latin + vietnamese (woff2)', path: 'dist/assets/*.woff2', limit: '120 kB', gzip: false },
  { name: 'Nhân vật ba bưu thiếp (webp)', path: ['dist/img/cu-tit-lang.webp', 'dist/img/cu-tit-cho.webp', 'dist/img/cu-tit-ben.webp'], limit: '120 kB', gzip: false }
];
