# Học từ đầu như lớp 1, có hình (dự án 3 / 5 của đợt "học liệu") — thiết kế

> Ngày: 03/12/2026 · Trạng thái: **CHỜ NGƯỜI DÙNG DUYỆT** · Phiên lập kế hoạch: brainstorming
> Thứ tự 5 dự án người dùng chốt: **3 (luồng học từ đầu, có hình)** → 5 (quản trị soạn bài) → 2 (giao diện game hóa màn học) → 4 (bố cục máy tính) → 1 (hồ sơ, ảnh đại diện, nhân vật).

## 1. Ý định và lý do

Người học chính là **người nước ngoài trưởng thành** học tiếng Việt (người dùng chốt 03/12, giữ hướng hiện tại). Hiện một người chưa biết gì mở app sẽ bị hỏi trắc nghiệm ngay ("xin chào nghĩa là gì?"): không có bước dạy trước, không có hình, không có bảng chữ cái, thanh điệu hay ghép vần trong lộ trình.

Người dùng muốn người học **tiếp cận như một đứa trẻ lớp 1**, theo cách các giáo trình chuẩn dạy người nước ngoài. Các nguồn đã xem (QĐ 26/2006 và TT 28/2018 của Bộ GD&ĐT, Basic Vietnamese – MSU, Reading & Writing Vietnamese, Vietnamese Pronunciation – UH Press, chương trình Berkeley) đều đi theo thứ tự: **chữ cái (nguyên âm → phụ âm) → 6 thanh và dấu → cấu trúc tiếng = âm đầu + vần + thanh, ghép vần → rồi mới chào hỏi**. Sách Tiếng Việt 1 thêm cách mỗi âm đi kèm một tranh ("b – con bò"). Chỉ tham khảo thứ tự và phương pháp; **không chép nội dung** của các sách này.

Thành công = một người chưa biết gì đi hết Unit 0 thì **đọc được (nhìn chữ ra tiếng) và nghe nhận ra** các tiếng đơn giản, rồi bước vào unit 1 không phải đoán mò.

## 2. Mục tiêu / không làm / phản mục tiêu

**Mục tiêu**
- G1. **Unit 0 "Nhập môn" đầy đủ như lớp 1** (người dùng chọn mức C): 29 chữ cái, chữ ghép (ch, nh, ng/ngh, gh, ph, th, tr, gi, kh, qu), 6 thanh, khoảng 150 vần, ghép tiếng. Đặt trong lộ trình, trước unit 1.
- G2. **Dạy trước rồi mới hỏi** cho mọi bài, kể cả 3 unit cũ: lần đầu một từ, tiếng, chữ hay vần xuất hiện thì hiện **thẻ dạy** (chữ, tranh nếu có, tiếng đọc, nghĩa tiếng Anh).
- G3. **Có hình**: tranh cho các tiếng ví dụ của Unit 0 và cho những từ cụ thể trong 49 từ của 3 unit cũ.
- G4. **Khuôn bài học thành hợp đồng dữ liệu (Zod) trong `packages/contracts`**, đủ để dự án 5 dùng lại khi nhập tệp hoặc lưu vào cơ sở dữ liệu mà không phải làm lại.

**Không làm (trong dự án này)**
- Tập viết hay tô chữ (người dùng chốt: không).
- Giao diện game hóa mới cho màn học (dự án 2), bố cục máy tính (dự án 4), màn soạn bài và chuyển nội dung vào cơ sở dữ liệu (dự án 5).
- Lộ trình riêng cho trẻ em Việt.
- Tự vẽ tay toàn bộ tranh.

**Phản mục tiêu (chạy được vẫn coi là hỏng)**
- Người đang học unit 1–3 bị nút "Học tiếp" đẩy về Unit 0.
- Gói tải lúc mở app phình to vì tranh (offline-first, có ngân sách `size-limit`).
- Âm thanh hay tranh **chưa duyệt** lọt vào bản phát hành.
- Thêm thuật toán tự viết ngoài danh mục A1–A8 (ví dụ tự ráp chữ và đặt dấu thanh, nhận nét vẽ).
- Thẻ dạy bị trống hoặc lỗi khi một tiếng không có tranh, hoặc khi chưa tải gói tranh lúc offline.

## 3. Ràng buộc

- 7 nguyên tắc trong `AGENTS.md`: contract trước (schema trước code); AI chỉ gọi qua Gateway và chỉ lúc **soạn bài** (không gọi lúc học); không import chéo MFE.
- Song ngữ giao diện vi + en qua `i18n.ts` của MFE; nội dung học giữ tiếng Việt (nghĩa tiếng Anh là lời giải nghĩa).
- Ngân sách gói đầu (`size-limit`): tranh **không** nằm trong bundle.
- Giấy phép: **Fluent Emoji của Microsoft là MIT** (đã đọc tệp LICENSE của `microsoft/fluentui-emoji` ngày 03/12). Ghi nguồn và giấy phép vào `docs/` và manifest tranh.
- Âm thanh dựng bằng VieNeu-TTS trên máy (D9, skill `dung-am-thanh`). **Whisper nghe tiếng đơn kém**, mà Unit 0 gần như toàn tiếng đơn, nên cổng WER tự động không đủ: mỗi đợt âm thanh cần **người nghe duyệt** (có thể kèm kiểm F0 cho thanh điệu như đã làm).
- Nội dung soạn mới mang `reviewed: false` đến khi người bản ngữ duyệt (như quy trình D8 và `docs/nhat-ky/DUYET-NOI-DUNG.md`).

## 4. Các cách đã cân nhắc

| Cách | Mô tả | Được | Mất |
|---|---|---|---|
| **A. Mở rộng mô hình hiện có + chốt khuôn bằng Zod** (**chọn**) | Giữ mô hình "thực thể (từ, câu, cặp xưng hô…) + bài tập trỏ tới thực thể bằng mã". Thêm thực thể mới (chữ cái, vần, tiếng, tranh) và dạng bài mới (thẻ dạy, nhìn tranh chọn chữ, ghép tiếng). Toàn bộ thành schema Zod | Ít đụng code đang chạy; 3 unit cũ giữ nguyên dữ liệu; dự án 5 dùng lại schema để kiểm tệp nhập và dữ liệu DB | Muốn có dạng bài "lạ" phải thêm loại mới vào union (có chủ đích: loại nào cũng chấm được) |
| B. Bài học dạng khối lồng nhau (Composite: bài → bước → khối văn bản, hình, âm thanh, câu hỏi) | Bài học là cây khối tự do | Rất linh hoạt, giống ngay trình soạn bài | Viết lại cách chạy bài và chuyển 3 unit cũ; dữ liệu lồng nhau khó kiểm, khó bảo đảm câu hỏi nào cũng chấm được; độ linh hoạt này chưa cần |
| C. Màn "Bảng chữ cái" riêng ngoài lộ trình (như màn luyện thanh) | Một MFE hoặc màn riêng | Tách biệt, dễ làm | Trái ý người dùng: phải học từ đầu **trong** lộ trình |

Người dùng chọn **A** (03/12).

**Mẫu GoF đã xét** (theo yêu cầu xét 23 mẫu, chỉ dùng khi thật sự tốt hơn):
- **Composite**: không dùng cho khuôn bài học (lý do ở cách B).
- **Flyweight**: đã có (`PitchReferenceFlyweight`). Áp dụng tương tự cho **kho tranh**: một tranh dùng chung cho nhiều thẻ và bài, chỉ tham chiếu bằng mã, tải một lần.
- **Factory Method / bảng dựng theo loại**: mỗi loại `ExerciseRef` có một hàm dựng thành `ExerciseItem` (mở rộng cách `packages/exercises/src/build.ts` đang làm). Thêm loại mới = thêm một mục, không sửa các nhánh khác.
- **Decorator** cho việc chèn thẻ dạy vào hàng đợi bài: bọc danh sách bài tập gốc bằng một bước "chèn thẻ dạy ở lần đầu gặp", không sửa dữ liệu cũ. Chỉ dùng nếu khi viết thấy gọn hơn một hàm thuần; nếu không, dùng hàm thuần `withTeachCards(refs, seen)`.
- **Proxy (cache)**: gói tranh dùng **cùng cách** với gói âm thanh (manifest theo unit + tệp băm nội dung, lưu Cache Storage). Lớp hiện có (`packages/exercises/src/audio/coursePlayer.ts`) gắn chặt với âm thanh (tên cache `becutit-audio-v1`, đuôi `.wav`, tham số miền, dự phòng đọc bằng máy), nên phải tách phần "tải và lưu gói" dùng chung, hoặc viết một lớp tranh nhỏ song song. Người làm chọn cách nào gọn hơn, nhưng không được đổi tên cache âm thanh (sẽ mất âm thanh người dùng đã tải).
- Builder, Strategy và các mẫu còn lại: không thấy chỗ nào cần.

## 5. Thiết kế đã chốt

### 5.1 Cấu trúc Unit 0 (làm theo đợt)

Spec mô tả đủ toàn bộ; khi lập kế hoạch thì **chia đợt, đợt nào xong là học được đợt đó**:

| Đợt | Nội dung | Ghi chú |
|---|---|---|
| 0a | Nguyên âm đơn (a, ă, â, e, ê, i/y, o, ô, ơ, u, ư) | Mỗi bài 2–3 âm |
| 0b | 6 thanh và dấu (ngang, huyền, sắc, hỏi, ngã, nặng) trên các nguyên âm đã học | Dùng lại chấm thanh A1/A2 |
| 0c | Phụ âm đơn và chữ ghép (b, c/k/q, d, đ, g/gh, h, l, m, n, p, r, s, t, v, x, ch, nh, ng/ngh, ph, th, tr, gi, kh, qu) | Kèm luật chính tả c/k, g/gh, ng/ngh |
| 0d | Vần đơn giản (vần không có âm đệm: an, am, at, ap, ai, ao…) | Ghép tiếng |
| 0e | Vần khó (có âm đệm và nguyên âm đôi: oa, oe, uy, uyên, iê, uô, ươ…) | Ghép tiếng |

Thứ tự chính xác từng bài và danh sách khoảng 150 vần do người soạn nội dung lập, người bản ngữ duyệt.

**Mỗi đợt là một unit riêng** (`u0a` … `u0e`), hiển thị chung dưới nhóm "Nhập môn" trên lộ trình (*quyết định của tôi*). Lý do: bài kiểm tra để vượt (`testedOut`) và đồng bộ (`testout:<unitId>`) hiện chỉ tính theo unit, nên tách unit thì mỗi đợt có bài vượt riêng mà không phải đổi state, đồng bộ hay hợp đồng server. Nếu gộp một unit, vượt một đợt sẽ đánh dấu xong cả 150 vần.

### 5.2 Một bài trong Unit 0 (ví dụ "âm b")

1. **Thẻ dạy**: chữ **b** to, tranh con bò, bấm để nghe "bờ… bò".
2. **Nghe rồi chọn chữ**: nghe "bò", chọn trong bò / cò / đò.
3. **Nhìn tranh rồi chọn chữ**: thấy con bò, chọn chữ đúng.
4. **Ghép tiếng**: kéo âm đầu **b** + vần **o** + dấu huyền thành **bò**.
5. **Đọc to**: đọc "bò", chấm bằng dạng `tone` có sẵn (A1/A2; `tone` nhận chữ tự do). Không dùng `speak` vì `speak` chỉ nhận mã câu `s*`/`cs*`.

**Tên chữ cái theo âm ("bờ, cờ, dờ")** như sách lớp 1, không dùng "bê, xê" (quyết định của tôi: người mới cần nối chữ với âm). Có thể ghi tên kiểu "bê, xê" ở thẻ dạy như thông tin phụ.

### 5.3 Khuôn dữ liệu (Zod, `packages/contracts`)

Chuyển kiểu TypeScript hiện có trong `packages/content/src/course/course.ts` (`ExerciseRef`, `CourseWord`, `Lesson`, `Unit`, `Course`) thành schema Zod trong `packages/contracts`; `packages/content` suy kiểu từ schema và **kiểm toàn bộ JSON bằng schema trong test** (một test đọc mọi `unit-*.json`).

Thực thể mới (tên trường là gợi ý, người viết chỉnh):
- `Letter`: `id`, `glyph` ("b", "ngh"), `kind` (`vowel` | `consonant` | `digraph`), `sound` (tên theo âm, "bờ"), `nameAlt?` ("bê"), `spellingNote?` / `spellingNoteEn?` (vd. luật c/k).
- `Rime` (vần): `id`, `text` ("an"), `regionNote?` / `regionNoteEn?`.
- `Syllable` (tiếng ví dụ): `id`, `text` ("bò"), `onset` (mã `Letter`, có thể rỗng), `rime` (mã `Rime` hoặc nguyên âm), `tone` (`ToneId` có sẵn), `en?`, `image?` (mã `MediaAsset`), `reviewed`.
- `MediaAsset`: `id`, `kind: 'image'`, `source` (`fluent` | `ai` | `other`), `license`, `credit`, `reviewed`, các biến thể tệp (xem 5.5).
- `CourseWord` thêm `image?` (mã `MediaAsset`).

Dạng bài mới thêm vào union `ExerciseRef`:
- `{ type: 'teach'; target: { kind: 'word' | 'syllable' | 'letter' | 'rime'; id } }`: thẻ dạy, không chấm, không tính XP sai.
- `{ type: 'pickImage'; target: { kind: 'word' | 'syllable'; id } }`: thấy tranh, chọn chữ. Chỉ hợp lệ khi thực thể có `image`.
- `{ type: 'listenPick'; target: { kind: 'syllable' | 'letter' | 'rime'; id } }`: nghe rồi chọn chữ (mở rộng `listen` hiện chỉ cho từ `w*`; có thể gộp vào `listen` bằng `target` nếu gọn hơn).
- `{ type: 'assemble'; syllable: id }`: ghép tiếng. Mảnh = âm đầu, vần, dấu thanh. **Chấm bằng so mã từng mảnh** với `onset`/`rime`/`tone` của `Syllable`; chữ hiển thị là `Syllable.text` đã soạn sẵn. Không tự ráp chữ hay đặt dấu (tránh thuật toán ngoài A1–A8). Mảnh nhiễu lấy từ các chữ, vần, thanh đã học trước đó trong khóa (chọn theo seed như cách dựng nhiễu hiện có).

Nhiễu cho `listenPick`/`pickImage` ưu tiên các tiếng **gần âm** (cùng vần khác âm đầu, cùng âm đầu khác thanh) đã học trước đó.

### 5.4 Thẻ dạy cho 3 unit cũ: tự sinh

Khi dựng hàng đợi bài, trước bài tập đầu tiên trỏ tới một từ (`w*`) **chưa xuất hiện ở vị trí nào trước đó trong khóa** (tính theo thứ tự tĩnh của khóa, không theo lịch sử người học), tự chèn `teach` cho từ đó. Không sửa JSON của 3 unit cũ. Nếu bài đã có `teach` soạn tay cho từ đó thì không chèn trùng (để dự án 5 cho người soạn đặt thẻ bằng tay). Unit 0 đặt `teach` tường minh trong JSON.

### 5.5 Tranh

- **Nguồn (người dùng chốt: kết hợp)**: phần lớn lấy từ **Fluent Emoji (MIT)**. Khoảng 30–50 thứ riêng của Việt Nam mà bộ này không có (nón lá, áo dài, bánh chưng…) thì **tạo bằng AI lúc soạn bài**. Việc tạo đi qua một năng lực trừu tượng ở Gateway (ví dụ `image.generate`, nhà cung cấp chọn bằng biến môi trường), chạy từ script công cụ và **không gọi lúc học**. Tranh AI mang `reviewed: false` đến khi người duyệt.
- **Định dạng**: ưu tiên bản **phẳng (flat) SVG** của Fluent (nhẹ, sắc nét); tranh AI xuất **WebP nhỏ** (khoảng 256 px). Không dùng bản 3D PNG gốc (nặng).
- **Phân phối**: giống gói âm thanh D9: manifest theo unit (ví dụ `<gateway>/media/packs/u0a.json` → mã tranh ↔ tệp băm nội dung), tải theo unit và lưu offline (xem mục Proxy ở phần 4). **Không nằm trong bundle.**
- **Nhà cung cấp tạo ảnh: để mở** (người dùng chốt 03/12). Có thể là Gemini, GPT hay bên khác; người dùng quyết sau. Vì vậy `image.generate` phải trung lập với nhà cung cấp (Nguyên tắc 4): adapter chọn bằng biến môi trường, khóa nằm ở server. Kế hoạch tách phần tranh AI thành **đợt riêng, làm sau cùng**, chỉ bắt đầu khi người dùng đã chọn nhà cung cấp. Phần Fluent Emoji và mọi phần khác không chờ đợt này: tiếng nào cần tranh AI mà chưa có thì hiện thẻ không tranh (đúng quy tắc "tranh là tùy chọn").
- **Tranh là tùy chọn**: thực thể không có `image`, hoặc chưa tải được gói tranh, thì thẻ dạy vẫn hiện đủ chữ, tiếng đọc và nghĩa tiếng Anh; bài `pickImage` của thực thể đó bị bỏ qua hoặc thay bằng `listenPick`, không làm hỏng bài.
- Tranh có `alt` song ngữ (nghĩa tiếng Anh hoặc tiếng Việt theo giao diện) cho trình đọc màn hình. **Không dùng tên tiếng Việt làm `alt`** ở bài `pickImage`, vì sẽ lộ đáp án.
- 49 từ cũ: chỉ gắn tranh cho từ cụ thể (con vật, đồ vật, người). Từ trừu tượng ("xin lỗi", "tôi") không cần tranh.

### 5.6 Âm thanh

- Dựng sẵn bằng VieNeu-TTS (skill `dung-am-thanh`). Unit 0 chỉ có **một gói giọng Bắc cho mỗi unit** (`u0a-north` …). Trình phát hiện luôn tải gói theo miền người học chọn, nên phải thêm ngoại lệ: unit Nhập môn luôn dùng `north` (*quyết định của tôi*; không dựng 3 gói giống hệt nhau).
- **Phần chữ, vần và tiếng của Unit 0 đọc mẫu giọng Bắc** (chữ viết khớp giọng Bắc nhất, sách lớp 1 cũng theo chuẩn này). Ở chỗ miền Nam hoặc miền Trung đọc khác (vd. "an/ang", "v/d", "tr/ch"…), có `regionNote` hiện trên thẻ dạy ("Miền Nam đọc là…"). Từ unit 1 trở đi vẫn theo miền người học chọn như hiện nay.
- Tên chữ theo âm ("bờ") cần tệp riêng cho mỗi `Letter`.
- Duyệt theo đợt **bằng người nghe** (5.1), không dựa vào cổng WER tự động cho tiếng đơn.

### 5.7 Người mới, người cũ và vượt Unit 0

- **Onboarding (M11)** thêm câu "Bạn mới bắt đầu hoàn toàn?". Trả lời **có** thì bắt đầu ở Unit 0. Trả lời **không** thì làm bài xếp lớp như hiện nay và **Unit 0 coi như đã vượt**.
- **Người học hiện có: tính lúc chạy, không ghi dữ liệu** (*quyết định của tôi*). Quy tắc: nếu người học có tiến độ ở bất kỳ bài nào của unit 1–3, hoặc đã vượt unit nào trong số đó, thì `nextLesson` **bỏ qua các unit Nhập môn** khi chọn bài tiếp theo. Hiện `nextLesson` trong `apps/mfe-path/src/path/pathModel.ts` lấy bài chưa xong đầu tiên theo thứ tự khóa, nên quy tắc này là bắt buộc. **Không** dùng `passTestOut` để đánh dấu, vì hàm này cộng XP và mở huy hiệu `testout` (`packages/state/src/badges.ts`): mọi người cũ sẽ nhận XP và huy hiệu không xứng. Tính lúc chạy cũng tránh lỗi cài mới hoặc khôi phục tài khoản khi tiến độ chưa đồng bộ về kịp. Câu trả lời onboarding "không, tôi đã biết chút ít" được lưu thành một cờ trong hồ sơ, và cờ này cũng làm `nextLesson` bỏ qua Nhập môn.
- **Người đã qua onboarding nhưng chưa học bài nào** (chưa từng thấy câu hỏi mới): coi như người mới, nên "Học tiếp" dẫn vào Unit 0. Họ vẫn vượt được bằng bài kiểm tra (*quyết định của tôi*: nhóm này chưa học gì nên bắt đầu từ đầu là hợp lý).
- Unit 0 vẫn mở để ai cũng vào học lại được (lộ trình không khóa bài).
- Mỗi đợt của Unit 0 có bài kiểm tra để vượt.

### 5.8 Kiểm thử (tối thiểu người viết phải có)

- Test schema: mọi JSON khóa học (unit 0–3, kho chữ, vần, tiếng, tranh) qua Zod; mọi mã tham chiếu đều tồn tại; `pickImage` chỉ trỏ tới thực thể có `image`.
- Test chèn thẻ dạy: từ chỉ được dạy một lần, ở lần đầu theo thứ tự khóa; không chèn trùng khi đã có `teach` tay.
- Test `assemble`: đúng khi đủ ba mảnh đúng mã, sai khi lệch một mảnh; mảnh nhiễu chỉ lấy từ thứ đã học trước đó.
- Test di trú tiến độ: người có tiến độ unit 1 thì không bị đẩy về Unit 0; người mới chọn "mới hoàn toàn" thì bắt đầu ở bài đầu Unit 0.
- Test thẻ dạy khi thiếu tranh hoặc offline.
- e2e: đi một bài Unit 0 từ đầu đến cuối; a11y (axe) cho thẻ dạy và bài ghép tiếng; `size-limit` không tăng gói đầu vì tranh.

## 6. Để lại cho người viết kế hoạch và người làm

**Người làm dự kiến là Codex** (người dùng nói 03/12). Vì vậy kế hoạch phải tự đủ: mỗi bước ghi rõ tệp, lệnh kiểm (`pnpm build`, `pnpm test`, `pnpm lint:boundaries`, size-limit) và tiêu chí xong; không dựa vào ngữ cảnh của phiên trò chuyện này.

- Thứ tự bài chi tiết và danh sách khoảng 150 vần, tiếng ví dụ cho từng vần (soạn nháp, người bản ngữ duyệt).
- Tên trường cụ thể và vị trí tệp dữ liệu mới trong `packages/content/src/data/course/`.
- Giao diện cụ thể của thẻ dạy và bài ghép tiếng (kéo thả hay chạm chọn; phải dùng được bằng bàn phím và trình đọc màn hình), theo `docs/thiet-ke/NGUYEN-TAC-UI-UX.md`. Phần trang trí game hóa để dự án 2.
- `listenPick` gộp vào `listen` hay tách loại riêng.
- Phân phối manifest tranh qua Gateway hay kho tĩnh, miễn giống cơ chế gói âm thanh.
- Dự án 5 sẽ quyết nội dung có chuyển vào cơ sở dữ liệu hay không. Dự án này giữ nội dung là JSON trong `packages/content`.

## 7. Nguồn đã tham khảo

- Chương trình: QĐ 26/2006/QĐ-BGDĐT; TT 28/2018/TT-BGDĐT.
- Basic Vietnamese (Michigan State University Libraries, openbooks.lib.msu.edu/vietnamese).
- Vietnamese Pronunciation (University of Hawaii Press).
- Reading & Writing Vietnamese (Tuttle).
- Berkeley SSEAS, Vietnamese Introductory.
- Fluent Emoji: github.com/microsoft/fluentui-emoji (MIT).
