# Tranh Nhập môn kiểu chibi (thay Fluent Emoji)

Hiện bài `a và o` dùng tranh Fluent Emoji tạm. Muốn thay bằng tranh cùng phong cách Cu Tít thì làm theo dưới đây.

## Danh sách ảnh

| Mã | Tên tệp đặt vào | Hình | Kích thước | Dùng ở |
|---|---|---|---|---|
| m1 | `tools/media/source/m1.webp` | con bò | 512×512, nền trong suốt | thẻ dạy `bò`, câu "Hình này là gì?" |
| m2 | `tools/media/source/m2.webp` | con cá | 512×512, nền trong suốt | thẻ dạy `cá`, câu "Hình này là gì?" |

Các bài nguyên âm sau này sẽ cần thêm tranh theo cùng cách (mã `m3`, `m4`...).

## Prompt mẫu (dùng cùng cuộc trò chuyện đã có ảnh mẫu Cu Tít)

Dán kèm ảnh mẫu `docs/thiet-ke/nhan-vat-mau-cu-tit.webp` rồi dán:

```
Hãy vẽ một con vật cho app học tiếng Việt dành cho trẻ, CÙNG phong cách với nhân vật Bé Cu Tít trong ảnh mẫu: chibi dễ thương, mắt to tròn màu nâu, má hồng, nét vẽ mềm, tô màu phẳng có đổ bóng nhẹ, viền trắng dày kiểu sticker quanh hình.
Tông màu ấm của làng quê Việt Nam (nâu, kem, xanh lá, vàng rơm), không dùng màu quá chói.
Con vật: {CON BÒ: bò vàng nâu, sừng ngắn, đeo chuông nhỏ bằng tre, mỉm cười hiền | CON CÁ: cá chép nhỏ màu cam đỏ, vảy tròn, vây mềm, miệng chúm chím}.
Chỉ MỘT con vật, nhìn nghiêng 3/4, nằm giữa khung, chiếm khoảng 80% khung. Khung vuông 1:1. Nền MỘT màu xanh lá phẳng #00FF00, không cảnh vật, không bóng đổ, không chữ, không chữ ký.
```

Nếu muốn nhân vật Bà Năm hoặc Mai cầm con vật thì thêm: "Bà Năm (bà cụ tóc bạc búi, áo bà ba nâu) / Mai (cô bé tóc buộc hai bên, áo dài ngắn xanh) ôm con vật". Với bài nguyên âm nên giữ chỉ con vật cho rõ nghĩa.

## Cách đặt ảnh vào để chạy

1. Tách nền xanh lá, xuất WebP vuông 512×512, nền trong suốt, dưới 40 kB mỗi ảnh.
2. Đặt tệp vào `tools/media/source/` đúng tên ở bảng.
3. Trong `packages/content/src/data/course/media.json`, đổi mục tương ứng thành `"source": "ai"`, `"license": "Tự thiết kế"`, `"credit": "..."`, bỏ `fluentName`. Giữ `altVi`, `altEn`, `reviewed: false` cho tới khi duyệt.
4. Dựng lại gói: `node tools/media/build-media-packs.mjs --out <MEDIA_DIR> --fluent <clone fluentui-emoji>` (cần cả `--fluent` cho tới khi hết tranh Fluent).
5. Thiếu tệp thì tranh đó bị bỏ qua và bài tự đổi sang "Nghe và chọn", không lỗi.
