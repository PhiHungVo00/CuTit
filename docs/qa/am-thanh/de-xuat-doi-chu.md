# Đề xuất đổi chữ cho câu gói "chung" còn bị loại (sau bản nội dung 8)

26/12/2026. **Chưa đổi nội dung, chưa phát hành**: danh sách chờ chủ dự án duyệt.

> Số liệu dưới đây là của ngày 26/12. Tới 27/12 còn 59 lượt câu dùng giọng máy (Bắc 5, Trung 40, Nam 14), xem `docs/nhat-ky/viec/2026-12-27-tts-het-giong-may.md`. Trước khi đổi chữ, đối chiếu lại câu nào vẫn còn bị loại.

## Số liệu

Còn 106 câu khác nhau bị loại ít nhất ở một miền:

| Miền | Bị loại |
|---|---|
| Bắc | 33 |
| Trung | 77 |
| Nam | 69 |

Cột "Miền": B = Bắc, T = Trung, N = Nam. Cột "Máy nghe" ghi một lần nghe tiêu biểu, ngắn gọn.

## Vì sao không thể đổi chữ hết

Phần lớn lỗi ở Trung và Nam không do câu khó. Máy nghe (Whisper) nghe giọng địa phương thành chữ khác, ví dụ:

| Câu | Máy nghe |
|---|---|
| cháu chào bác | chậu trao bạc |
| ni | này |
| mô | mua |

Đổi chữ chỉ giúp nhóm **C** (câu dài, nhiều từ hiếm). Hai nhóm còn lại cần cách khác:

| Nhóm | Là gì | Đề xuất |
|---|---|---|
| **C**, 51 câu | Câu dài: tình huống, kính ngữ, mô tả | Đổi chữ theo bảng C: rút gọn, tách 2 câu, bỏ đầu đề và ngoặc |
| **T**, 41 câu | Từ hoặc cụm ngắn là chính bài học (bột ngọt, rẽ trái, bún chả, bưu điện…) | **Giữ chữ.** Cách 1 (đề xuất): kiểm lại riêng nhóm này bằng STT Gemini gói miễn phí (Gateway đã có `--provider gemini`, chỉ dùng để nghe kiểm, giọng vẫn là VieNeu). Cách 2: để máy đọc bằng giọng của máy như hiện nay. |
| **Đ**, 13 câu | Câu dạy từ địa phương (ni, mô, chi, trái, thơm, mạ) | **Giữ chữ.** Đề xuất: khi so, coi các cặp ni = này, mô = đâu, chi = gì, mạ = mẹ là khớp. Whisper luôn viết lại thành từ phổ thông. Chỉ áp dụng cho đúng các cặp này, không nới chỗ khác. |
| Tên riêng "Bé Cu Tít" | Câu 87 | **Giữ tên.** Đề xuất: khi so, bỏ qua đúng cụm tên riêng trong danh sách tên của app. Phần còn lại vẫn phải khớp. |

Cách T1 và cách Đ đều đổi luật kiểm, nên cần chủ dự án duyệt riêng.

## C. Câu đề xuất đổi chữ

Nguyên tắc đổi chữ:
- Giữ người nói, người nghe và từ xưng hô (mục đích bài kính ngữ).
- Giữ các từ kính ngữ cốt lõi (thưa, ạ, kính, xin phép).
- Bỏ hoặc thay từ hiếm làm máy nghe sai (xơi, dồi dào, rà soát, vì kèo).
- Tách câu dài thành 2 câu.

| # | Miền | Câu hiện tại | Máy nghe | Đề xuất |
|---|---|---|---|---|
| 1 | BTN | Dạ thưa Cụ, cháu xin phép dâng chén trà sen kính mời Cụ xơi nước ạ! | …dâng chén **trả** sen… cụ **sới** nước | Dạ thưa Cụ, cháu xin phép mời Cụ dùng chén trà sen ạ! |
| 2 | BTN | Dạ thưa Ông Bà, cháu mới đi học về, cháu kính chúc Ông Bà dồi dào sức khỏe ạ! | …**rồi giáo** sức khỏe | Dạ thưa Ông Bà, cháu đi học về ạ. Cháu kính chúc Ông Bà mạnh khỏe ạ! |
| 10 | BTN | Dạ thưa Ông, … kính chúc Ông dồi dào sức khỏe ạ! | …**rồi rào** sức khỏe | Dạ thưa Ông, cháu đi học về ạ. Cháu kính chúc Ông mạnh khỏe ạ! |
| 33 | BTN | Dạ thưa Bà, … kính chúc Bà dồi dào sức khỏe ạ! | …**vụ giao** sức khỏe | Dạ thưa Bà, cháu đi học về ạ. Cháu kính chúc Bà mạnh khỏe ạ! |
| 3 | BTN | Cháu chào Bác ạ! Bác sang chơi xơi nước với bố cháu nhé ạ! | bác sang chơi **sôi** nước | Cháu chào Bác ạ! Mời Bác vào uống nước với bố cháu ạ! |
| 8 | BTN | Cháu chào Bác ạ! Bác sang chơi xơi nước với gia đình cháu nhé ạ! | **sơi** nước | Cháu chào Bác ạ! Mời Bác vào uống nước với gia đình cháu ạ! |
| 4 | BTN | Chị chào em nhé! Chiều nay chị em mình cùng ra đình làng xem múa lân nghen! | **gia đình làng** xem **muối lần** | Chị chào em nhé! Chiều nay hai chị em mình đi xem múa lân nha! |
| 5 | BTN | Tôi xin phép được gửi biên bản họp đình làng đến anh để anh rà soát giúp ạ. | anh **giả xóa** giúp | Tôi xin phép gửi anh biên bản cuộc họp. Nhờ anh xem lại giúp ạ. |
| 9 | BTN | …đến anh/chị/bác để anh/chị/bác rà soát giúp ạ. | anh **trên trị trên** bác | Tách 3 câu riêng như #5 (anh / chị / bác); bỏ dấu "/" khỏi câu đọc |
| 11 | BTN | …đến chị để chị rà soát giúp ạ. | chị **ra xót** | Tôi xin phép gửi chị biên bản cuộc họp. Nhờ chị xem lại giúp ạ. |
| 6 | BTN | Kính thưa quý vị quan viên hai họ và bà con chòm xóm, tôi xin phép được khai mạc hội làng! | **chồng** xóm / **khai mạc khu lạng** | Kính thưa quý vị và bà con lối xóm, tôi xin phép khai mạc hội làng! |
| 7 | BTN | A di đà Phật, bạch Thầy cho con xin phép được cúng dường hoa quả thanh tịnh lên Tam Bảo ạ! | **Aji Đà Phận** … **tâm bảo** | A di đà Phật. Bạch Thầy, con xin phép dâng hoa quả lên chùa ạ! |
| 32 | BT | Cháu chào Chú ạ, hôm nay Chú ra đình làng xem hội rước kiệu có vui không ạ? | **chủ** ra **Đinh Lan** … **rượt kiều** | Cháu chào Chú ạ! Hôm nay Chú đi xem hội làng có vui không ạ? |
| 34 | T | Dạ cháu chào Cô ạ, Cô mới đi chợ làng về có mua bánh đúc lạc không Cô? | **chậu trao** cô … **bệnh** đúc | Dạ cháu chào Cô ạ! Cô đi chợ về rồi ạ? |
| 35 | T | Con thưa Bố Mẹ, con xin phép được chuẩn bị mâm cơm chiều gia đình ạ! | **món** cơm **phiêu** | Con thưa Bố Mẹ, con xin phép đi dọn cơm ạ! |
| 51 | TN | Con thưa Bố, … mâm cơm chiều gia đình ạ! | **mấm cấm chiêu** | Con thưa Bố, con xin phép đi dọn cơm ạ! |
| 85 | T | Con thưa Mẹ, … mâm cơm chiều gia đình ạ! | **mắm cấm chiêu** | Con thưa Mẹ, con xin phép đi dọn cơm ạ! |
| 36 | TN | Bác chào cháu nhé, cháu ngoan lắm, lại đây bác cho quả thị thơm của vườn đình! | quả **thi thớm** của **Vương Đinh** | Bác chào cháu nhé! Cháu ngoan lắm, lại đây bác cho quả cam! |
| 47 | TN | Chú chào cháu nhé, … chú cho quả thị thơm của vườn đình! | **quả thịt** thơm | Chú chào cháu nhé! Cháu ngoan lắm, lại đây chú cho quả cam! |
| 49 | TN | Cô chào cháu nhé, … cô cho quả thị thơm của vườn đình! | **Phương Đình** | Cô chào cháu nhé! Cháu ngoan lắm, lại đây cô cho quả cam! |
| 37 | TN | Em kính chào Thầy ạ, thưa Thầy bài giảng về phong tục làng xã hôm nay rất sâu sắc ạ! | **phóng tục lan xà** | Em kính chào Thầy ạ! Bài học hôm nay rất hay ạ! |
| 46 | TN | Em kính chào Thầy Cô ạ, … | **xấu sắc** | Em kính chào Thầy Cô ạ! Bài học hôm nay rất hay ạ! |
| 52 | TN | Em kính chào Cô ạ, … | **lan xạo** | Em kính chào Cô ạ! Bài học hôm nay rất hay ạ! |
| 38 | T | Thầy khen em hôm nay đã có tinh thần tìm hiểu sâu về di sản văn hóa dân tộc nhé! | **khẽng** … **tỉnh thân** … **hiệu xấu** | Thầy khen em hôm nay học rất chăm nhé! |
| 48 | T | Cô khen em hôm nay đã có tinh thần tìm hiểu sâu về di sản văn hóa dân tộc nhé! | **Quốc Khen** … **dí sản** | Cô khen em hôm nay học rất chăm nhé! |
| 39 | TN | Em chào anh, anh cho em hỏi thăm đường vào sân đình làng mình với ạ! | **xuân Đinh Lan** | Em chào anh! Anh cho em hỏi đường ra đình làng với ạ! |
| 53 | T | Em chào chị, chị cho em hỏi thăm đường vào sân đình làng mình với ạ! | **thấm gương** | Em chào chị! Chị cho em hỏi đường ra đình làng với ạ! |
| 40 | T | Chị ơi, em chào chị! Chị cho em gửi lời hỏi thăm sức khỏe gia đình mình nhé ạ! | gia đình **Minh Nhạc** | Chị ơi, em chào chị! Em chúc cả nhà chị mạnh khỏe ạ! |
| 41 | T | Anh chào em, em cứ ngồi nghỉ chân uống bát nước chè xanh rồi ta cùng làm việc nhé! | **nghỉ chẳng** uống **bạc** nước **tre sánh** | Anh chào em! Em ngồi nghỉ uống nước đã nhé! |
| 45 | T | Anh chào em, em cứ ngồi nghỉ chân uống bát nước chè xanh nhé! | như trên | Anh chào em! Em ngồi nghỉ uống nước đã nhé! |
| 50 | T | Chị chào em, em cứ ngồi nghỉ chân uống bát nước chè xanh nhé! | **nghỉ chấm** … **tre** xanh | Chị chào em! Em ngồi nghỉ uống nước đã nhé! |
| 42 | TN | Cậu ơi, chiều mát ra sân đình đá bóng và thả diều với tớ không nào? | **chiêu mạc** … thả **diêu** | Cậu ơi, chiều nay đi đá bóng với tớ không? |
| 43 | TN | Dạ cháu chào Thím ạ, Thím đã chuẩn bị nếp hương gói bánh chưng ăn Tết chưa ạ? | **thịm** … **bành trứng** | Dạ cháu chào Thím ạ! Thím gói bánh chưng chưa ạ? |
| 44 | TN | Báo cáo đồng chí, công tác tu bổ vì kèo mái đình và sân gạch cổ đã hoàn tất chu đáo. | **tu bộ phi keo** … **hoàn tức** | Báo cáo đồng chí, việc sửa mái đình đã xong ạ. |
| 88 | N | Chào bạn, mình rất vui được làm quen với bạn tại ngày hội làng hôm nay nhé! | hội **lặng** | Chào bạn, mình rất vui được làm quen với bạn nhé! |
| 31 | BTN | Chị ơi, dứa bao nhiêu tiền một quả? | **sửa** / **chứa** bao nhiêu | Chị ơi, quả dứa này bao nhiêu tiền ạ? |
| 103 | N | Quả dứa này bao nhiêu tiền | **Qua dưới** này | Chị ơi, quả dứa này giá bao nhiêu? |
| 76 | TN | Gặp bạn mới — Chị ấy tên là gì? | **Cảm ơn mọi người** / **Cái** bạn mới | Chỉ đọc câu hỏi: "Chị ấy tên là gì?" (đầu đề "Gặp bạn mới" là chữ hiển thị, không đọc) |
| 77 | TN | Gặp bạn mới — Chị ấy tên là chi? | **chia tên là Trí** | Chỉ đọc: "Chị ấy tên là chi?" (kèm luật Đ) |
| 78 | TN | Gặp bạn mới — Nam gọi Lan là gì? | **Gặp bàn 10** | Chỉ đọc: "Nam gọi Lan là gì?" |
| 79 | TN | Gặp bạn mới — Nam gọi Lan là chi? | **Gặp bàn mưỡi** | Chỉ đọc: "Nam gọi Lan là chi?" (kèm luật Đ) |
| 82 | T | Đi chợ mua dứa — Mai mua mấy quả? | **Đi chờ muối giữa** | Chỉ đọc: "Mai mua mấy quả dứa?" |
| 74 | T | Bạn (nam, 22 tuổi) mới quen Mai, bạn cùng lớp 22 tuổi. | **Bảng** Nam … **mời** quen | Bạn là nam, hai mươi hai tuổi. Bạn mới quen Mai, cùng lớp, cùng tuổi. |
| 75 | T | Bạn (nam, 30 tuổi) gọi món với một nam phục vụ 19 tuổi. | **Bàn** nam … phục vụ **mới 9** tuổi | Bạn là nam, ba mươi tuổi. Bạn gọi món với anh phục vụ mười chín tuổi. |
| 86 | T | Bạn (nữ, 20 tuổi) gặp Nam (nam, 26 tuổi) ở câu lạc bộ. | **Bảng nữ** (cắt ngang) | Bạn là nữ, hai mươi tuổi. Bạn gặp Nam, hai mươi sáu tuổi, ở câu lạc bộ. |
| 80 | T | Hai mươi nghìn một quả, em ạ. | 20 nghìn một quả **ấy mà** | Hai mươi nghìn một quả nhé em. |
| 81 | T | Được. Em mua mấy trái? | em mua **máy cháy** | Được em. Em mua mấy trái? (kèm luật Đ cho "trái") |
| 83 | T | Dạ, anh đợi một chút ạ. | **Nhà**, anh **đời** một **chục** | Dạ, anh chờ em một lát ạ. |
| 104 | N | Anh đi thẳng rồi rẽ trái | **An bí** thẳng, **trôi chai chai** | Anh cứ đi thẳng, rồi rẽ trái. |
| 105 | N | Anh đi thẳng, rồi rẽ trái. Chợ ở gần đây. | **rùi trái trái** | Anh cứ đi thẳng, rồi rẽ trái. Chợ ở ngay gần đây. |
| 63 | T | Anh ấy chạy rất nhanh | Anh **này chay** | Anh ấy chạy nhanh lắm. |

## T. Từ, cụm ngắn và câu mẫu ngữ pháp: giữ chữ

Đây là chính từ hoặc câu mẫu cần học, nên không đổi chữ. Đề xuất kiểm lại bằng STT Gemini miễn phí (cách T1).

| # | Miền | Câu | Máy nghe |
|---|---|---|---|
| 12 | BTN | bột ngọt | Buồn ngọt / Mục ngật |
| 13 | BN | cho tôi | Chào tôi |
| 14 | BTN | rẽ trái | Dễ cháy |
| 15 | BN | rẽ phải | Xe phai |
| 17 | BTN | ăn sáng | Ánh sáng |
| 18 | BTN | bún chả | Bún trả |
| 19 | BTN | trường nào | Đừng nào |
| 20 | B | ăn tối | Anh Tối |
| 21 | BN | bảy giờ | Bây giờ |
| 22 | BN | xe máy | (trống) / xin bái |
| 23 | BN | khách sạn | khai sát |
| 24 | B | mở cửa | Mỡ cơ |
| 25 | BT | tám giờ | Tâm sự |
| 27 | B | Tôi mua ba trái xoài | ba **chảy** xoài |
| 29 | BTN | Bưu điện | Bíu điện |
| 54 | T | mì chính | (trống) |
| 56 | T | Chị ấy | (trống) |
| 57 | T | Cho tôi một chén phở | một **chản phơ** |
| 58 | TN | Tôi thích ăn bún chả | bún **trả** |
| 59 | T | mấy giờ | Mày nhớ |
| 60 | T | Bây giờ là mấy giờ | **làm mại dơ** |
| 61 | T | Chúng tôi ăn tối lúc bảy giờ | **ăn tổ** lúc **bậy dơ** |
| 62 | T | lúc bảy giờ Chúng tôi ăn tối | **bài dơ** … **án tuổi** (câu đảo trật tự của bài A8; nên sửa chữ hoa: "Lúc bảy giờ, chúng tôi ăn tối") |
| 64 | T | Cô giáo | Cụ dạo |
| 65 | TN | Cô giáo đang giảng bài | đang **giảm bày** |
| 67 | T | Món này cay quá | Mỏng này cấy quả |
| 69 | TN | Chị bán cho em hai cân cam | Chị **bắn** … **cường** cam |
| 70 | T | Cháu chào ông ạ | Chào chào ổng à |
| 71 | T | Cái này đắt quá | Cái này **đặc** quả |
| 73 | T | Bưu điện ở đâu | **Bu** điện |
| 89 | N | sinh viên | Xin viên |
| 91 | N | Cô ấy | Gói |
| 93 | N | bác sĩ | (trống) |
| 94 | N | Con chó đen đang ngủ | **Còn trái** đen **đã** ngủ |
| 96 | N | Anh nói chậm một chút được không | nói **chạm** |
| 98 | N | ngân hàng | Đứng phần |
| 99 | N | Ga tàu | Gia tàu |
| 100 | N | bao xa | Bộ Sát |
| 101 | N | Ga tàu cách đây bao xa | **Và** tàu cách **đi** |
| 102 | N | Chào chị ạ | Chào tạm biệt |
| 106 | N | Chị ơi, thơm bao nhiêu tiền một trái? | **Có** bao nhiêu (kèm luật Đ cho "thơm") |

Dòng "(trống)" là máy không nghe ra chữ nào: tiếng có thể quá ngắn hoặc bị cắt. Nên nghe tay vài tệp này trước khi kết luận.

## Đ. Câu dạy từ địa phương: giữ chữ, đề xuất luật so cặp từ

| # | Miền | Câu | Máy nghe | Cặp cần coi là khớp |
|---|---|---|---|---|
| 16 | B | Mạ tôi nấu cơm | **Mẹ** tôi nấu cơm | mạ = mẹ |
| 26 | BTN | Trái thơm ni bao nhiêu tiền | Trải thấm **đi** / **ly** | ni = này |
| 28 | BTN | Cái ni đắt quá | Cái **này** đắt quá (giọng Trung đúng hết, chỉ đổi "ni") | ni = này |
| 30 | BTN | Bưu điện ở mô | Bố điện ở mô | mô = đâu (kèm T1) |
| 55 | TN | ở mô | (trống) / À mô | mô = đâu |
| 66 | T | Phòng ni có điều hòa không | Phong **này** có điêu hoa | ni = này |
| 68 | TN | Món ni cay quá | Món **đi** cây quá | ni = này |
| 72 | TN | Món ni rất ngon | Món **này** rất ngon (đúng hết, chỉ đổi "ni") | ni = này |
| 84 | TN | Chợ ở mô, em? | Chờ ở **mua** em | mô = đâu |
| 90 | N | Quyển sách ni rất hay | **Nguyện** sách **đi** | ni = này |
| 92 | N | Cái áo ni bao nhiêu tiền | **Cảm nhận** bao nhiêu | ni = này |
| 95 | N | Chợ ni rất đông | **Chịa đi** | ni = này |
| 97 | N | Trái xoài ni ngọt lắm | Trái xoài **đi** | ni = này |

Câu #28 và #72 đã đọc đúng hết; máy nghe chỉ viết "ni" thành "này". Luật so cặp sẽ nhận ngay hai câu này. Các câu còn lại thì phải kèm T1 mới chắc qua.

## Tên riêng

| # | Miền | Câu | Máy nghe | Đề xuất |
|---|---|---|---|---|
| 87 | N | Xin chào, mình là Bé Cu Tít. Hôm nay mình cùng học tiếng Việt nhé! | bé **Cú Tích** … **cũng** học | Giữ tên. Khi so thì bỏ qua cụm tên trong danh sách tên riêng. Sửa thêm "cùng học" thành "học tiếng Việt cùng mình nhé!" để tránh nghe nhầm "cùng" thành "cũng". |

## Việc cần chủ dự án quyết

1. Duyệt bảng **C**: đổi chữ trong `packages/content` rồi dựng lại tiếng và phát hành.
2. Có cho đổi luật kiểm không:
   - **T1**: nghe lại bằng Gemini gói miễn phí.
   - **Đ**: coi các cặp ni/mô/chi/mạ là khớp.
   - Tên riêng: bỏ qua cụm tên khi so.
3. Nếu không đổi luật kiểm, nhóm T và Đ tiếp tục dùng giọng của máy như hiện nay.
