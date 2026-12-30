/** Hermes cung cấp đồng hồ monotonic cho bộ chấm thanh dùng chung. */
interface Performance {
  now(): number;
}
declare var performance: Performance;
