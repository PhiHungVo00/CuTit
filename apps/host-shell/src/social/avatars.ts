/** Một chỗ nạp lười duy nhất cho mô-đun ảnh đại diện: mỗi `import()` riêng làm gói mở Tin nhắn nặng thêm một danh sách phụ thuộc. */
export const avatars = () => import('@vietlearning/api-client/avatar');
