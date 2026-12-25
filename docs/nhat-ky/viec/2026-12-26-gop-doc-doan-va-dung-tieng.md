# Gộp PR 395 và dựng tiếng cho đoạn đọc u0d–u0g (26/12/2026)

## Đã làm
- Gộp PR 395 (commit `c2069b0b`) sau khi chủ dự án duyệt nâng trần gói khóa A1 lên 23,2 kB. CI trên đầu nhánh xanh (`verify`, `performance`, E2E).
- Workflow Phát hành chạy sau các lần gộp sau đó; web và APK đang ở bản 1.0.46, đã gồm PR 395.
- Dựng tiếng 3 miền cho gói u0d–u0g bằng VieNeu-TTS local, vào `~/.becutit/am-thanh-doc-doan` (bản chép từ `am-thanh-tinh-huong`, thư mục cũ giữ nguyên). Không commit âm thanh.

## Kết quả (đạt / tổng, sau lượt cuối)
| Gói | Bắc | Trung | Nam |
|---|---|---|---|
| u0d | 71/74 | 73/74 | 71/74 |
| u0e | 85/86 | 85/86 | 84/86 |
| u0f | 55/56 | 53/56 | 55/56 |
| u0g | 29/30 | 27/30 | 30/30 |

- Mỗi gói đã chạy 3 lượt. Câu bị loại thì app đọc bằng giọng của máy.
- Máy chủ đọc local bị tắt giữa chừng làm lượt đầu của u0d, u0e dừng; bật lại rồi chạy tiếp, sau đó đã tắt máy chủ do phiên này bật.

## Chưa làm
- Chưa phát hành kho bài. Máy chủ thử đang ở bản 9, chưa có đoạn đọc; người dùng có mạng chưa thấy đoạn đọc. Khi phát hành phải dựng trên bản mới nhất, giữ `audioMap` của bản đó và chép tiếng mới lên máy chủ.
- Chưa cập nhật Gateway. Chưa nghe bằng tai, chưa thử trên máy thật.
- Chính tả và tô chữ (kế hoạch ở PR 391).

## Câu trong đoạn đọc có tiếng dựng sẵn (đạt / số câu của đoạn)
| Đoạn | Bắc | Trung | Nam |
|---|---|---|---|
| Bé Na và mèo (u0d) | 1/4 | 3/4 | 1/4 |
| Đi chợ (u0e) | 3/4 | 3/4 | 2/4 |
| Vườn của bà (u0f) | 3/4 | 1/4 | 3/4 |
| Về quê (u0g) | 3/4 | 1/4 | 4/4 |

Tổng 28/48 câu. Không hạ ngưỡng duyệt. Số trên tính câu kể, chưa tính câu hỏi.
