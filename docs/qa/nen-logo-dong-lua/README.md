# Logo Đồng lúa

- [Mẫu đã duyệt](https://github.com/PhiHungVo00/CuTit/blob/claude/project-thread-ptpuzp/docs/qa/may-that-1912/logo/nen-3-dong-lua.png) và [ảnh nhân vật đã tách](https://github.com/PhiHungVo00/CuTit/blob/claude/project-thread-ptpuzp/docs/qa/may-that-1912/logo/nhan-vat.png).
- Hai lớp adaptive dùng nền trời, hai đồi lúa và mặt trời của mẫu. Mặt trời được đưa vào vùng an toàn 66 dp của [Android](https://developer.android.com/develop/ui/compose/system/icon_design_adaptive). Lớp trước giữ nguyên điểm ảnh của chibi, chỉ loại cụm lem xanh rời bên góc dưới (74 điểm ảnh) trước khi đổi kích thước.
- Sinh lại từ gốc dự án: `pnpm --filter @vietlearning/host-shell make-icons`. Không tác động ảnh splash, màu splash, font, bố cục hay logic app.
- Kiểm cục bộ: 5 mật độ Android (PNG legacy, tròn và 2 lớp adaptive); iOS 1024×1024 RGB; PWA và favicon có đúng tệp/cỡ; landing trước/sau Chromium ở 360/1280 px VI/EN, bố cục không đổi. Landing typecheck, build, 68 link, 20 bài kiểm thử và 4 trần size đều đạt. Chưa cài và thử biểu tượng hệ thống trên máy Android/iOS thật.
