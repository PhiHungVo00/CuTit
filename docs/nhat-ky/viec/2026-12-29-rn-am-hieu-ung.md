# 29/12/2026 · App React Native: âm và rung khi trả lời, khi xong bài

- **Phiên:** Claude (kênh đồ-án-mobile). Issue #524, nhánh `claude/rn-am-hieu-ung-20261229`, xếp trên #519.
- **Vấn đề:** app mới có sẵn tệp âm và hàm phát, nhưng chỉ kêu khi đổi tab. Rung lại đến muộn, ở nút "Tiếp" thay vì lúc trả lời.
- **Đã làm:** `src/lesson/answerFeedback.ts` gom âm và rung như web.

| Lúc | Âm |
|---|---|
| Trả lời bài học, truyện, luyện tập, luyện thanh | `dung` hoặc `sai`, ngay khi bấm |
| Chấm thẻ ôn | nhớ (từ 3) `dung`, quên `sai`; thẻ cuối nhường tiếng hoàn thành |
| Xong bài, vượt unit, ôn xong, nhập vai xong | `hoan_thanh`, thêm `chuoi_ngay` nếu chuỗi ngày vừa tăng |
| Bấm nghe câu của Cu Tít trong chat | `cutit_noi` |

- **Vẫn theo cài đặt:** tắt âm hiệu ứng hoặc tắt rung thì im; đang thu âm thì không phát âm nào.
- **Khác web:** cuộc gọi không phát `cutit_noi`, vì micro luôn mở.
- **Kiểm:** `answerFeedback.test.ts`, thêm ca trong `lessonWebParity.test.tsx` và `aiRealGuard.test.tsx`; chạy trên CI của PR.
- **Chưa kiểm:** nghe thật trên điện thoại.
