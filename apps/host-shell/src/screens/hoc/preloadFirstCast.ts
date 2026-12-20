import { CU_CAST } from '@vietlearning/ui/cu-icon';

/**
 * Người mới mở màn Học: hình Bà Năm ở chương đầu là phần tử lớn nhất (LCP). Trước đây trình duyệt chỉ thấy
 * thẻ <img> sau khi tải xong chunk lộ trình + dữ liệu khóa học rồi vẽ PathHome, nên hình đứng cuối chuỗi tải.
 * Gọi hàm này ngay khi gói đầu chạy để hình tải song song với các chunk đó. Cùng URL với thẻ <img> của
 * PathHome (CU_CAST.elder, không crossorigin) nên trình duyệt dùng lại đúng phản hồi đã tải.
 * Người đã học thì bản đồ có thể đang ở chương khác (hình Mai hoặc tải lười), nên không tải trước.
 * Trả về true khi đã thêm thẻ preload.
 */
export function preloadFirstCast(doc: Document = document, storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  if (doc.location?.pathname !== '/') return false;
  try {
    const saved = JSON.parse(storage.getItem('becutit.progress') || '{}').state;
    if (saved && (Object.keys(saved.lessons || {}).length || Object.keys(saved.testedOut || {}).length)) return false;
  } catch {
    return false; // Bản lưu hỏng: để PathHome tự xử lý, hình vẫn tải khi vẽ.
  }
  const link = doc.createElement('link');
  link.rel = 'preload';
  link.setAttribute('as', 'image');
  link.href = CU_CAST.elder;
  link.setAttribute('fetchpriority', 'high');
  doc.head.appendChild(link);
  return true;
}
