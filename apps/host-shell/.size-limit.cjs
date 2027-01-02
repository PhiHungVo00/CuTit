/**
 * Ngân sách kích thước bundle (gzip) cho app mobile. Chạy: pnpm --filter @vietlearning/host-shell size
 * Mức đặt = kích thước đo ngày 2026-11-15 + ~10-15% dư. Vượt ngân sách => kiểm tra thất bại (chặn hồi quy).
 * Muốn nâng ngân sách: ghi lý do trong commit và nhật ký docs/NHAT_KY_CHUYEN_DOI_MOBILE.md.
 */
const fs = require('node:fs');
const path = require('node:path');

const hasChunk = (prefix) => {
  const dir = path.join(__dirname, 'dist/assets');
  return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.startsWith(prefix) && f.endsWith('.js'));
};

/** Mọi chunk phải tải để chạy `entry-*.js` (đi theo import TĨNH trong bản build); chưa build thì trả mẫu của entry. */
function staticClosure(entry) {
  const dir = path.join(__dirname, 'dist/assets');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const seen = new Set();
  const visit = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    // `from"./x.js"` và `import"./x.js"`; import() động có dấu ngoặc nên không khớp
    for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) visit(m[1]);
  };
  files.filter((f) => f.startsWith(`${entry}-`) && f.endsWith('.js')).forEach(visit);
  return [...seen];
}

/** Phần tải thêm khi mở màn `entry` lần đầu: bỏ những gì gói đầu đã tải */
function openCost(entry) {
  const initial = new Set([...staticClosure('app'), ...staticClosure('react')]);
  const extra = staticClosure(entry).filter((f) => !initial.has(f));
  return extra.length ? extra.map((f) => `dist/assets/${f}`) : [`dist/assets/${entry}-*.js`];
}

module.exports = [
  {
    name: 'Tải ban đầu: JS khung app + React (mọi người dùng đều tải)',
    path: ['dist/assets/app-*.js', 'dist/assets/react-*.js'],
    // 68 → 68.5 kB (GĐ0, 2026-11-18): getToken/onUnauthorized + gửi lại khi 401 + map chunk tài khoản lười
    // (~0.1–0.3 kB). Phiên khách, Zod, hàng đợi đồng bộ đều nằm ở chunk lười `bootstrap`/`sync`.
    // 68.5 → 64.5 kB (R10, 2026-11-18): đo 68.49 → 64.12 kB. @capacitor/core ra khỏi gói đầu (nhận biết nền tảng
    // bằng native/platform.ts) và client api-client (request/SSE/lỗi) thành chunk lười; gói đầu chỉ giữ
    // `@vietlearning/api-client/config`. Dư ~0.4 kB. Đo lại theo module: pnpm --filter @vietlearning/host-shell analyze
    // 64.5 → 67.5 kB (dự án 1 đợt 2, 2026-11-20; trần tối đa spec mục 8.1): thanh 4 tab + bản đồ route (navMap),
    // deviceSettings + ràng buộc giao diện/nhạc, bộ icon (paths), bong bóng Cu Tít (khung), chuyển cảnh. Đã giữ ngoài gói đầu:
    // điều phối âm thanh (nạp lười ở lần chạm đầu), CuTit/ListRow ở chunk riêng, "Tra cứu" của tab Học (lazy);
    // thêm "sideEffects": false cho @vietlearning/ui để Rollup bỏ phần không dùng.
    // 67.5 → 73.4 kB (chủ dự án chốt 25/12/2026, issue #400): react-router 7 (vá lỗi bảo mật) lớn hơn bản 6.
    // 30/12/2026 (chủ dự án cho tự duyệt, PR 612 hướng dẫn chiếu sáng trên từng màn): 73.4 → 73.8 kB (bật mọi cờ đo 73.7).
    // Đo 67.34 → 73.15 kB, đã dùng bản production của router.
    limit: '73.8 kB', gzip: true
  },
  // 7.5 → 7.8 kB (GĐ2, 2026-11-18): lớp Tailwind mới của nói lại câu / phòng tập thanh / thẻ miền (+13 B lúc đo)
  // 7.8 → 8.1 kB (dự án 1 đợt 1, 2026-11-20): token Cu Tít sáng/tối, bán kính/bóng/thời lượng chuyển động,
  // CSS của CuTit (chuyển động theo trạng thái). Đo sau gộp: 7.83 kB; chừa ~0.3 kB cho đợt 2 (thanh tab, bong bóng).
  // 8.1 → 8.4 kB (dự án 1 đợt 2, 2026-11-20): bong bóng Cu Tít + lời giới thiệu, thanh đổi chế độ màn Cu Tít, danh sách hàng,
  // chuyển cảnh/fade và luật giảm chuyển động (đo 8.35 kB)
  // 8.4 → 8.7 kB (P0-1 soi FE, 2026-11-21): cutit.css thực sự được nạp (trước đó bị bỏ sót nên đo thiếu ~0.25 kB). Nằm trong tệp CSS
  // lười đi cùng chunk CuTit, KHÔNG vào CSS tải đầu (index-*.css giữ nguyên); đo tổng 8.6 kB.
  // DA2-T5-6: màn chat Messenger thêm lớp tiện ích (đo 8.76 kB).
  // 8.9 → 9.2 kB (DA1b-P1, 2026-11-22): hoạt ảnh phản hồi + chuyển tư thế Cu Tít + EmptyState
  // (đo 8.97 kB trên Windows, 9.11 kB trên CI Linux; phần lớn ở CSS lười).
  // 9.2 → 9.5 kB (Dự án 4 Task 9, 2026-12-02): lớp tiện ích cho nút gửi ảnh/ghi âm/tin thoại
  // (đo 9.32 kB trên Windows, chừa chỗ cho CI Linux).
  // 30/12/2026 (chủ dự án cho tự duyệt, PR 612 hướng dẫn chiếu sáng trên từng màn): 12.2 → 12.3 kB (đo 12.23).
  { name: 'CSS tải đầu (Tailwind + tokens + Baloo 2 + khung giao diện mới cu-base)', path: 'dist/assets/index-*.css', limit: '12.3 kB', gzip: true },
  // 2026-12-08 (thiết kế mới): tách ngân sách. CSS tải đầu 9.5 → 13.6 kB (đo 13.47): thêm cu-base.css (khung, thanh tab 5 mục, đầu trang, nút/thẻ/huy hiệu) trích NGUYÊN VĂN từ prototype để giống từng điểm ảnh; phần riêng từng màn nằm ở CSS lười.
  // 2026-12-09 (siết lại 13.6 → 12.2 kB, đo 11.97): bỏ 49 @keyframes của prototype mà không CSS nào dùng (cu-learn.css đã có bản của nó) + 17 luật chết (.app-shell, .emblem, .rail-sub, .text-btn, .home-hero...). Trước đó đo 13.55 kB.
  // CSS riêng từng nhóm màn (path.css, lesson.css, cutit.css...) tải lười, không chặn lần vẽ đầu.
  // Trần trước đây là 9.5 kB (đo 8.94 kB cho bản đồ, bài học và kết quả).
  // 2026-12-10 (chủ dự án duyệt): nhánh nền từng nâng 9.5 → 10.7 kB khi gộp các màn Luyện tập/Tra cứu/Hồ sơ/Ghép câu.
  // #133 thêm cu-lookup.css cho Tra cứu/Camera/Phương ngữ và đo 10.41 kB trên CI trước khi tách cu-know.
  // 2026-12-10 (chủ dự án chốt trần chung 14.6 kB): bản gộp thử #128 + #133 + #135 + #139 + #140 đo 13.68 kB.
  // Ước tính #131 thêm ~0.5 kB, còn ~3% dư. Bản gộp thử đo riêng CSS Chat và CSS Bạn bè/Gọi/Cài đặt
  // (cu-social, thêm cùng #135, đo 3.14 kB với trần 3.3 kB trong bản thử). CSS cột phải màn rộng tính riêng bên dưới.
  // 26/12/2026 (Tô chữ, chủ dự án duyệt nâng 14.6 → 15.2 kB trong luồng dự án): CSS màn tô theo nét, đo 15,1 kB.
  // 30/12/2026 (chủ dự án cho tự duyệt, PR 612 hướng dẫn chiếu sáng trên từng màn): 15.2 → 15.3 kB (đo 15.21).
  { name: 'CSS lười theo nhóm màn', path: ['dist/assets/*.css', '!dist/assets/index-*.css', '!dist/assets/cu-know-*.css', '!dist/assets/cu-practice-*.css', '!dist/assets/ChatRoute-*.css', '!dist/assets/cu-social-*.css', '!dist/assets/{FriendCallRoute,activeCall}-*.css', '!dist/assets/cu-start-*.css', '!dist/assets/DesktopContext-*.css', '!dist/assets/cu-settings-*.css', '!dist/assets/LearnerSpotlight-*.css', '!dist/assets/CallRoute-*.css', '!dist/assets/NotificationsRoute-*.css', '!dist/assets/GroupInfo-*.css'], limit: '15.3 kB', gzip: true },
  // 30/12/2026 (chủ dự án duyệt): màn Thông báo nổi bật hơn có tệp CSS riêng, chỉ tải khi mở /thong-bao. Đo 2,6 kB.
  // 30/12/2026 (chủ dự án duyệt): màn Thông tin nhóm kiểu Messenger có tệp CSS riêng, chỉ tải khi mở. Đo ~1,6 kB.
  { name: 'CSS lười màn Thông tin nhóm', path: 'dist/assets/GroupInfo-*.css', limit: '1.8 kB', gzip: true },
  { name: 'CSS lười màn Thông báo', path: 'dist/assets/NotificationsRoute-*.css', limit: '2.9 kB', gzip: true },
  // 2026-12-09 (chủ dự án duyệt): nhóm Tra cứu / Luyện nói (Xưng hô, Văn hóa, Nhập vai, Phát âm) có một tệp CSS riêng dùng chung, chỉ tải khi mở một trong bốn màn; không cộng vào CSS lộ trình/bài học ở trên. Đo 2.05 kB, trần riêng 2.2 kB.
  { name: 'CSS lười nhóm Tra cứu / Luyện nói (cu-know)', path: 'dist/assets/cu-know-*.css', limit: '2.2 kB', gzip: true },
  // 2026-12-10: màn chat Cu Tít dựng lại theo prototype, CSS riêng nạp lười cùng chunk chat (không vào gói đầu, không vào cu-know)
  { name: 'CSS lười màn chat Cu Tít (cu-chat)', path: 'dist/assets/ChatRoute-*.css', limit: '2 kB', gzip: true },
  { name: 'Cột phải màn rộng: CSS + JS (lazy, chỉ khi ≥811px)', path: ['dist/assets/DesktopContext-*.css', 'dist/assets/DesktopContext-*.js'], limit: '2 kB', gzip: true },
  // 2026-12-10: Luyện tập / Ôn tập / Tiến độ dựng lại theo prototype: CSS riêng (thẻ có mascot, sổ tay, bảng số) là một tệp lười dùng chung cạnh cu-know, không cộng vào nhóm lộ trình/bài học. Đo 1.59 kB.
  { name: 'CSS lười nhóm Luyện tập / Ôn tập / Tiến độ (cu-practice)', path: 'dist/assets/cu-practice-*.css', limit: '1.8 kB', gzip: true },
  // 2026-12-10: nhóm Cài đặt / Góp ý / Riêng tư / Xóa tài khoản có một tệp CSS riêng dùng chung (cu-settings), chỉ tải khi mở một trong các màn đó (đo 1.36 kB sau khi thêm thẻ giấy minh họa Cu Tít cho Góp ý/Riêng tư/Xóa); không cộng vào ngân sách lộ trình/bài học.
  { name: 'CSS lười nhóm Cài đặt / Góp ý / Riêng tư (cu-settings)', path: 'dist/assets/cu-settings-*.css', limit: '1.5 kB', gzip: true },
  { name: 'CSS lười Bạn bè + Tin nhắn + Gọi + Cài đặt (cu-social)', path: 'dist/assets/cu-social-*.css', limit: '3.2 kB', gzip: true }, // đo 2.99 kB
  // Khi bật chat, màn nhận và gọi đi cùng dùng cu-call nên Vite đặt CSS ở chunk chung activeCall.
  { name: 'CSS lười màn Gọi (cu-call)', path: 'dist/assets/{FriendCallRoute,activeCall}-*.css', limit: '1.2 kB', gzip: true },
  { name: 'CSS lười nhóm Bắt đầu / Đăng nhập / Phòng thanh (cu-start)', path: 'dist/assets/cu-start-*.css', limit: '2 kB', gzip: true },
  // Tour chủ động mở: không vào bản đồ/bài học mặc định; tự có trần JS+CSS khi người học chọn xem.
  // 30/12/2026 (chủ dự án cho tự duyệt, PR 612 hướng dẫn chiếu sáng trên từng màn): 4.5 → 5 kB (đo 4.84, hướng dẫn cho 11 màn).
  { name: 'Hướng dẫn tương tác (lazy JS + CSS)', path: ['dist/assets/LearnerSpotlight-*.js', 'dist/assets/LearnerSpotlight-*.css'], limit: '5 kB', gzip: true },
  { name: 'M3 Ma trận xưng hô (lazy)', path: 'dist/assets/HonorificScreen-*.js', limit: '15 kB', gzip: true },
  { name: 'M3 Bảng 20 cặp + Radix Dialog (lazy khi mở)', path: 'dist/assets/HonorificExplorerDrawer-*.js', limit: '18 kB', gzip: true },
  { name: 'M2 Luyện thanh điệu (lazy)', path: 'dist/assets/ToneLabRoute-*.js', limit: '9 kB', gzip: true },
  { name: 'M10 Cẩm nang văn hóa (lazy)', path: 'dist/assets/CultureRoute-*.js', limit: '6.5 kB', gzip: true },
  { name: 'M6 Phương ngữ (lazy)', path: 'dist/assets/DialectRoute-*.js', limit: '5 kB', gzip: true },
  { name: 'M5 Luyện tập (lazy)', path: 'dist/assets/DrillRoute-*.js', limit: '8 kB', gzip: true },
  { name: 'M8 Ghép câu (lazy)', path: 'dist/assets/SentenceRoute-*.js', limit: '6 kB', gzip: true },
  { name: 'M11 Làm quen & xếp lớp (lazy)', path: 'dist/assets/OnboardingRoute-*.js', limit: '5 kB', gzip: true },
  // Dự án 1 đợt 2 (2026-11-20): tab Hồ sơ (phương án B) thay màn Tiến độ; Cài đặt mục lục + 7 trang con thay M12;
  // Bạn bè là màn thật (FriendsPanel chuyển từ Tiến độ sang, nằm trong chunk FriendsRoute nên không còn mục riêng). Kế hoạch cho phép ≤ 6 kB mỗi màn. Đo: Cài đặt 5,3 kB, Bạn bè 4,97 kB.
  { name: 'M9 Tiến độ chi tiết: ôn SM-2, 7 ngày, độ chính xác (lazy; đo 2,8 kB)', path: 'dist/assets/ProgressRoute-*.js', limit: '3.5 kB', gzip: true },
  { name: 'M9 Hồ sơ (lazy)', path: 'dist/assets/ProfileRoute-*.js', limit: '5 kB', gzip: true },
  // Dự án 5a Task 3 (2026-11-25): màn Góp ý / Báo lỗi + Góp ý của tôi (mfe-learner + client XHR) và chấm đỏ tab Hồ sơ; cả hai lười, KHÔNG vào gói đầu (đo 4.65 kB và 0.65 kB)
  { name: 'Dự án 5a Góp ý / Báo lỗi + Góp ý của tôi (lazy)', path: 'dist/assets/FeedbackRoute-*.js', limit: '5.3 kB', gzip: true },
  { name: 'Dự án 5a Chấm đỏ góp ý chưa đọc trên tab Hồ sơ (lazy)', path: 'dist/assets/FeedbackDot-*.js', limit: '1.1 kB', gzip: true }, // Lời mời gọi nạp riêng, không chờ chấm góp ý.
  { name: 'M12 Cài đặt mục lục + trang con (lazy)', path: 'dist/assets/SettingsRoute-*.js', limit: '6 kB', gzip: true },
  { name: 'M1 Trò chuyện (lazy)', path: 'dist/assets/ChatRoute-*.js', limit: '6.5 kB', gzip: true }, // 6 → 6.5 kB (2026-12-10): chat dựng lại theo mẫu mới (hội thoại mẫu, chip gợi ý, cột phải, nhịp học hôm nay)
  { name: 'M7 Nhập vai (lazy)', path: 'dist/assets/RoleplayRoute-*.js', limit: '6 kB', gzip: true },
  // 5 → 5.05 kB (23/12/2026, PR 325): đo 5.01 kB (+7 B) do chia lại chunk dùng chung khi thêm afterPaint; chunk lười, mã không đổi; chủ dự án duyệt 23/12
  { name: 'M4 Camera từ vựng trong Cu Tít (lazy)', path: 'dist/assets/CameraStudyTool-*.js', limit: '5.05 kB', gzip: true },
  // GĐ1 Lộ trình (mfe-path + packages/exercises), đo 2026-11-18, mọi chunk đều lazy
  // 3 → 3.3 kB (GĐ2): khung thẻ “miền khác nói thế nào” (nội dung thẻ là chunk DialectCard riêng)
  // 3.3 → 3.4 kB (GĐ4a, 2026-11-18): điểm nạp lười huy hiệu + tổng kết tuần (+33 B lúc đo); nội dung ở chunk Motivation
  // 3.4 → 3.45 kB (R10, 2026-11-18): đo 3.40 kB (+12 B) vì client api-client giờ là chunk lười riêng => thêm một câu
  // `import … from './index-*.js'`; gói đầu đổi lại giảm 4.37 kB. Mã của PathHome không đổi
    // 3.45 → 3.6 kB (Dự án 1 đợt 3, 2026-11-21): thẻ dùng Card/LinkButton chung (style nội tuyến thay lớp Tailwind), +34 B lúc đo
  // 3.6 → 4.6 kB (giao diện mới 2026-12-08): bản đồ chặng theo markup prototype (SVG cảnh, nhân vật, nhiệm vụ) + sprite icon nhiều màu (đo 4.47 kB), chunk lười
  { name: 'GĐ1 Phần lộ trình của trang chủ (lazy)', path: 'dist/assets/PathHomeRoute-*.js', limit: '4.8 kB', gzip: true }, // Đo 4614 B, vượt trần cũ 4.6 kB. Chủ dự án duyệt nâng từ 4.7 lên 4.8 kB vì tính năng nội dung đổi được của #137 (đo 4762 B).
    // 2.5 → 2.8 kB (DA1b-P1, 2026-11-22): thẻ tổng kết có XP đếm + lời mời ôn lại (đo 2.73 kB), chunk lười
  // #134: nguồn nội dung đổi được (đo 2.83 kB trên nhánh soạn bài).
  // 2.8 → 3 kB (giao diện mới 2026-12-08): khung câu hỏi/đầu trang theo prototype (đo 2.88 kB)
  // 3 → 3.1 kB (21/12/2026, PR 320): màn "Còn N câu nghe chưa làm" (đo 3.03 kB), chunk lười
  // 3.1 → 3.2 kB (21/12/2026, PR 320): thẻ còn câu nghe/nói + đường dẫn Cài đặt học (đo 3.12 kB khi bật Chuỗi cùng bạn), chunk lười
  { name: 'GĐ1 Phiên bài học (lazy)', path: 'dist/assets/LessonRoute-*.js', limit: '3.2 kB', gzip: true },
  // 3 → 3.05 kB (23/12/2026, PR 325): đo 3003 B (+3 B) do chia lại chunk dùng chung; chunk lười, mã không đổi; chủ dự án duyệt 23/12
  { name: 'GĐ1 Ôn tập (lazy)', path: 'dist/assets/ReviewRoute-*.js', limit: '3.1 kB', gzip: true },
  // 2 → 2.1 kB (21/12/2026, PR 320): kết quả "còn câu nghe" và vào thẳng bài đang làm dở (đo 2.07 kB), chunk lười
  // 2.1 → 2.25 kB (21/12/2026, PR 320): câu tắt trong Cài đặt không tính vào đề, thẻ còn câu có đường dẫn Cài đặt (đo 2.18 kB), chunk lười
  { name: 'GĐ1 Kiểm tra vượt unit (lazy)', path: 'dist/assets/TestOutRoute-*.js', limit: '2.25 kB', gzip: true },
  { name: 'Dự án 1 Tab Luyện tập: lối vào 5 cách luyện (lazy)', path: 'dist/assets/PracticeHub-*.js', limit: '2.5 kB', gzip: true },
  { name: 'Dự án 1 Tab Bạn bè (lazy)', path: 'dist/assets/FriendsRoute-*.js', limit: '5.5 kB', gzip: true },
    // Dự án 1 đợt 3: Rollup đặt tên chunk theo module đầu (celebration.ts) thay vì SessionRunner; nội dung không đổi
  // 6.5 → 7.7 kB (21/12/2026, PR 320): lưu/khôi phục phiên dở (so cả nội dung câu, dự phòng bộ nhớ) + để dành câu nghe (đo 7.62 kB khi bật Chuỗi cùng bạn); chỉ tải khi mở bài
  // 7.7 → 8.1 kB (21/12/2026, PR 320): để dành câu nói, công tắc Bài nghe/Bài nói, giữ lượt chấm XP và thanh đọc sai khi vào lại,
  // câu tranh thiếu ảnh tính là câu nghe (đo 8.02 kB khi bật Chuỗi cùng bạn)
  // 8.15 → 8.25 kB (26/12/2026, PR 425, chủ dự án duyệt): phiên dở và chấm chuỗi học theo xưng hô/phương ngữ đã phát hành (đo 8.17 kB)
  // 26/12/2026 (Tô chữ, chủ dự án duyệt nâng 8.15 → 8.25 kB): dạng bài trace trong bộ chạy bài, đo 8,2 kB.
  { name: 'GĐ1 Trình chạy bài + dạng bài dùng chung (lazy)', path: 'dist/assets/celebration-*.js', limit: '8.25 kB', gzip: true },
  // Rollup có thể đặt tên chunk theo course.ts, intro.ts hoặc source.ts (#134). Tính cả các chunk nếu tách riêng.
  // Đo 11,28 kB sau khi mở chương Nguyên âm. Các chunk nạp khi cần, không thuộc gói tải đầu.
  // Sau khi duyệt tranh Phụ âm, các chunk dữ liệu gồm cả tên tệp băm và đo được 14,74 kB gzip.
  // 23/12/2026: thêm chương Dấu thanh và 4 chương vần (115 vần, 127 tiếng), đo 21,71 kB. Chủ dự án duyệt nâng, tối đa 22 kB.
  // 25/12/2026 (PR 395): thêm 4 đoạn đọc cuối chương vần u0d–u0g, đo 23 kB. Chủ dự án duyệt nâng lên 23,2 kB.
  // 26/12/2026 (Tô chữ, chủ dự án duyệt nâng 23.2 → 23.4 kB): dữ liệu 4 bài tô chữ, đo 23,29 kB.
  { name: 'GĐ1 Dữ liệu khóa A1 (lazy)', path: ['dist/assets/course-*.js', 'dist/assets/intro-*.js', 'dist/assets/source-*.js'], limit: '23.4 kB', gzip: true },
  { name: 'GĐ1 Bài luyện thanh trong phiên học (lazy khi gặp)', path: 'dist/assets/ToneExercise-*.js', limit: '2.5 kB', gzip: true },
  // GĐ3 Hội thoại AI, đo 2026-11-18 (lazy). Phần chat dùng chung M1/M7/gọi thoại tách thành chunk riêng nên M1 còn ~0.7 kB
  // Task 7 (2026-11-21): +video (khung camera, chụp theo lượt, 14 chuỗi vi+en) nên nâng 5 → 6,5 kB; đo 6,14 kB
  // 24/12: màn gọi Cu Tít kiểu Gemini Live (thanh gọi, tắt micro, xem lại lời thoại). CSS tách khỏi nhóm chung, chỉ tải khi mở màn gọi.
  { name: 'CSS lười màn gọi Cu Tít (cu-live)', path: 'dist/assets/CallRoute-*.css', limit: '2.4 kB', gzip: true },
  // Gọi trực tiếp: CallRoute giữ bố cục dùng chung, kiểm tra trạng thái và chuyển cách gọi. Đo 7,958 kB, thêm giao diện kiểu Gemini Live thành 9,43 kB gzip (24/12).
  { name: 'GĐ3 Gọi thoại với Cu Tít (lazy)', path: 'dist/assets/CallRoute-*.js', limit: '9.6 kB', gzip: true },
  { name: 'GĐ3 Màn gọi trực tiếp và hộp đồng ý (lazy)', path: 'dist/assets/LiveCall-*.js', limit: '4.55 kB', gzip: true },
  { name: 'GĐ3 Lõi gọi trực tiếp (lazy)', path: 'dist/assets/liveSession-*.js', limit: '4.55 kB', gzip: true },
  { name: 'GĐ3 Hội thoại dùng chung: phiên chat + nhập giọng (lazy)', path: 'dist/assets/useChatSession-*.js', limit: '12.46 kB', gzip: true }, // 23/12: +nhận biết tiếng nói hai giai đoạn trong gọi thoại, đo 12,36 kB; DA2-T5-6: gộp khung chat, ô soạn, lịch sử, hộp đồng ý AI (đo 11.17 kB; vẫn lazy)
  { name: 'GĐ3 Tổng kết + thêm ôn tập (lazy)', path: 'dist/assets/SessionSummary-*.js', limit: '1.5 kB', gzip: true },
  { name: 'Worker phân tích cao độ A1/A2', path: 'dist/assets/pitch.worker-*.js', limit: '5 kB', gzip: true },
  // GĐ2 (đo 2026-11-18), mọi chunk đều lazy
  { name: 'GĐ2b Dựng bài (build.ts) + dữ liệu tình huống/truyện, chỉ lộ trình tải (lazy)', path: 'dist/assets/build-*.js', limit: '5.5 kB', gzip: true },
  { name: 'GĐ2b Truyện ngắn nghe + câu hỏi hiểu (lazy khi gặp)', path: 'dist/assets/StoryExercise-*.js', limit: '2 kB', gzip: true },
  { name: 'GĐ2 Nói lại câu A3 (lazy khi gặp)', path: 'dist/assets/SpeakExercise-*.js', limit: '3.9 kB', gzip: true },
  { name: 'GĐ2 Phòng tập thanh điệu (lazy)', path: 'dist/assets/ToneGymRoute-*.js', limit: '5.8 kB', gzip: true },
  { name: 'GĐ2 Thẻ miền (lazy khi mở)', path: 'dist/assets/DialectCard-*.js', limit: '1.5 kB', gzip: true },
  // Đo 1,70 kB sau khi thêm tra gói chung và tệp đã tải cho giọng dự phòng web.
  // Chunk nạp khi cần, ngoài gói tải đầu.
  // #663: cùng trình phát cho bản ghi đã duyệt trong Xem trước quản trị, đo 1.82 kB.
  { name: 'GĐ2 Phát âm thanh dựng sẵn theo miền', path: 'dist/assets/coursePlayer-*.js', limit: '1.85 kB', gzip: true },
  // GĐ4a (đo 2026-11-18): huy hiệu theo thành thạo + tổng kết tuần + thông báo nhẹ, lazy
  { name: 'GĐ4 Huy hiệu + tổng kết tuần (lazy)', path: 'dist/assets/Motivation-*.js', limit: '3.5 kB', gzip: true },
  { name: 'GĐ2 A7 đổi từ theo miền', path: 'dist/assets/dialectMap-*.js', limit: '2 kB', gzip: true },
  // Dự án 8 Task 5 (2026-11-25): mô-đun cập nhật app, lazy (nạp ở sự kiện load). Chunk `start` = engine + lịch kiểm + kênh;
  // `UpdateLayer` = thẻ nhắc + màn bắt buộc + chuỗi vi/en. Plugin Play (`@capawesome/capacitor-app-update`) và SW web là chunk
  // riêng, chỉ nạp ở kênh tương ứng. Đo: start 2.24 kB, UpdateLayer 2.91 kB (trần của spec cho phần cập nhật: 3.5 kB).
  { name: 'Dự án 8 Kiểm/nhắc cập nhật app: engine (lazy)', path: 'dist/assets/start-*.js', limit: '3.5 kB', gzip: true },
  { name: 'Dự án 8 Giao diện cập nhật app: thẻ nhắc + màn bắt buộc (lazy)', path: 'dist/assets/UpdateLayer-*.js', limit: '3.55 kB', gzip: true }, // Task 7: + thẻ APK/% tải ở màn bắt buộc (đo 3.33 kB). 3.5 → 3.55 kB (23/12/2026, PR 325): đo 3.52 kB (+16 B) vì lớp cập nhật giờ nạp lười sau lần vẽ đầu, gói đầu giảm ~1 kB
  // Task 7 (2026-11-25): luồng tự tải/cài APK, chunk riêng chỉ nạp ở kênh `apk` (đo 1.85 kB); cầu nối native là chunk `apkUpdater-*` riêng
  { name: 'Dự án 8 Luồng tự tải và cài APK (lazy, chỉ kênh apk)', path: 'dist/assets/apk-*.js', limit: '2.5 kB', gzip: true },
  // Dự án 4 Task 7 (2026-11-26): mfe-social (chat chữ, tìm bạn, mã mời, cổng tuổi, chặn/báo cáo). Một chunk lười, KHÔNG vào gói đầu, không kéo zod. Đo 12.8 kB (plan: trần 40 kB, đã siết theo số đo).
  // Task 9 (2026-12-02): + xem ảnh/tin thoại, nút gửi ảnh, 17 chuỗi vi+en = đo 15.7 kB; trần nâng 13.5 → 16.5 (plan: ≤ 40). Ghi âm (HoldToTalk) và xử lý ảnh (prepareImage) tách chunk lười riêng, chỉ tải khi dùng.
  { name: 'Dự án 4 Bạn bè: chat chữ + tìm bạn + cổng tuổi (lazy)', path: 'dist/assets/SocialRoute-*.js', limit: '17.5 kB', gzip: true }, // Task 16 (2026-12-03, điều phối duyệt 17.5): nối client thật, đo 17.4 kB ở bản tắt lối vào chat. // Task 15 (2026-12-02): đo 16.94 kB (+ nút gọi thoại/video, 4 chuỗi vi+en, cổng lười tới màn gọi; trước đó ~16.5); nâng 16.5 → 17 (plan: ≤ 40). Mã gọi KHÔNG ở đây
  // Dự án 4 Task 15 (2026-12-02): màn gọi bạn bè (CallScreen + MeshTransport WebRTC + quyền + cuộc gọi đến). Chunk lười RIÊNG do SocialRoute nạp khi vào /goi/*; chunk chat không chứa mã WebRTC (đã kiểm). Đo 8.1 kB; plan: ≤ 35 kB.
  { name: 'Dự án 4 Màn gọi bạn bè + CallTransport mesh (lazy)', path: 'dist/assets/FriendCallRoute-*.js', limit: '35 kB', gzip: true }
  // DA4 Task 16 (theo rà kien-truc): chi phí THẬT khi mở Tin nhắn lần đầu = SocialRoute + mọi import tĩnh ngoài gói đầu (phiên,
  // client có kiểu, chunk contracts/zod dùng chung). Ghi chú Task 7 "không kéo zod" đúng với riêng chunk SocialRoute, KHÔNG đúng
  // với lần mở đầu kể từ khi nối client thật.
  // Gộp Task 11 (tranh) và Task 12 (âm thanh): đo 58 004 B gzip sau build, vượt trần 58 kB 4 B; dùng trần 58,2 kB của nhánh Task 12.
  // 2026-12-25: 57.891 → 53.132 kB gzip sau khi tách import contracts, dư 0.318 kB.
  // 26/12/2026, chủ dự án chốt: zod 4 (vá cảnh báo bảo mật, #400) làm phần mở đầu 53,12 → 67,25 kB; trần 53.45 → 67.3.
  , { name: 'Dự án 4 Mở Tin nhắn lần đầu: gồm cả import tĩnh (lazy)', path: openCost('SocialRoute'), limit: '67.3 kB', gzip: true } // 57.8→58 (Task 11 ảnh: schema tranh vào chunk contracts dùng chung, đo 57,84 kB); trước đó: Trang Phát hành (Task 9) thêm schema vào chunk contracts dùng chung, đo 57,66 kB. Nâng lên 57.6 kB do tính năng nội dung đổi được của #137, đo 57496 B. Đo 57053 B, vượt trần cũ 57 kB. Lần nâng 56→57 (quản trị soạn bài Task 2: nguồn nội dung `source.ts` nằm chung chunk dùng chung, đo 56.26 kB); trước đó đo 2026-12-03: 53.85 kB (chunk contracts/zod ~25 kB dùng chung với Góp ý, Đăng nhập, Văn hóa…)
  // S1.1 (23/12/2026): mục MỚI, không nâng trần nào. Chunk chỉ tải khi app gặp lỗi; CI (core) dựng với DSN giả để đo đúng cỡ thật;
  // bản dựng không có DSN thì không có chunk này nên bỏ qua mục, nhưng có đặt DSN mà thiếu chunk thì vẫn báo lỗi.
  , ...(process.env.VITE_SENTRY_DSN || hasChunk('sentry-') ? [{ name: 'Báo lỗi Sentry (lazy, chỉ khi có lỗi)', path: 'dist/assets/sentry-*.js', limit: '23 kB', gzip: true }] : [])
];
