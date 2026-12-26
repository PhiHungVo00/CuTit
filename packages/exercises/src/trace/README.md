# Nét chữ mẫu để tô (`strokes.json`)

Tự vẽ theo mẫu chữ viết trong trường tiểu học (QĐ 31/2002/QĐ-BGD&ĐT): chữ thường, nét đều, đứng.
Không chép từ ảnh sách giáo khoa hay đường viền phông có bản quyền.

`{ "<khóa>": { "width": <số>, "strokes": ["<path d>", ...] } }`

- Khóa đúng bằng `TRACE_GLYPHS` trong `packages/contracts/src/course/schema.ts` (29 chữ + huyen, sac, hoi, nga, nang).
- Hệ tọa độ: viewBox `0 0 width 800`; 1 ô li = 100; đường kẻ chân y = 500; y tăng xuống dưới.
- Độ cao: a ă â c e ê i m n o ô ơ u ư v x: 2 ô li (đỉnh y=300); r, s: 2,5 ô li (y=250); t: 3 ô li (y=200);
  d đ p q: 4 ô li (y=100); b h k l g y: 5 ô li (y=0). Nét xuống dưới dòng kẻ: g, y tới y=800; p, q tới y=700.
- Mỗi phần tử `strokes` là MỘT lần đặt bút (liền nét), đúng thứ tự viết; điểm `M` đầu là chỗ đặt bút.
  Chỉ dùng lệnh tuyệt đối `M`, `L`, `C` (một `M` duy nhất, ở đầu).
- Chấm tròn (i, dấu nặng): nét rất ngắn (`M x y L x y+4`).
- Dấu thanh: vẽ ở vị trí dấu trên một chữ cao 2 ô li (trên y=300; nặng ở dưới y=500), `width` 200.
