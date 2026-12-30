# Gộp hướng dẫn chiếu sáng, tìm bạn và Hồ sơ React Native

- Phiên Codex, nhánh `claude/project-thread-3b1b7e-gop`.
- Hoàn tất merge `origin/main` có PR #618 (`fed68759`), sau đó gộp `claude/project-thread-3b1b7e-tim` (`433a2112`) và `claude/project-thread-3b1b7e-c-ui` (`ba82857b`). Hai nhánh sau gộp tự động.
- Giải bốn xung đột trong `App.tsx`, `HelpPages.tsx`, `PracticeScreen.tsx` và `HomeScreen.tsx`. Giữ tham số mở kịch bản/cuộc trò chuyện cùng cờ xem lại hướng dẫn, giữ giao diện màn Học và gắn các đích chiếu sáng.
- Giữ các mục tra cứu có thể mở rộng trong Hướng dẫn, đồng thời giữ danh sách “Xem lại trên màn” của PR #618.
- `emulator-smoke.mjs` đóng hướng dẫn bằng nút `tour-skip` cả khi tìm theo nhãn hoặc cuộn. `call-smoke.mjs` dùng cùng một cây UI trong mỗi lượt tìm, kiểm tọa độ nút bỏ qua và giữ một lần đặt cờ đã xem phía web.

## Kiểm tra

- `npm ci`, `npx tsc --noEmit -p .` và `node --check` cho cả hai script smoke đều đạt.
- Lượt Jest đầu phát hiện mục tra cứu bài học bị ẩn và một ca chiếu sáng quá thời gian. Sau khi khôi phục phần tra cứu, chạy lại toàn bộ `npx jest --maxWorkers=2` đạt 76/76 bộ, 819 ca đạt, 5 ca cần Gateway thử tự skip.
- Với Gateway thử cô lập trên loopback và PGlite trong RAM, ca chiếu sáng lại quá thời gian ở lượt đầu. Trong `learnerSpotlight.test.tsx`, giữ lịch xử lý thật của React và bỏ các lượt xả hàng đợi thừa sau `act`. Giữ nguyên mọi assertion và giới hạn thời gian. Lượt cuối chạy lại TypeScript và toàn bộ Jest, đạt 76/76 bộ và 824/824 ca, không skip.
- Bundle Android `--dev false` xuất vào `%TEMP%`, đạt với tệp 3.893.480 byte.
- `gradlew.bat :app:assembleDebug -PgatewayUrl=http://10.0.2.2:4030` đạt trong 6 phút 48 giây. APK có bundle nhúng, thư viện cho `arm64-v8a` và `x86_64`. URL trong `BuildConfig` khớp tham số.
- Chưa chạy smoke trên thiết bị hay máy ảo, chưa dùng ADB, chưa push.
