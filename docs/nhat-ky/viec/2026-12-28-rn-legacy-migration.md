# Chuyển kho Capacitor Android sang RN (28/12/2026)

Nền #413 4303f108 + owner fence 921c53a6 + merge guard a1abde96. Phạm vi JS riêng, không sửa Gradle/native bridge/production, không mở tài khoản thật.

## Những gì chuyển thật
- Native bridge trả đúng chủ từ Preferences/WebView HTTPS localhost, không đưa refresh/recovery credential qua JS. Chỉ nhận allowlist. Learner v4, progress v0/1, device v0/1, sync đúng chủ rõ ràng không đang đổi/gộp/đăng xuất.
- Giữ XP từng ngày, giây học, SM-2, attempts (legacy không có itemRef, dùng đúng nhãn skill như snapshot RN), bài/level/times, badges/seen/knownAt/toneWeek, mục tiêu, đóng băng, tone gym theo ngày, lịch nhắc, UI/voice/device settings, bài đếm theo ngày và ba bit quest. Nếu không có bản đếm lịch sử, không suy ra số từ lastAt/times.
- Đồng bộ giữ nguyên clientEventId/thời điểm/payload/hàng đợi đã xác thực contract + shadow, không tự tạo XP, event grant/revoke. Consent chưa xác nhận phiên bản thật được giữ false ở RN tới server pull hợp lệ; payload pending grant/revoke vẫn nguyên. Auth-only chỉ đúng chủ + replacePending để kéo server, không viết tiến độ giả.
- Bài dở không có proof chỉ khi fingerprint/seed/queue đúng nội dung bundled RN và còn hạn; giữ bản nguồn nguyên trong archive riêng đúng owner. Bài có proof chưa hoàn tất hoặc fingerprint không khớp phải xử lý thật trước cutover. Hết hạn theo quy tắc legacy thì không hiện bài dở, vẫn lưu nguồn. Có thể cần xử lý nếu bản nội dung RN tải sau làm invalid draft theo quy tắc RN.
- Không tự gán lịch sử chat cũ vô chủ, không bỏ tin/tệp pending (bridge gate), không bỏ bản nháp góp ý; các tình huống này chặn trước khi ghi. Schema learner cũ 0–3, nguồn/chủ không rõ, dữ liệu hỏng hoặc quá lớn, chuyển tài khoản dở, đích RN có sẵn đều dừng. Cần hoàn tất/recovery qua phiên bản legacy tương thích đã xác minh TRƯỚC khi nâng cấp; nếu đang ở gate, không gỡ/cài xuống bản cũ hoặc xóa dữ liệu. Owner-bound archive giữ metadata/tour/device/consent/nguồn draft tùy chọn. Source WebView vẫn giữ nguyên. Native/JS cleanup owner-proven sau khi hoàn tất là phạm vi riêng.
- Không gộp tài khoản từ dữ liệu unowned; không chép cache/audio/service worker hoặc avatar server vào kho học. Server cùng owner cung cấp dữ liệu đã đồng bộ.

## Cổng trước App
Entry chỉ gọi require App sau kết quả native none thật hoặc commit đầy đủ. Kiểm tất cả đích/prior RN auth/key và bản journal; SHA256 canonical nguồn + byte hash đích, staged -> ghi/đọc lại -> verified -> đọc lại nguồn -> native stageAuth -> đọc lại đích -> native complete -> JS complete. Retry giữ mappedAt/digest và không overwrite dữ liệu khác/đổi chủ. Sau complete không nhập lại nếu người dùng đã học/đăng xuất. Nếu native COMPLETE xảy ra trước JS commit, reverify đích trước mở.
Cần tích hợp native completed ownerId vào kiểm native/JS journal trước phát hành để chặn mixed journal. Bridge native fixture/cleanup là patch riêng; đây không phải kết luận đã chạy update máy thật.

## Kiểm chứng
- RN typecheck pass; mapper/gate 25 unit/integration fixture pass (source/owner mismatch, chặn unsupported, interruption native/JS, exact App entry không nạp sớm, plain compatible draft).
- Test dự án thêm real Gateway loopback: synthetic guest XP15 + hai event pending XP10/attempt gửi lần đầu rồi giả định ACK mất. Map exact queue, gửi lại đúng hai UUID -> accepted rỗng, 2 duplicates, XP25, 1 attempt. Không dùng tài khoản/DB/AI thật.
- Full RN Jest với Gateway localhost PGlite RAM, provider fixture cô lập, healthz/db HTTP200: 35/35 suites, 370/370 tests, không skip.
- Chưa push/gộp hoặc cài app thật; cần fixture Android thực cùng ID/chữ ký test tách biệt và review tổng hợp consent/lessons/social/release. Không khẳng định chuyển mọi đời cũ/chưa đủ recovery.


## Bổ sung khớp hai journal
- Native patch b675a8c19ada291e613d2fc3d3c4cb3988beb9a8 trả ownerId bất biến khi COMPLETE (không phải chủ phiên hiện tại), không đọc credential. JS chỉ mở App nếu ownerId hoàn tất native === ownerId journal JS; lệch thì giữ nguyên đích/nguồn và chặn, không reimport. Same owner tiếp tục sau logout/đổi phiên.
- Regression mismatch/native COMPLETE đúng chủ pass. RN typecheck pass, full isolated Gateway DB200 35/35 suites 371/371 tests không skip. Cần tích hợp exact native patch và actual Android migration fixture, không push/install thật.

## Quyết định mới: giữ nguyên dữ liệu vô chủ, cho chủ đã xác minh mở App
- Người dùng duyệt rõ giữ nguyên cache chat và bản nháp góp ý vô chủ, không tự gán/chuyển/hiện/gửi. Thay thế quy tắc chặn chỉ vì có hai loại cache này: chỉ nhận cờ có dữ liệu do native kiểm ra, không nhận nội dung bản nháp/chat. Nếu auth/sync không chứng minh đúng chủ, auth-only có cache vô chủ, chuyển tài khoản dở hoặc dữ liệu không hợp lệ thì vẫn chặn.
- Journal nguồn/đích và cờ giữ nguyên khớp native completed owner/cờ; một thông báo trung thực trước App, người dùng đọc rồi mở ứng dụng. Không lấy lại dữ liệu này từ nguồn cũ; chỉ dữ liệu server của phiên thật được tải. Nguồn cũ không bị ghi/xóa. Không coi là dữ liệu đã nhập.
- Hàng đợi social chủ xác minh nhưng chưa phục hồi đầy đủ vẫn chặn đến khi có giao dịch media/metadata thật; đếm dữ liệu social vô chủ, không xuất nội dung, thuộc patch riêng. Không auto-send hoặc gửi lại bản nháp góp ý.
- RN typecheck pass; actual Gateway localhost PGlite RAM, healthz/db HTTP200, 36/36 suites 377/377 tests, không skip. Tình huống chỉ giữ cache, không nhập nội dung, sai cờ/chủ và auth-only chứng minh fail-closed. Chưa push/gộp/cài máy thật; native fixture đợi hợp nhất.

## Hàng đợi social đúng chủ: phục hồi thật, không tự gửi
- Dùng đúng pure helper của patch social 88ae6148… nhận duy nhất envelope native version1 đúng ownerId và storeKey items:<ownerId>, không có trường lạ/rows vô chủ. Giữ nguyên UUID clientMsgId/cid/body/metadata/thời gian/attempts/attachmentId và mediaRef native đã stage. Chuyển trạng thái phục hồi thành yêu cầu người dùng kiểm tra/nhấn gửi lại, không tự gửi hoặc tự tạo hội thoại. Owned row thiếu file/chứng cứ/sai schema hoặc unknown count > 0 chặn cả giao dịch.
- Ledger riêng đúng UUID chủ, đọc/ghi kiểm SHA trước stageAuth; sau stageAuth native resolve từng media đúng owner/cid/client ID/ref/SHA/size/type và so file metadata trước complete, không lưu path hoặc xuất file. Khi native COMPLETE trước JS commit, đọc kiểm ledger/media lại. Gián đoạn chỉ retry đúng source/target digest, không ghi đè đích khác hoặc reimport sau complete. Không đọc dữ liệu tài khoản khác.
- Dữ liệu hàng đợi chưa xác minh vô chủ chỉ lưu metadata SỐ BẢN GHI nguồn (không suy diễn số tin nhắn) theo duyệt người dùng; thông báo giữ nguyên và không tự gửi, cờ số lượng native COMPLETE bất biến phải khớp JS journal. Original IDB/localStorage giữ nguyên, không xuất nội dung vô chủ; auth-only có dữ liệu này vẫn chặn.
- Typecheck pass. 9 hồi quy mới về owner/ledger/media/retry/complete/count/no overwrite; mapper focused 39/39 + 1 Gateway thật trong full. Full Jest isolated PGlite RAM /healthz/db HTTP200, 38/38 suites, 403/403 tests, không skip. Native Android fixture actual khác biệt (owner media checksum/source intact) đang tích hợp; chưa push/gộp/cài thật.
