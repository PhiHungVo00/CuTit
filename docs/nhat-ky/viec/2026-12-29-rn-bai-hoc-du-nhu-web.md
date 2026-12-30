# 29/12/2026 · App React Native: bài học đủ như web

- **Phiên:** Claude (kênh đồ-án-mobile). Issue #518, nhánh `claude/rn-bai-hoc-du-nhu-web-20261229`, xếp trên #513.
- **Cách tìm:** so từng nhánh của `packages/exercises/src/build.ts` và các màn bài tập web với bản RN; lọc các khóa chữ đã chép sang RN mà không chỗ nào dùng.

| Thiếu trên RN | Đã làm |
|---|---|
| App để tiếng Anh mà đề, lời giải, tên quan hệ, cảnh vẫn tiếng Việt | `buildItem` nhận ngôn ngữ; đáp án và thứ tự lựa chọn không đổi theo ngôn ngữ |
| Không có nút "Giải thích thêm" sau câu sai | `ExplainButton.tsx`, gọi `/v1/practice/explain`, hiện chữ thuần, lỗi thì bấm lại được |
| Chọn nhầm không biết từ mình chọn nghĩa là gì | Hiện nghĩa khi không mơ hồ |
| Câu nghe chọn không tự đọc, đề tranh Nhập môn không có nút nghe | Tự đọc một lần; thêm nút "Nghe thay cho tranh" |
| Thẻ dạy thanh (ma, la, ca) chỉ có chữ | Mô tả thanh, ghi chú giọng Nam, biểu đồ mẫu |
| Xếp câu sai chỉ hiện ngữ pháp tiếng Việt | Hiện đúng lỗi của A8 theo ngôn ngữ; điểm nhớ 4 như web |
| Mục xưng hô, phương ngữ đã ngừng phát hành làm câu bị bỏ | Dùng bản đóng gói như web |

- **Không đổi:** Gateway, contract, web.
- **Kiểm:** `lessonWebParity.test.tsx` dựng mọi câu của khóa ở hai ngôn ngữ và thử từng màn; chạy trên CI của PR.
- **Chưa kiểm:** nghe thật trên điện thoại; lời giải AI với khóa thật.
- **Còn thiếu so với web:** âm đúng/sai, âm hoàn thành và chuỗi ngày (có hàm phát nhưng bài học chưa gọi), làm ở việc sau.
