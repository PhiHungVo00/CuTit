# Nguồn tranh học liệu Nhập môn

Tranh có `source: fluent` dùng bản Flat từ [Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji) theo [giấy phép MIT](https://github.com/microsoft/fluentui-emoji/blob/main/LICENSE). Copyright (c) Microsoft Corporation.

Clone nguồn Fluent Emoji bên ngoài repo Cu Tít, rồi dựng gói từ gốc Cu Tít.

```sh
node tools/media/build-media-packs.mjs --out <MEDIA_DIR> --fluent <clone-fluentui-emoji>
```

Mỗi gói có một manifest trong `packs/` và dùng tên tệp tranh theo SHA-256. Thư mục đích giữ kèm giấy phép khi có tranh Fluent. Dùng `--release` để chỉ xuất tranh đã duyệt. Dữ liệu học liệu nháp cần được duyệt riêng trước khi đưa vào bản phát hành.

Tranh `source: ai` là tranh tự thiết kế của chủ dự án (tạo bằng GPT), đặt tại `tools/media/source/<mã>.webp` (m1 bò, m2 cá) và dựng bằng cùng script. Xem `ANH-NHAP-MON-CHIBI.md`.
