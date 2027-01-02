# Web: hướng dẫn chỉ hiện lần đầu, bấm ảnh để xem to

- Tách khỏi #655. Tệp: apps/host-shell (cờ becutit.first-open, e2e), apps/mfe-social/src/media (hộp xem ảnh).
- Đã kiểm: vitest mfe-social/media. Còn lại: xem PR.
- 2/1/2027: gói tải đầu vượt ngân sách (27-103 B) trên CI; thu nhỏ welcomeFlag.ts, đo lại 73,7/73,8 kB. Vitest host-shell 538/538, Playwright 37 đạt 5 bỏ qua (welcome, intro, home-lead, learner-guide, page-tours, safe-area, diligence, daily-quest).
- Kiểm tốc độ M3: trên máy này nhánh và main dao động như nhau (chạm 790-1534 ms, vượt trần 300 ms ở cả hai), chưa kết luận được; xem CI.
