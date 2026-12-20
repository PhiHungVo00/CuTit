# Tranh Nhập môn kiểu chibi (thay Fluent Emoji)

Hai chương Nhập môn Nguyên âm và Phụ âm dùng bộ tranh chibi đã duyệt.

## Danh sách ảnh

| Mã | Tên tệp đặt vào | Hình | Kích thước | Dùng ở |
|---|---|---|---|---|
| m1 | `tools/media/source/m1.webp` | con bò | 512×512, nền trong suốt | thẻ dạy `bò`, câu "Hình này là gì?" |
| m2 | `tools/media/source/m2.webp` | con cá | 512×512, nền trong suốt | thẻ dạy `cá`, câu "Hình này là gì?" |

Tệp nguồn của chương Phụ âm nằm tại `tools/media/source/<mã>.webp`.

| Mã | Hình | Bài |
|---|---|---|
| m3 | Con dê | `u0cl2` d, đ, l |
| m4 | Hòn đá | `u0cl2` d, đ, l |
| m5 | Chiếc lá | `u0cl2` d, đ, l |
| m6 | Con gà | `u0cl3` g, gh, h |
| m7 | Chiếc ghế | `u0cl3` g, gh, h |
| m8 | Con hổ | `u0cl3` g, gh, h |
| m9 | Người mẹ | `u0cl4` m, n, nh |
| m10 | Chiếc nơ | `u0cl4` m, n, nh |
| m11 | Ngôi nhà | `u0cl4` m, n, nh |
| m12 | Bắp ngô | `u0cl5` ng, ngh |
| m13 | Con nghé | `u0cl5` ng, ngh |
| m14 | Bát phở | `u0cl6` p, ph, t, th |
| m15 | Chiếc tô | `u0cl6` p, ph, t, th |
| m16 | Con thỏ | `u0cl6` p, ph, t, th |
| m17 | Chiếc rổ | `u0cl7` r, s, x |
| m18 | Con sò | `u0cl7` r, s, x |
| m19 | Chiếc xe | `u0cl7` r, s, x |
| m20 | Chiếc ví | `u0cl8` v, gi, kh |
| m21 | Chiếc giỏ | `u0cl8` v, gi, kh |
| m22 | Quả khế | `u0cl8` v, gi, kh |
| m23 | Con chó | `u0cl9` ch, tr |
| m24 | Cây tre | `u0cl9` ch, tr |
| m25 | Món quà | `u0cl10` q, qu |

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
4. Khi duyệt, dùng Node tính SHA-256 từ nội dung tệp nguồn, điền `file` theo dạng `<sha256>.webp` và đặt `reviewed: true`.
5. Dựng lại gói: `node tools/media/build-media-packs.mjs --out <MEDIA_DIR> --fluent <clone fluentui-emoji>` (cần cả `--fluent` cho tới khi hết tranh Fluent).
6. Thiếu tệp thì tranh đó bị bỏ qua và bài tự đổi sang "Nghe và chọn", không lỗi.
