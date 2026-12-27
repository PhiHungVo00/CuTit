# Nét chữ mẫu để tô (`strokes.json`)

Tự vẽ theo dáng **chữ in thường** như font gõ máy (kiểu Arial): đứng, nét đều, không nét hất hay nét nối.
`a` hai tầng, `g` một tầng. Chủ dự án chốt 26/12/2026. Không chép đường viền phông hay ảnh sách.

`{ "<khóa>": { "width": <số>, "strokes": ["<path d>", ...] } }`

- Khóa đúng bằng `TRACE_GLYPHS` trong `packages/contracts/src/course/schema.ts` (29 chữ + huyen, sac, hoi, nga, nang).
- Hệ tọa độ: viewBox `0 0 width 800`; 1 ô li = 100; đường kẻ chân y = 500; y tăng xuống dưới.
- Độ cao: chữ thấp đỉnh y=300; b d h k l đỉnh y≈220; t y≈250; g p q y xuống tới y≈650.
- Mỗi phần tử `strokes` là MỘT lần đặt bút (liền nét), đúng thứ tự viết; điểm `M` đầu là chỗ đặt bút.
  Chỉ dùng lệnh tuyệt đối `M`, `L`, `C` (một `M` duy nhất, ở đầu).
- Chấm tròn (i, dấu nặng): nét rất ngắn (`M x y L x y+4`).
- Dấu thanh: vẽ ở vị trí dấu trên một chữ cao 2 ô li (trên y=300; nặng ở dưới y=500), `width` 200.
