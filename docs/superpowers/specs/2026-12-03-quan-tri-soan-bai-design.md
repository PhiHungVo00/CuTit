# Quản trị soạn bài, đồng bộ về app (dự án 5 / 5 của đợt "học liệu") — thiết kế

> Ngày: 03/12/2026 · Trạng thái: **ĐÃ DUYỆT** (người dùng 04/12/2026) · Phiên lập kế hoạch: brainstorming
> Phụ thuộc: **dự án 3** (`docs/superpowers/specs/2026-12-03-hoc-tu-dau-co-hinh-design.md`) phải xong trước, ít nhất Task 1–2 của kế hoạch dự án 3 (schema Zod `@vietlearning/contracts/course`, kho chữ/vần/tiếng/tranh).
> Người làm dự kiến: **Codex** (kế hoạch phải tự đủ).

## 1. Ý định và lý do

Người dùng muốn **soạn và sửa bài học trên trang quản trị, rồi app của người học tự cập nhật nội dung mà không phải cài bản mới**, "giống Facebook": nội dung mới về ngay, chỉ khi có **tính năng mới** (dạng bài mới) mới cần cập nhật app.

Hiện bài học là JSON đóng gói trong app lúc build (`packages/content`), app Android không tự cập nhật phần web bên trong (dự án 8 cố ý không làm OTA), nên mọi thay đổi bài học đang buộc người học cài lại app.

Cách soạn tham khảo các nền tảng (đã tìm 03/12):
- **Duolingo**: người soạn viết "nội dung thô" (từ, câu, nghĩa) theo mục tiêu bài; hệ thống (có AI) tự dựng bài tập; người duyệt trước khi phát hành.
- **H5P/Lumi**: chọn dạng bài rồi điền mẫu; nhập hàng loạt từ bảng tính.
- **Kahoot**: nhập câu hỏi từ tệp `.xlsx` theo mẫu chính thức.
- Các dự án mã nguồn mở: bài là JSON có schema, kiểm tự động trước khi nhận.

## 2. Mục tiêu / không làm / phản mục tiêu

**Mục tiêu**
- G1. **Soạn kiểu Duolingo** (người dùng chọn "kiểu A"): người soạn nhập **nội dung** (từ, câu, chữ cái, vần, tiếng, kèm nghĩa, tranh, âm thanh), rồi **xếp bài** bằng cách chọn dạng bài có sẵn và chọn nội dung cho bài. App tự dựng câu hỏi và đáp án nhiễu như hiện nay.
- G2. **Nhập từ tệp**: bảng tính `.xlsx`/`.csv` theo mẫu (không qua AI); `.docx`, `.pdf`, văn bản dán (AI soạn bản nháp); JSON đúng khuôn (nhập và xuất cả unit, cũng để sao lưu). `.zip` gồm bảng tính + ảnh/âm thanh tham chiếu theo tên tệp.
- G3. **Tranh**: chọn trong thư viện Fluent Emoji (tìm theo tên), hoặc tải ảnh lên (PNG/JPG/WebP).
- G4. **Âm thanh**: thu âm ngay trên trang quản trị, tải tệp lên (MP3/WAV/M4A/OGG/WebM), hoặc để **trạm dựng âm thanh** chạy VieNeu tự dựng (người dùng chọn: trạm chạy trên **máy nhóm**).
- G5. **Quy trình duyệt** bằng các vai trò có sẵn: biên tập viên soạn (nháp) → người duyệt duyệt → phát hành.
- G6. **Phát hành = gói nội dung có số phiên bản; app tải phần thay đổi ở nền** (người dùng chọn cách A). App mang sẵn một bản trong máy để học offline ngay lần đầu.
- G7. App cũ gặp bài dùng dạng bài nó chưa biết thì **ẩn bài đó** (không ẩn cả unit) kèm lời nhắc cập nhật, không vỡ.

**Không làm (trong dự án này)**
- Trình sửa riêng cho truyện, hội thoại, tình huống xưng hô (vẫn đi vào DB và gói, nhưng chỉ sửa bằng **nhập JSON**). Không đụng dữ liệu văn hóa, bảng xưng hô A6, từ điển phương ngữ A7.
- Đọc ảnh chụp trang (OCR), PowerPoint, chuẩn SCORM/QTI/H5P.
- Tranh AI (đã hoãn ở dự án 3), chọn nhà cung cấp AI, chọn nơi triển khai (phiên riêng "Chọn lại nơi triển khai Gateway thay Render").
- Nhiều khóa học, nhiều người cùng sửa một mục theo thời gian thực.
- Cập nhật mã app kiểu OTA.

**Phản mục tiêu (chạy được vẫn coi là hỏng)**
- Nội dung **nháp hoặc chưa duyệt** lọt tới người học.
- Nội dung bị thay **giữa lúc đang làm bài**.
- Người học mất tiến độ, thẻ ôn SM-2, hay chuỗi ngày vì một lần phát hành.
- App tải lại **toàn bộ** nội dung mỗi lần mở.
- AI hay tệp nhập ghi thẳng vào bản phát hành mà không qua người duyệt.
- Khóa AI hoặc khóa kho tệp lộ ra client.
- App cũ bị trắng màn hay lỗi vì gặp dạng bài mới.

## 3. Ràng buộc

- 7 nguyên tắc trong `AGENTS.md`. Đặc biệt: contract trước (`packages/contracts`); đầu ra LLM là JSON có Zod ở Gateway; AI chỉ gọi qua Gateway với năng lực trừu tượng, nhà cung cấp chọn bằng biến môi trường (**để mở**).
- DB qua Drizzle, migration mới đánh số trong `apps/gateway/drizzle/` sinh bằng `db:generate`; không sửa migration đã phát hành. Đụng DB và auth ⇒ `kien-truc` xem lại.
- Kho tệp qua `BlobStore` có sẵn (`apps/gateway/src/services/blob/`, `BLOB_PROVIDER=fs|r2`). Ruột `r2` chưa viết; viết trong dự án này (Cloudflare R2 dùng API tương thích S3). Đĩa của host free có thể bị xóa khi khởi động lại, nên chạy thật phải dùng `r2`.
- Thiết kế **không phụ thuộc nơi chạy** Gateway (host đang được chọn lại ở phiên riêng). Trạm dựng âm thanh là một tiến trình riêng gọi API, chạy trên máy nhóm hoặc sau này trên server, không đổi code.
- Trang quản trị: `apps/admin` có sẵn đăng nhập mật khẩu + TOTP, phiên, nhật ký thao tác (`admin_audit_log`), vai trò `owner | editor | reviewer | support` (`staff_roles`).
- Song ngữ vi + en cho mọi chữ giao diện (cả trang quản trị, theo `apps/admin/src/i18n.tsx`).
- Ngân sách gói đầu (`size-limit`) của app người học không được tăng đáng kể; phần đồng bộ nội dung nạp lười.
- Thư viện bên thứ ba chỉ dùng giấy phép MIT/Apache-2.0/BSD/ISC (ứng viên để người làm kiểm lại: `exceljs` MIT, `papaparse` MIT, `mammoth` BSD-2, `unpdf` hoặc `pdfjs-dist` Apache-2.0, `sharp` Apache-2.0, S3 client `@aws-sdk/client-s3` Apache-2.0).
- Repo công khai: không commit khóa; biến mới vào `.env.example` không có giá trị.

## 4. Các cách đã cân nhắc

**Cách soạn**

| Cách | Mô tả | Kết luận |
|---|---|---|
| **A. Kiểu Duolingo** | Soạn nội dung + xếp bài từ dạng bài có sẵn; app tự dựng câu hỏi | **Chọn** (người dùng 03/12). Ít sai, dùng lại toàn bộ dạng bài và schema dự án 3 |
| B. Tự ghép từng màn từ khối chữ/hình/âm thanh | Tự do bố trí | Loại: dễ ra câu không chấm được, phải viết lại cách chạy bài (đã loại ở dự án 3) |

Lớp **nhập bằng AI** đặt trên cách A: AI điền đúng các mẫu đó, kết quả là bản nháp.

**Cách đồng bộ**

| Cách | Mô tả | Kết luận |
|---|---|---|
| **A. DB là nguồn chính, phát hành thành gói có số phiên bản** | Nạp mọi bài vào DB một lần; phát hành đóng gói theo unit, app tải phần thay đổi | **Chọn** (người dùng 03/12) |
| B. Git là nguồn chính, quản trị tạo commit, CI build lại | | Loại: Android phải cài lại app |
| C. JSON trong mã làm nền + DB chỉ chứa phần sửa, app trộn | | Loại: hai nguồn đè nhau, trộn phức tạp |

**Cách lưu nội dung trong DB** (*quyết định của tôi*): mỗi mục nội dung là **một dòng chứa tài liệu JSON (`jsonb`) được kiểm bằng Zod** của `@vietlearning/contracts/course`, kèm vài cột để lọc (loại, mã, trạng thái, người sửa, thời điểm). Không tách thành nhiều bảng chuẩn hóa theo từng trường: schema Zod đã là nguồn sự thật và còn thay đổi theo dự án 3; tách bảng sẽ phải migrate mỗi lần thêm trường. Đánh đổi: ràng buộc tham chiếu giữa các mục kiểm bằng code lúc lưu và lúc phát hành, không bằng khóa ngoại.

**Mẫu GoF đã xét**
- **Strategy**: `BlobStore` (đã có: `fs`/`r2`); bộ đọc tệp nhập theo định dạng (`xlsx`, `csv`, `docx`, `pdf`, `text`, `json`, `zip`) cùng một giao diện `parse(file) → bản nháp`; nguồn nội dung ở client (bản mang sẵn hay bản đã tải).
- **Adapter**: bọc từng thư viện đọc tệp (`exceljs`, `mammoth`…) vào giao diện bộ đọc trên.
- **Template Method** cho đường ống nhập: đọc tệp → chuẩn hóa → (AI nếu cần) → kiểm schema và tham chiếu → ghi nháp. Các bước cố định, chỉ bước "đọc" khác nhau. Chỉ dùng nếu thấy gọn hơn một hàm thuần gọi lần lượt; nếu không, dùng hàm thuần.
- **Proxy (cache)**: lớp nội dung ở client trả bản đã tải nếu có, không thì bản mang sẵn.
- **Observer**: báo "có nội dung mới" qua EventBus có sẵn (`packages/shared`) để lộ trình vẽ lại **khi không có bài đang chạy**.
- **Memento**: mỗi bản phát hành là ảnh chụp bất biến, nên quay lại bản cũ = phát hành lại ảnh chụp đó.
- Builder, Composite, State, Command…: không thấy chỗ nào cần (trạng thái mục chỉ là một enum).

## 5. Thiết kế đã chốt

### 5.1 Phạm vi nội dung trong DB và trong gói

Mọi bộ sưu tập mà bài học tham chiếu tới đều vào DB và vào gói: unit/bài (`Unit`, `Lesson`), từ (`CourseWord`), câu khóa học (`SentenceBank` `cs*`, và câu cũ `s*` mà bài trỏ tới), chữ cái, vần, tiếng, tranh (`MediaAsset`), tình huống `hs*`, truyện `st*`, hội thoại nhập vai. **Có trình sửa bằng mẫu** cho: unit/bài, từ, câu, chữ cái, vần, tiếng, tranh. Các bộ còn lại chỉ nhập/xuất JSON (mục 2).

Kho câu cũ `s*` (`sentences.json`) **chuyển cả vào DB**, không tách, vì luyện tập (M5), ghép câu (M8) và nhiều route Gateway cũng dùng (*quyết định của tôi*).

**Nạp ban đầu** (*quyết định của tôi*): một lệnh nạp toàn bộ JSON hiện có trong `packages/content` vào DB. Mục có `reviewed: true` thành `approved`; mục `reviewed: false` (ví dụ Nhập môn của dự án 3 khi còn nháp) thành `draft`; unit không có cờ coi là `approved`. Ngay sau đó tạo **bản phát hành số 1** từ các mục `approved`. Ở dev/test (PGlite) lệnh này tự chạy khi DB trống.

**Bản mang sẵn** (*quyết định của tôi*): sau dự án 5, JSON trong `packages/content/src/data/` chỉ là ảnh chụp một bản phát hành, sinh bằng lệnh `pnpm content:snapshot --from <gateway-url>`. Người chạy lệnh (thường là chủ dự án, trước khi ra bản app mới) **commit kết quả**, kèm tệp `release.json` ghi số phiên bản. CI công khai không có DB nên không tự kéo; CI chỉ kiểm ảnh chụp hợp lệ theo schema. Muốn thêm nội dung thì đi qua quản trị (kể cả Codex: nhập JSON qua trang quản trị hoặc API). Sửa tay JSON trong repo mà không qua `content:snapshot` là sai quy trình; skill `kiem-truoc-khi-gop` thêm bước kiểm điều này.

### 5.2 Mã và trạng thái

- **Mã mục bất biến sau khi đã phát hành** (tiến độ, thẻ ôn, "lỗi gần đây" gắn với mã bài và khóa ref). Mục đã phát hành không xóa được, chỉ **ngừng dùng** (ẩn khỏi bản phát hành sau); tiến độ cũ vẫn còn, chỉ không hiện.
- Mã mới do máy chủ cấp theo tiền tố hiện có (`w`, `cs`, `l`, `r`, `y`, `m`, `u`…), không cho người soạn gõ tay.
- Trạng thái mỗi mục: `draft` (nháp) → `in_review` (gửi duyệt) → `approved` (đã duyệt) hoặc trả về `draft` kèm lý do. Sửa một mục đã duyệt tạo **bản nháp mới** của mục đó; bản đã duyệt vẫn dùng cho tới khi bản mới được duyệt. Cờ `reviewed` trong schema dự án 3 = mục đã `approved`.
- Nguồn gốc mỗi mục: `manual` | `import:xlsx` | `import:ai` | `seed`. Mục do AI soạn hiện nhãn "AI soạn" cho tới khi được duyệt.

### 5.3 Vai trò

| Việc | editor | reviewer | owner |
|---|---|---|---|
| Soạn, sửa nháp, nhập tệp, thu/tải âm thanh, chọn tranh | ✔ | ✔ | ✔ |
| Duyệt / trả về | | ✔ (không duyệt mục do chính mình sửa lần cuối) | ✔ |
| Phát hành | | ✔ | ✔ |
| Quay lại bản phát hành cũ | | | ✔ |
| Cấp mã cho trạm dựng âm thanh | | | ✔ |

`support` không có quyền nội dung. Mọi thao tác ghi `admin_audit_log`.

### 5.4 Trang quản trị (thêm vào `apps/admin`)

1. **Nội dung**: danh sách theo loại, tìm (không dấu), lọc trạng thái/nguồn; mở mẫu sửa. Mẫu kiểm schema ngay khi gõ và chặn lưu khi trỏ tới mục không tồn tại.
2. **Unit và bài**: sắp xếp unit/bài; trong bài là danh sách bài tập: chọn dạng bài (đúng các loại `ExerciseRef`) rồi chọn nội dung bằng ô tìm. **Xem trước** bài bằng chính các thành phần của `packages/exercises`.
3. **Nhập tệp**: tải tệp → việc chạy nền → xem **bảng khác biệt** (mục mới, mục sửa, lỗi từng dòng) → chọn nhận vào nháp. Tải được **tệp mẫu** `.xlsx`/`.csv`.
4. **Tranh**: tìm trong thư viện Fluent (danh sách tên lấy từ repo fluentui-emoji, nạp sẵn ở máy chủ), hoặc tải ảnh lên (bắt buộc ghi nguồn và giấy phép).
5. **Âm thanh**: theo từng mục và từng miền: nghe, thu âm, tải tệp, hoặc đưa vào hàng chờ trạm dựng; người duyệt nghe rồi duyệt.
6. **Phát hành**: tóm tắt khác biệt so với bản trước (unit nào đổi, mục nào thêm/ngừng), danh sách lỗi chặn (tham chiếu hỏng, mục chưa duyệt bị bài đã duyệt dùng…), nút Phát hành; lịch sử các bản và nút quay lại (owner).

Bố cục trang quản trị dành cho máy tính; không cần bản điện thoại.

### 5.5 Nhập tệp

- **Bảng tính** (`.xlsx`, `.csv`, UTF-8): mỗi loại nội dung một mẫu cột cố định (ví dụ từ: `vi`, `en`, `note`, `noteEn`, `fluent`, `imageFile`, `audioFile`). Dòng có cột `id` trùng mục có sẵn = sửa mục đó (thành nháp mới). Không qua AI.
- **`.zip`**: một bảng tính + thư mục `images/`, `audio/`; cột `imageFile`/`audioFile` trỏ tên tệp trong zip.
- **JSON**: đúng schema `@vietlearning/contracts/course`, nhập cả unit (kèm các mục nó dùng) hoặc từng bộ; xuất ngược lại được.
- **`.docx`, `.pdf`, văn bản dán**: máy chủ trích chữ, gửi cho LLM kèm prompt có phiên bản trong `packages/prompts`; LLM trả JSON theo một schema "đề xuất nhập" (danh sách mục mới hoặc sửa + bài đề xuất), Gateway kiểm bằng Zod rồi chạy cùng bước kiểm tham chiếu như các định dạng khác. Có nhắc rõ trên trang nhập: chỉ tải tài liệu nhóm tự soạn hoặc được phép dùng (bản quyền).
- Giới hạn (*quyết định của tôi*, người làm chỉnh nếu cần): tệp ≤ 20 MB, zip ≤ 100 MB, chữ trích ≤ 50 000 ký tự mỗi lần gửi AI (dài hơn thì chia đoạn), mỗi lần nhập ≤ 1 000 mục.
- Việc nhập chạy **nền** (bảng việc trong DB, trạng thái `queued → running → ready | failed`), trang quản trị hỏi trạng thái. Không giữ kết nối HTTP chờ AI.
- Không bao giờ ghi vào bản phát hành: mọi thứ nhập vào là `draft`.

### 5.6 Tranh và âm thanh tải lên

- Ảnh: nhận PNG/JPG/WebP ≤ 5 MB; máy chủ thu về cạnh dài 256 px, đổi WebP, xóa metadata; lưu `BlobStore` với khóa theo băm nội dung. **Không nhận SVG tải lên.** SVG Fluent do máy chủ lấy từ thư viện đã nạp sẵn, không phải do người dùng gửi.
- Âm thanh: nhận MP3/WAV/M4A/OGG/WebM ≤ 5 MB, ≤ 15 giây; thu âm trên trang quản trị bằng micro của trình duyệt. **Máy chủ chuyển sang WAV** để giữ nguyên client hiện có (trình phát ghép `${key}.wav`, manifest gói là **văn bản → băm**, cache `becutit-audio-v1` không đổi). Vì manifest theo văn bản, **hai mục cùng chữ và cùng miền dùng chung một bản ghi** (*quyết định của tôi*: đúng với cách client đang tra).
- **Nối lại các đường phục vụ**: hiện `/audio/*` đọc `FileAudioStore` (`apps/gateway/src/services/tts/audioStore.ts`), còn `/media/*` của kế hoạch dự án 3 đọc thư mục `MEDIA_DIR`. Dự án này cho cả hai đọc qua `BlobStore`, đường dẫn URL giữ nguyên.
- **Tách vùng trong `BlobStore`**: tệp nội dung dùng tiền tố khóa riêng (ví dụ `content/`), khóa theo băm nội dung. Tính dung lượng riêng, không cộng vào trần `BLOB_TOTAL_CAP_MB` của tệp góp ý. Các việc dọn tệp tự động hiện có (góp ý, đính kèm chat) **không được chạm** vùng này; phải có test chứng minh. Người làm thêm các thao tác `BlobStore` cần thiết (ví dụ `exists`) vào interface và cả hai ruột `fs`/`r2`.

### 5.7 Trạm dựng âm thanh

- Một tiến trình riêng (`tools/tts-worker`) chạy trên máy nhóm, dùng VieNeu-TTS và faster-whisper như skill `dung-am-thanh` hiện có.
- Xác thực bằng **mã trạm** do owner cấp trên trang quản trị (lưu băm ở DB, thu hồi được, chỉ có quyền nhận việc và gửi tệp âm thanh).
- Vòng lặp: hỏi Gateway việc đang chờ (văn bản + miền) → nhận việc (khóa tạm để hai trạm không làm trùng) → dựng → tự kiểm WER như hiện nay (tiếng đơn và giọng miền Trung luôn đánh dấu "cần người nghe") → gửi tệp → mục âm thanh thành `in_review`.
- Máy nhóm tắt thì việc nằm chờ; app đọc bằng giọng máy cho tới khi có tệp đã duyệt.
- Âm thanh Nhập môn chỉ dựng giọng Bắc (quy tắc của dự án 3).

### 5.8 Phát hành và đồng bộ

- **Phát hành** (reviewer/owner): máy chủ lấy bản `approved` mới nhất của mọi mục, kiểm toàn bộ (schema + tham chiếu + bài chỉ dùng mục đã duyệt), đóng **mỗi unit thành một tệp** (gồm unit + mọi mục unit đó tham chiếu) cộng một tệp dùng chung, lưu `BlobStore` theo băm nội dung, rồi ghi **manifest**: `{ version, publishedAt, units: { [unitId]: { hash, lessons: { [lessonId]: minAppBuild } } }, shared: { hash } }`. Số phiên bản tăng dần, không dùng lại. Unit hay bài nào còn dùng mục chưa duyệt thì **không vào bản phát hành** (giữ bản đã phát hành trước đó của chúng nếu có). Phát hành chỉ bị chặn khi kiểm thấy lỗi thật (tham chiếu hỏng, sai schema).
- **`minAppBuild` tính cho từng bài** (đúng ý "chỉ ẩn phần dùng tính năng mới"), tự động từ các dạng bài trong bài, theo bảng "dạng bài → số build đầu tiên hỗ trợ" nằm trong contracts. Thêm dạng bài mới thì thêm một dòng vào bảng. Số build là số do dự án 8 sinh (`versionToBuild`); hàm này và cổng cập nhật hiện chỉ có trên `main`, nên **lập kế hoạch dựa trên `main` mới nhất**.
- **Quay lại** (owner): phát hành lại ảnh chụp của bản N thành bản mới (N+k), không xóa lịch sử.
- **Client**:
  - Gọi `GET /v1/content/manifest` (công khai, không cần đăng nhập, có ETag) khi mở app, khi quay lại app và mỗi 6 giờ, theo nhịp kiểm cập nhật của dự án 8; mã nạp lười.
  - Chỉ tải những unit có `hash` khác bản đang có, kiểm băm, lưu cục bộ (Cache Storage hoặc IndexedDB), rồi đổi sang bản mới **ở lần mở bài kế tiếp**, không giữa bài.
  - Bài có `minAppBuild` lớn hơn số build của app thì **ẩn bài đó**, hiện dòng "Cập nhật app để học phần này" dẫn tới luồng cập nhật của dự án 8. Unit chỉ ẩn khi mọi bài của nó đều bị ẩn. Bài bị ẩn không tính vào tiến độ unit và không chặn "Học tiếp".
  - Lỗi mạng hay tệp hỏng: giữ bản đang có, không báo lỗi gây phiền.
- **Lớp nội dung ở client** (*quyết định của tôi*): `packages/content` giữ một **nguồn nội dung đổi được** (biến đơn trong mô-đun, mặc định là bản mang sẵn) với `setContentSource(src)`; các bảng tra (`Map`) dựng lại khi đổi nguồn. Các **hàm** tra cứu (`findWord`, `findLesson`, `findSentence`…) giữ nguyên chữ ký và vẫn đồng bộ. Các **hằng** hiện có (`COURSE`, `COURSE_WORDS`, `ALL_SENTENCES`, `SENTENCE_ITEMS`…) đổi thành hàm (`getCourse()`…), và sửa mọi chỗ dùng trong MFE và Gateway; đây là thay đổi chữ ký có chủ đích. Khi app khởi động, một bước **nạp bản đã tải** (đọc từ Cache Storage hoặc IndexedDB, mã nạp lười) chạy trước khi các màn học hiển thị; quá thời gian chờ ngắn thì dùng bản mang sẵn. Bước này không được làm tăng gói đầu quá ngân sách.
- **Gateway** dùng cùng lớp đó với nguồn là bản phát hành mới nhất (nạp khi khởi động và sau mỗi lần phát hành) cho **mọi** chỗ đang đọc `@vietlearning/content` liên quan khóa học: `speakable`, chấm bài, luyện tập, xếp lớp, chat dùng câu mẫu.
- **Tiến độ** không đổi cách lưu: vẫn theo mã bài/khóa ref; mục ngừng dùng chỉ không hiện.

### 5.9 Bảo mật

- Mọi API soạn bài nằm dưới tiền tố quản trị có sẵn, đòi phiên quản trị + vai trò đúng (mục 5.3). API công khai chỉ trả bản phát hành.
- Nội dung chữ từ AI hay tệp nhập hiển thị dạng chữ thuần, không render HTML (Nguyên tắc 6).
- Tệp tải lên: kiểm loại bằng nội dung (magic bytes), không tin đuôi tệp; giải nén zip chặn đường dẫn `..`, chặn "zip bomb" (giới hạn tổng dung lượng giải nén và số tệp).
- Mã trạm và khóa R2/AI chỉ ở biến môi trường server hoặc DB (dạng băm).

### 5.10 Kiểm thử (tối thiểu)

- Contract: schema manifest, schema "đề xuất nhập" của AI, bảng `minAppBuild`.
- Gateway: phân quyền từng API (editor không phát hành được, reviewer không duyệt mục của chính mình…); nhập `.xlsx`/`.csv`/JSON/zip với dòng lỗi; AI trả JSON sai thì báo lỗi, không ghi gì; phát hành chặn khi có tham chiếu hỏng hoặc mục chưa duyệt; quay lại tạo bản mới; mã trạm thu hồi thì bị từ chối; zip có `../` bị từ chối.
- Client: chỉ tải unit đổi băm; không đổi nội dung giữa bài; unit có `minAppBuild` cao bị ẩn kèm lời nhắc; mạng lỗi thì giữ bản cũ; mở app offline lần đầu dùng bản mang sẵn.
- Migration chạy được trên PGlite và Postgres; lệnh nạp ban đầu cho đúng số mục của JSON.
- e2e: soạn một từ → duyệt → phát hành → app (đang mở) thấy từ mới ở lần mở bài kế tiếp.

## 6. Để lại cho người viết kế hoạch và người làm

- Tên bảng, cột, tên API cụ thể (theo quy ước có sẵn trong `packages/contracts/src/db/schema.ts` và `apps/gateway/src/routes/admin/`).
- Chọn thư viện đọc tệp và xử lý ảnh trong danh sách ứng viên (kiểm lại giấy phép, số tải, lỗ hổng, ngân sách).
- Cách chia việc nền (bảng việc + vòng lặp trong tiến trình Gateway, hoặc tiến trình riêng), miễn chạy được trên host đơn tiến trình.
- Giao diện chi tiết các trang quản trị (theo `docs/thiet-ke/NGUYEN-TAC-UI-UX.md`).
- Thứ tự đợt trong kế hoạch, gợi ý: (1) DB + nạp ban đầu + phát hành + đồng bộ client (chưa có trình sửa: chứng minh được đường ống); (2) trình sửa mẫu + duyệt; (3) tranh/âm thanh + R2; (4) nhập bảng tính/zip/JSON; (5) trạm dựng âm thanh; (6) nhập bằng AI (chờ người dùng chọn nhà cung cấp, như tranh AI của dự án 3).

## 7. Nguồn đã tham khảo

- Duolingo: blog.duolingo.com/how-were-improving-duolingos-course-creation-process; /how-duolingo-experts-work-with-ai; /large-language-model-duolingo-lessons; increment.com/testing/launching-duolingos-arabic-language-course
- Kahoot: support.kahoot.com/hc/articles/115002812547 (nhập từ bảng tính `.xlsx` theo mẫu)
- H5P Smart Import: h5p.com/resources/webinar/introduction-to-smart-import; Lumi: linguana.lumi.education
- LessonKit: lessonkit.readthedocs.io; adaptive-learner: astrapi69.github.io/adaptive-learner
