# Thiết kế bản thử: gọi Cu Tít trực tiếp bằng Gemini 4 Live

Ngày 23/12/2026. Trạng thái: đã viết mã, mặc định TẮT. Chưa thử trên điện thoại thật, chưa bật ở máy chủ nào.

## Mục tiêu
Cu Tít trả lời sau khoảng 1,1 giây (đo thật) thay vì khoảng 4,2 giây, nói chen được, và trong gọi video thấy camera mỗi giây. Cách gọi hiện tại giữ nguyên làm dự phòng. Mặc định TẮT.

## Cách nối
1. App xin `POST /v1/live/session` (contract mới, cần đăng nhập, đồng ý Live và còn hạn mức).
2. Gateway xin Google một khóa tạm: dùng 1 lần, phải nối trong 60 giây, hết hạn khi hết thời lượng gọi. Model, giọng, lời nhắc hệ thống và phần chép lời bị khóa ngay trong khóa tạm.
3. App nối WebSocket thẳng tới Google bằng khóa tạm. Khóa API không rời Gateway.

Phương án dự phòng nếu WebView không nối được: Gateway chuyển tiếp WebSocket. Tốn băng thông máy chủ và thêm trễ nên không chọn trước.

## Hạn mức
| Mục | Đề xuất |
|---|---|
| Bật/tắt | `LIVE_CALL_ENABLED=false`; model ở `LIVE_MODEL` |
| Một cuộc | tối đa 5 phút, chặn bằng hạn của khóa tạm |
| Một người | 20 phút/ngày |
| Số cuộc một người | 12 cuộc/ngày |
| Cả app | 120 phút/ngày |

Các số là biến cấu hình. Gateway giữ trước 5 phút khi cấp khóa, rồi trả lại phần không dùng khi app báo kết thúc hoặc khi mất nhịp báo (tính tới nhịp cuối, không ít hơn thời gian kể từ nhịp đó). App báo sai cũng không dùng được quá 5 phút đã giữ, vì khóa tạm hết hạn. Âm thanh kèm hình giới hạn 2 phút nếu không nén ngữ cảnh, nên bật nén và nối lại phiên.

## Khi lỗi
Không xin được khóa, không nối được trong 4 giây, mất kết nối mà nối lại 1 lần không được, hết hạn mức: chuyển sang cách gọi hiện tại ngay trong cùng màn, giữ phụ đề và số lượt, báo một dòng ngắn.

## Trong cuộc gọi
- Lời nhắc dùng lại luật xưng hô, trình độ, miền; câu ngắn, dễ; không bịa giá hay sự kiện; không có hình thì không nói là nhìn thấy (lượt thử đã gặp lỗi này).
- Phụ đề lấy từ bản chép lời hai chiều. Người học nói chen thì dừng phát ngay.
- Từ mới và tổng kết: lúc gác máy, gửi phụ đề về Gateway một lần để rút từ mới.
- Gác máy, rời màn, app chạy nền: tắt micro, camera, WebSocket, âm thanh.
- Mã Live nằm trong gói tải riêng, có trần dung lượng riêng.

## Đồng ý và quyền riêng tư
Khóa đồng ý mới `live` (giọng nói) và `liveVideo` (hình), máy chủ kiểm cả hai trước khi mở phiên, không suy ra từ đồng ý giọng nói cũ. Nói rõ: giọng nói, và trong gọi video một hình camera mỗi giây, đi thẳng tới Google; ở gói miễn phí Google có thể dùng để cải thiện sản phẩm và người kiểm duyệt có thể xem. Từ chối thì dùng cách gọi hiện tại. Cập nhật trang quyền riêng tư vi/en. Chữ và màn hình đều có ảnh 390 px và máy tính để chủ dự án duyệt trước khi gộp.

## Đã thử thật và chưa thử
| Việc | Kết quả |
|---|---|
| Khóa tạm nối được, dùng lại lần 2 bị từ chối | Đạt (Node trên máy) |
| App gửi lời nhắc, công cụ, giọng hoặc tên model khác | Đều bị bỏ qua; khóa không ràng buộc (đối chứng) thì làm theo |
| Khóa hết hạn giữa cuộc | Google đóng kết nối đúng giờ (mã 1011) |
| Âm thanh kèm hình mỗi giây, 235 giây | Đạt, trả lời đủ 11 lượt |
| Ngắt ở giây 170 rồi nối lại bằng handle, cùng khóa | Đạt |
| Gọi video thật trong Chromium, tiếng mẫu tổng hợp | Đạt: nghe đúng 4 câu, nhận ra hình tròn xanh |
| Gọi thoại thật trong Chromium, tiếng mẫu tổng hợp | Đạt: nghe đúng 3 câu, không nói là nhìn thấy khi không có hình |
| Android: nối, phát tiếng, khử vọng, micro | Để thử trên điện thoại của chủ dự án, làm sau cùng |
| Chặn nguồn (CSP) | Mã app học không đặt CSP; chưa kiểm header của máy chủ thử |

## Thứ tự làm (bước 1 đến 3 đã xong)
1. Contract + Gateway (cấp khóa, hạn mức, đồng ý bản Live ở máy chủ, không ghi khóa vào log), có test.
2. Client Live trong gói riêng, chuyển về cách cũ khi lỗi.
3. Màn hình, chữ đồng ý, ảnh chờ duyệt.
4. Thử trên điện thoại thật trước khi bật.
