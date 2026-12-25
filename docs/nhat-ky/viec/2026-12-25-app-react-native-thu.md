# Bản làm thử app React Native (apps/mobile) — 25/12/2026

Người làm: phiên Claude điều phối (nhánh `claude/project-thread-pnl4p3`); mã do công cụ ngoài viết.

## Làm gì, tệp nào
- `apps/mobile/` (mới): React Native 0.88.2 + Re.Pack 5.5.1, gói npm và lockfile riêng, appId `vn.edu.uit.becutit.rn`.
- `pnpm-workspace.yaml`: loại `apps/mobile` để phụ thuộc web không đổi.
- Không sửa `apps/*` khác, `packages/*`.

| Phần | Công cụ viết |
|---|---|
| Màn hình, bài tập nạp động | agy CLI, Gemini Helium high |
| Đăng nhập, Module Federation | OpenCode, DeepSeek V4.1 Flash low |
| Ghi âm PCM (Kotlin), gọi thoại | Codex CLI, Sol 6.2 medium |

agy Claude Sonnet 5.5 hết lượt khi làm phần Module Federation (báo có lại sau khoảng 76 giờ, tính từ 17:05 ngày 25/12).

## Đã kiểm
- `tsc --noEmit` trong `apps/mobile`: sạch.
- `react-native bundle` (Android, dev=false): build được.
- `npm run bundle:remote`: ra 2 tệp, container khoảng 506 KiB.
- `pnpm lint:boundaries`: không vi phạm. `pnpm install --frozen-lockfile` ở gốc: được.

## Chưa kiểm
- Chưa build được APK (hoãn vì máy đang dựng tiếng), nên chưa biên dịch phần Kotlin.
- Chưa chạy trên máy ảo: đăng nhập, nạp bài tập, ghi âm, gọi với web.
- Chưa chạy `pnpm build` của web.
