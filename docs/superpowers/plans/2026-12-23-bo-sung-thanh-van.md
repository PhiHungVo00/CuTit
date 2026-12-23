# Bổ sung Nhập môn: ghép tiếng, dấu thanh, vần

Chủ dự án duyệt 23/12/2026 ("ok làm hết đi mà nhớ giao diện thì giao codex"). Nối tiếp
`specs/2026-12-03-hoc-tu-dau-co-hinh-design.md` mục 5.1 và Task 10–13 của `plans/2026-12-03-hoc-tu-dau-co-hinh.md`.
Tham chiếu phạm vi vần: danh mục bài Tiếng Việt 1 (Kết nối tri thức), chỉ lấy danh sách vần; tiếng ví dụ do dự án tự chọn.

## Kết quả cần có

Thứ tự chương trên lộ trình: `u0a` Nguyên âm → `u0b` Dấu thanh → `u0c` Phụ âm → `u0d`, `u0e`, `u0f`, `u0g` (vần) → `u1`…
Bản thiết kế cũ gộp vần vào 0d/0e; ở đây tách thành bốn chương để mỗi chương 6–14 bài và có bài vượt riêng.

| Chương | Tên / titleEn | Bài | Nội dung |
|---|---|---|---|
| u0b | Dấu thanh / Tones | 5 | 6 thanh |
| u0d | Vần dễ / Simple rhymes | 12 | 35 vần kết thúc bằng m, n, i, y, o, u |
| u0e | Vần có c, t, p, nh, ch, ng / Rhymes with final stops | 14 | 41 vần |
| u0f | Vần có nguyên âm đôi / Double-vowel rhymes | 11 | 26 vần |
| u0g | Vần có âm đệm / Rhymes with a glide | 6 | 13 vần |

Ngoài phạm vi: tập viết (chủ dự án đã chốt không làm), gõ chính tả, tranh mới (thẻ không tranh vẫn chạy).

## Phân việc

- **A, B, C, E: logic và nội dung** → OpenCode theo `/channel_private/model-routing.md`.
- **D: giao diện** → **Codex** (`gpt-6.2-sol`, medium). Codex hết hạn mức thì phần D chờ, không chuyển model khác.
- Claude rà từng phần, chạy kiểm thử, làm bước git.

## A. Logic chọn nhiễu và mảnh ghép (làm trước nội dung, TDD)

Tệp: `packages/content/src/course/intro.ts`, `packages/exercises/src/build.ts`.

1. "Đã học trước" hiện suy từ số trong mã (`numericId`). Mã mới của u0b lớn hơn mã của u0c nhưng học trước, nên
   cách đó sai. Đổi sang thứ tự lần đầu xuất hiện trong khóa (duyệt `getCourse().units` theo thứ tự). Mục không nằm trong bài nào
   (vd. `y2` ò, `y3` bo) phải tiếp tục dùng được làm nhiễu cho u0a như hiện nay.
2. `introPieceIds` so mã `l*` với `r*` bằng cùng một số. Tách ra; vần chưa học không được làm mảnh ghép của tiếng trước đó.
3. Vần đầu tiên (`an`) chưa có vần nào học trước: bù vần gần nhất như cách chữ cái đang bù, để luôn có ít nhất 3 lựa chọn.
   Vần cùng bài phải được ưu tiên làm nhiễu (an / ăn / ân).
4. Tiếng thuộc bộ thanh (`TONE_SETS`): nhiễu ưu tiên **cùng âm đầu, cùng vần, khác thanh**, kể cả tiếng chưa học trong cùng bộ.
5. Ghép tiếng: khi âm đầu thuộc nhóm c/k/q, g/gh, ng/ngh và chữ kia đã học, mảnh nhiễu luôn có chữ cùng âm khác cách viết.
   Đây là chỗ luyện luật chính tả. Kết quả chấm giữ cách so mã hiện có.
6. Nhiễu của `listenPick` vần không được đọc giống đáp án. Mở rộng `rimeSound`/`introSoundKey` của PR #330 cho `kind: 'rime'`:
   - mọi miền: iêu/yêu, iên/yên;
   - Bắc: ưu/iu, ươu/iêu;
   - Trung, Nam: cuối ng≡n, c≡t (đã có); inh≡in, ênh≡ên, ich≡it, êch≡êt; iêm≡im, iêp≡ip, iêu≡iu, uôi≡ui, ươi≡ưi, uôm≡um, ươm≡ưm.
   Nhóm này chỉ để **tránh hỏi mẹo**, không phải để chấm phát âm. Nếu loại nhiễu làm còn dưới 3 lựa chọn thì lấy vần khác đã học.

Test bắt buộc: mỗi `listenPick`/`pickImage`/`assemble` của mọi chương Nhập môn, ở cả 3 miền, có ít nhất 3 lựa chọn khác nhau
(mảnh âm đầu và vần của `assemble` được phép ít hơn khi chưa học đủ), đúng một đáp án, không có nhiễu đồng âm khi nghe.

## B. Thêm Ghép tiếng và đọc to vào Phụ âm (u0c)

Cuối mỗi bài u0c thêm: `assemble` cho hai tiếng dạy sau cùng của bài (bài `q, qu` một tiếng), rồi một `tone` đọc to tiếng cuối cùng.
Giữ nguyên mã bài, thứ tự và các mục cũ. Không thêm `assemble` vào u0a, vì ở đó b và c chưa được dạy. Giữ `testOut`.

## C. Nội dung mới

Mã mới: tiếng từ `y29`, vần `r1` (`an`, đã có) đến `r115` theo đúng thứ tự bảng dưới. Mã đã có thì dùng lại. Mọi chữ NFC, dấu thanh
đặt kiểu "khỏe, hủy". Mục mới để `reviewed: true` vì Claude rà bảng này trước khi đưa vào và chủ dự án duyệt qua ảnh.

### u0b Dấu thanh

| Bài | Tên | Tiếng (nghĩa lấy từ `toneSets.json`) |
|---|---|---|
| u0bl1 | Ngang, huyền, sắc | ma, mà, má |
| u0bl2 | Hỏi, ngã, nặng | mả, mã, mạ |
| u0bl3 | la, là, lá, lạ | la, là, lá, lạ (`lá` = `y8`) |
| u0bl4 | ca, cà, cá, cả | ca, cà, cá, cả (`cá` = `y4`) |
| u0bl5 | Ôn 6 thanh | nghe chọn đủ ma, mà, má, mả, mã, mạ rồi đọc to mà, má, mạ; không có thẻ dạy |

Bài 1–4: mỗi tiếng `teach` → `listenPick`; cuối bài hai `tone` (hai tiếng cuối). `testOut`: `listenPick` ma, mà, má, mả, mã, mạ, là, lạ.

### Khuôn bài vần

Mỗi vần: `teach` vần → `listenPick` vần → `teach` tiếng ví dụ → `assemble` tiếng đó. Cuối bài một `tone` đọc to tiếng ví dụ cuối.
Tên bài là danh sách vần. `testOut` mỗi chương 12 câu, rải đều các bài: 6 `listenPick` vần, 6 `assemble`.

### u0d Vần dễ

| Bài | Vần | Tiếng ví dụ (thanh, nghĩa) |
|---|---|---|
| u0dl1 | an, ăn, ân | b + an = **bàn** (huyền, table); kh + ăn = **khăn** (ngang, towel); c + ân = **cân** (ngang, scales) |
| u0dl2 | on, ôn, ơn | n + on = **nón** (sắc, conical hat); b + ôn = **bốn** (sắc, four); s + ơn = **sơn** (ngang, paint) |
| u0dl3 | en, ên, in, un | đ + en = **đèn** (huyền, lamp); n + ên = **nến** (sắc, candle); p + in = **pin** (ngang, battery); b + un = **bún** (sắc, rice noodles) |
| u0dl4 | am, ăm, âm | c + am = **cam** (ngang, orange); t + ăm = **tắm** (sắc, to bathe); n + âm = **nấm** (sắc, mushroom) |
| u0dl5 | om, ôm, ơm | nh + om = **nhóm** (sắc, group); t + ôm = **tôm** (ngang, shrimp); c + ơm = **cơm** (ngang, cooked rice) |
| u0dl6 | em, êm, im, um | k + em = **kem** (ngang, ice cream); đ + êm = **đêm** (ngang, night); ch + im = **chim** (ngang, bird); ch + um = **chùm** (huyền, bunch) |
| u0dl7 | ai, ay, ây | t + ai = **tai** (ngang, ear); t + ay = **tay** (ngang, hand); c + ây = **cây** (ngang, tree) |
| u0dl8 | oi, ôi, ơi | v + oi = **voi** (ngang, elephant); m + ôi = **môi** (ngang, lips); b + ơi = **bơi** (ngang, to swim) |
| u0dl9 | ui, ưi | m + ui = **mũi** (ngã, nose); g + ưi = **gửi** (hỏi, to send) |
| u0dl10 | ao, eo | s + ao = **sao** (ngang, star); m + eo = **mèo** (huyền, cat) |
| u0dl11 | au, âu, êu | r + au = **rau** (ngang, vegetables); tr + âu = **trâu** (ngang, buffalo); l + êu = **lều** (huyền, tent) |
| u0dl12 | iu, ưu | r + iu = **rìu** (huyền, axe); l + ưu = **lựu** (nặng, pomegranate) |

### u0e Vần có c, t, p, nh, ch, ng

| Bài | Vần | Tiếng ví dụ (thanh, nghĩa) |
|---|---|---|
| u0el1 | ac, ăc, âc | b + ac = **bác** (sắc, older uncle or aunt); m + ăc = **mặc** (nặng, to wear); g + âc = **gấc** (sắc, gac fruit) |
| u0el2 | oc, ôc | s + oc = **sóc** (sắc, squirrel); ∅ + ôc = **ốc** (sắc, snail) |
| u0el3 | uc, ưc | c + uc = **cúc** (sắc, chrysanthemum); m + ưc = **mực** (nặng, squid; ink) |
| u0el4 | at, ăt, ât | h + at = **hát** (sắc, to sing); m + ăt = **mắt** (sắc, eye); m + ât = **mật** (nặng, honey) |
| u0el5 | ot, ôt, ơt | ng + ot = **ngọt** (nặng, sweet); c + ôt = **cột** (nặng, pole); ∅ + ơt = **ớt** (sắc, chili) |
| u0el6 | et, êt, it | v + et = **vẹt** (nặng, parrot); h + êt = **hết** (sắc, finished; all gone); m + it = **mít** (sắc, jackfruit) |
| u0el7 | ut, ưt | b + ut = **bút** (sắc, pen); m + ưt = **mứt** (sắc, candied fruit) |
| u0el8 | ap, ăp, âp | th + ap = **tháp** (sắc, tower); c + ăp = **cặp** (nặng, bag; pair); t + âp = **tập** (nặng, to practise) |
| u0el9 | op, ôp, ơp | h + op = **họp** (nặng, to have a meeting); h + ôp = **hộp** (nặng, box); l + ơp = **lớp** (sắc, class) |
| u0el10 | ep, êp, ip, up | d + ep = **dép** (sắc, sandals); b + êp = **bếp** (sắc, kitchen; stove); k + ip = **kịp** (nặng, in time); ch + up = **chụp** (nặng, to take a photo) |
| u0el11 | anh, ênh, inh | ch + anh = **chanh** (ngang, lime); b + ênh = **bệnh** (nặng, illness); k + inh = **kính** (sắc, glasses) |
| u0el12 | ach, êch, ich | s + ach = **sách** (sắc, book); ∅ + êch = **ếch** (sắc, frog); l + ich = **lịch** (nặng, calendar) |
| u0el13 | ang, ăng, âng | v + ang = **vàng** (huyền, yellow; gold); tr + ăng = **trăng** (ngang, moon); t + âng = **tầng** (huyền, floor (of a building)) |
| u0el14 | ong, ông, ung, ưng | b + ong = **bóng** (sắc, ball); s + ông = **sông** (ngang, river); th + ung = **thùng** (huyền, box; bin); tr + ưng = **trứng** (sắc, egg) |

### u0f Vần có nguyên âm đôi

| Bài | Vần | Tiếng ví dụ (thanh, nghĩa) |
|---|---|---|
| u0fl1 | ia, ua, ưa | đ + ia = **đĩa** (ngã, plate); c + ua = **cua** (ngang, crab); s + ưa = **sữa** (ngã, milk) |
| u0fl2 | iêc, iên, iêp | v + iêc = **việc** (nặng, work); b + iên = **biển** (hỏi, sea); th + iêp = **thiệp** (nặng, greeting card) |
| u0fl3 | iêng, iêm, yên | t + iêng = **tiếng** (sắc, language; sound); t + iêm = **tiệm** (nặng, shop); ∅ + yên = **yến** (sắc, swiftlet) |
| u0fl4 | iêt, iêu, yêu | v + iêt = **viết** (sắc, to write); d + iêu = **diều** (huyền, kite); ∅ + yêu = **yếu** (sắc, weak) |
| u0fl5 | uôi, uôm | ch + uôi = **chuối** (sắc, banana); b + uôm = **buồm** (huyền, sail) |
| u0fl6 | uôc, uôt | th + uôc = **thuốc** (sắc, medicine); ch + uôt = **chuột** (nặng, mouse) |
| u0fl7 | uôn, uông | m + uôn = **muốn** (sắc, to want); ch + uông = **chuông** (ngang, bell) |
| u0fl8 | ươi, ươu | b + ươi = **bưởi** (hỏi, pomelo); h + ươu = **hươu** (ngang, deer) |
| u0fl9 | ươc, ươt | n + ươc = **nước** (sắc, water); ∅ + ươt = **ướt** (sắc, wet) |
| u0fl10 | ươm, ươp | b + ươm = **bướm** (sắc, butterfly); m + ươp = **mướp** (sắc, luffa) |
| u0fl11 | ươn, ương | v + ươn = **vườn** (huyền, garden); đ + ương = **đường** (huyền, road; sugar) |

### u0g Vần có âm đệm

| Bài | Vần | Tiếng ví dụ (thanh, nghĩa) |
|---|---|---|
| u0gl1 | oa, oe | h + oa = **hoa** (ngang, flower); kh + oe = **khỏe** (hỏi, healthy) |
| u0gl2 | oan, oăn | t + oan = **toán** (sắc, maths); x + oăn = **xoăn** (ngang, curly) |
| u0gl3 | oat, oăt | th + oat = **thoát** (sắc, to escape); ng + oăt = **ngoặt** (nặng, to turn sharply) |
| u0gl4 | oai, uê, uy | x + oai = **xoài** (huyền, mango); h + uê = **huệ** (nặng, tuberose); h + uy = **hủy** (hỏi, to cancel) |
| u0gl5 | uân, uât | t + uân = **tuần** (huyền, week); l + uât = **luật** (nặng, law) |
| u0gl6 | uyên, uyêt | th + uyên = **thuyền** (huyền, boat); t + uyêt = **tuyết** (sắc, snow) |

### Ghi chú miền (`regionNote` / `regionNoteEn`, một câu ngắn)

- Vần cuối `n` và `ng` sau a, ă, â, ươ, uô: "Miền Nam đọc an gần giống ang." (thay vần cho đúng).
- Vần cuối `t` và `c` sau a, ă, â, ươ, uô: tương tự (at / ac).
- `ưu`, `ươu`: "Nhiều người miền Bắc đọc gần giống iu / iêu."
- Tiếng có thanh ngã trong u0b: "Miền Nam đọc ngã gần giống hỏi." `Syllable` chưa có trường ghi chú; hiện qua phần mô tả thanh ở mục D.
- Các vần khác không ghi chú.

Test nội dung: ghép âm đầu + vần + thanh của mọi tiếng ra đúng `text`; mỗi vần `r1`–`r115` được dạy đúng một lần; mỗi tiếng có nghĩa;
tiếng cuối c/t/p/ch chỉ mang sắc hoặc nặng; mỗi chương có `testOut` đúng số câu. Hàm ghép chữ chỉ nằm trong test, không đưa vào app.
Cập nhật các test, e2e và công cụ đang chốt cứng danh sách chương hay số lượng (tìm `u0a|u0c`), không nới lỏng ý nghĩa của test.

## D. Giao diện (Codex)

Đọc `docs/thiet-ke/QUY-TAC-CHU-DU-AN.md` và `QUY-TAC-MOBILE.md`. Dùng lại lớp và thành phần đang có, không vượt trần CSS hay JS.

1. **Thẻ dạy tiếng** (`TeachCard`): dưới chữ to có dòng tách tiếng gồm âm đầu, vần, tên thanh (vd. "b + an + huyền"). Tiếng không có âm đầu thì bỏ phần đó.
2. **Thẻ dạy thanh**: với tiếng thuộc `TONE_SETS` nằm trong chương Dấu thanh, thêm tên thanh, mô tả ngắn và đường nét giọng
   (`tones.json`; dùng lại `ContourChart` nếu không kéo thêm gói nặng). Ngã có thêm câu về giọng miền Nam. Đủ vi và en.
3. **Thẻ dạy vần**: chữ vần to, nút nghe, ghi chú miền nếu có.
4. **Ghép tiếng**: khi chọn đủ mảnh và kiểm tra, hiện tiếng hoàn chỉnh lớn. Sai vì c/k, g/gh, ng/ngh thì hiện câu luật chính tả có sẵn
   (`spellingNote`). Kiểm chữ dài (ngh, uyên, oăt) ở màn 320 px và mục chạm từ 44 px.
5. **Lộ trình**: kiểm bộ chọn chương và bản đồ khi có 7 chương Nhập môn, bài đang học vẫn hiện ngay khi mở. Biểu tượng chương theo bộ icon của app, không emoji.

Chụp Pixel 7 và desktop, vi và en: lộ trình, thẻ thanh, thẻ vần, thẻ tiếng, ghép tiếng (chưa chọn, đúng, sai luật c/k). Có ảnh trước và sau cho màn đã có.

## E. Kiểm và phát hành

- `pnpm build`, `pnpm test`, `pnpm lint:boundaries`, size, e2e, a11y; skill `kiem-truoc-khi-gop`.
- Người đang học u1–u3 không bị "Học tiếp" kéo về chương mới; người đã xong u0c vẫn giữ tiến độ.
- Nội dung tăng: gói đầu của host-shell không tăng. Vượt trần nào thì dừng và báo, không tự nâng.
- Âm thanh: skill `dung-am-thanh` cho 5 chương mới ở 3 miền, **sau khi** thread "Review full CuTit project status" dựng xong lượt hiện tại
  (cùng một máy chủ TTS và cùng danh sách gói trên máy chủ). Vần đọc rời dễ sai: nghe kiểm bằng bước tự động và liệt kê vần bị loại.
- PR đổi giao diện: chờ chủ dự án duyệt ảnh rồi mới gộp. Phát hành kho bài (bản tiếp theo) sau khi gộp và có âm thanh.
