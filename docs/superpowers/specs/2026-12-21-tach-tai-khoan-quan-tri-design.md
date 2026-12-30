# Thiết kế: tách tài khoản quản trị ra bảng riêng hoàn toàn

> Ngày: 21/12/2026 · Trạng thái: ĐÃ DUYỆT (người dùng, 21/12/2026) · Phiên Claude trên mây (thread Claude Duet)
> Sửa đổi: `docs/superpowers/specs/2026-11-21-gop-y-bao-loi-design.md` §5.4 (đăng nhập quản trị) và `docs/van-hanh/QUAN-TRI-DANG-NHAP.md`.
> Việc đụng DB + auth ⇒ `kien-truc` rà PR thực thi (AGENTS.md mục 3).

## 1. Mục đích và lý do

Hiện nay tài khoản quản trị **là một tài khoản học** (`users` + `password_credentials`) được gắn thêm vai trò ở `staff_roles`.
Muốn vào trang quản trị, chủ app phải đăng ký một tài khoản trong app học (`POST /v1/auth/register`) rồi chạy `admin:grant`.

Người dùng (21/12/2026): "nó cần phải tạo tài khoản quản trị riêng với chỗ tạo tài khoản người dùng chứ", rồi chọn
**"Bảng riêng hoàn toàn"** ("tách riêng hoàn toàn đi cho an toàn").

Rủi ro của cách hiện tại:
1. Tài khoản quản trị đăng nhập được vào app học, có hồ sơ bạn bè, chat, bảng xếp hạng; lộ trên mạng xã hội trong app.
2. Đổi mật khẩu, xóa tài khoản, gộp tài khoản ở app học đều phải nhớ đóng phiên quản trị (đã vá ở PR #50, dễ sót khi thêm tính năng).
3. Ai biết tên đăng nhập của chủ app trong app học là biết luôn tên đăng nhập trang quản trị.

## 2. Mục tiêu / không làm

**Mục tiêu**
- Bảng `admin_accounts` riêng: tên, mật khẩu băm, email cảnh báo (tùy chọn), trạng thái khóa. Không có dòng nào ở `users`.
- Tài khoản quản trị **chỉ tạo bằng lệnh trên máy chủ** (`admin:create`), không bao giờ qua API đăng ký của app học.
- Tài khoản quản trị không đăng nhập được app học; tài khoản học không đăng nhập được trang quản trị.
- Mọi cột "người làm" của khu quản trị trỏ sang `admin_accounts`.
- **Trang quản trị giữ nguyên giao diện và các bước** (tên + mật khẩu → mã mời lần đầu → mã 6 số). Không đổi giao diện app học.

**Không làm**
- Không làm màn đổi mật khẩu trên trang quản trị (đổi bằng lệnh `admin:set-password`).
- Không đổi luồng mã 6 số, mã dự phòng, phiên, cookie, nhật ký chỉ thêm.
- Không tách cơ sở dữ liệu riêng (xem phương án D).

## 3. Phương án

| | Cách | Ưu | Nhược |
|---|---|---|---|
| A | Giữ như cũ (tài khoản học + vai trò) | Không phải làm gì | Ba rủi ro ở §1. Người dùng đã bỏ. |
| B | Thêm cờ `users.kind = 'admin'`, chặn đăng nhập app học | Ít sửa | Vẫn chung bảng, chung tên, chung luồng xóa/gộp; quên một chỗ kiểm cờ là hở |
| **C** | **Bảng `admin_accounts` riêng (chọn)** | Tách hẳn từ DB: không có đường nào từ app học vào bảng quản trị | Sửa nhiều chỗ (khoảng 15 tệp + test), cần migration chuyển dữ liệu |
| D | Cơ sở dữ liệu riêng cho quản trị | Tách mạnh nhất | Mất transaction chung giữa thao tác và nhật ký (spec 5a §5.5 bắt buộc), phải chạy 2 DB trên máy ảo; quá tay cho đồ án |

## 4. Thiết kế

### 4.1 Bảng mới

```
admin_accounts
  id                  uuid  PK  default random
  username            text  NOT NULL UNIQUE   -- chữ thường, 3–24 ký tự (CHECK); CLI dùng cùng UsernameSchema với tên học
  password_hash       text  NOT NULL          -- argon2id, cùng hàm băm với app học
  email               text  NULL              -- chỉ để gửi cảnh báo; người vận hành đặt bằng lệnh
  created_at          timestamptz NOT NULL default now()
  password_changed_at timestamptz NOT NULL default now()
  disabled_at         timestamptz NULL        -- khóa tài khoản (admin:disable)
```

Tên quản trị và tên học là **hai không gian tên riêng**, trùng nhau cũng không sao.

### 4.2 Bảng đổi khóa ngoại

Cột đổi tên `user_id` → `admin_id` ở các bảng chỉ thuộc quản trị; các cột "người làm" giữ tên (ít sửa code) nhưng trỏ sang `admin_accounts`, `ON DELETE SET NULL` như cũ.

| Bảng | Cột | Trước → sau |
|---|---|---|
| `staff_roles` | `user_id` → `admin_id`, `granted_by` | `users` → `admin_accounts` (cascade / set null) |
| `staff_totp` | `user_id` → `admin_id` | cascade |
| `admin_sessions` | `user_id` → `admin_id` | cascade |
| `staff_invites` | `user_id` → `admin_id` | cascade |
| `feedback_events` | `actor_user_id` | set null |
| `chat_reports` | `resolved_by` | set null |
| `chat_restrictions` | `created_by` | set null (NULL = CLI, như cũ) |
| `content_entries` | `edited_by`, `reviewed_by` | set null |
| `content_releases` | `published_by` | set null |
| `content_audio` | `edited_by`, `reviewed_by` | set null |
| `content_jobs` | `created_by` | set null |
| `private_events` | `created_by` | set null |
| `private_event_previews` | `user_id` → `admin_id` | cascade (dấu "nhân sự đã xem đáp án") |
| `admin_audit_log` | `actor_user_id` | vẫn không khóa ngoại; từ nay là id quản trị |

`conversations.created_by` là người học tạo nhóm chat, **không đổi**.

### 4.3 Migration chuyển dữ liệu (một tệp mới, không sửa migration cũ)

Sinh bằng `pnpm --filter @vietlearning/gateway db:generate --name tach_tai_khoan_quan_tri`, rồi viết thêm phần chuyển dữ liệu theo thứ tự, trong một transaction:
1. Tạo `admin_accounts`.
2. Với mỗi người đang có dòng ở `staff_roles`: chép sang `admin_accounts` **giữ nguyên id**, lấy `username` + `password_hash` từ `password_credentials`, email đã xác minh từ `identities`. Giữ id nên các cột "người làm" và nhật ký cũ vẫn trỏ đúng người.
   Người có vai trò mà không có mật khẩu (không thể đăng nhập quản trị) thì bỏ qua và mất vai trò.
3. Dọn dữ liệu không chuyển được, trước khi gắn khóa ngoại mới:
   - Các cột "người làm" có giá trị không nằm trong `admin_accounts` (không mong có) ⇒ đặt NULL.
   - Dòng của người **đã bị thu hết vai trò** (`admin:revoke` chỉ xóa vai trò, vẫn để lại `staff_totp`, `staff_invites`, `admin_sessions`) và dòng `private_event_previews` của người không được chuyển ⇒ xóa.
4. Bỏ trigger `event_share_staff` (trên `staff_roles`) và `event_share_preview` (trên `private_event_previews`) của migration `0021`, cùng hai nhánh tương ứng trong hàm `revoke_private_event_sharing()`: cấp quyền quản trị hay xem đáp án không còn đụng tới danh tính người học. Để nguyên thì lần cấp vai trò đầu tiên sẽ lỗi vì dòng mới không còn cột `user_id`.
5. Đổi tên cột, bỏ khóa ngoại cũ tới `users`, thêm khóa ngoại mới.
6. Phiên quản trị cũ (`admin_sessions`) bị thu hồi hết: lần đầu sau khi cập nhật phải đăng nhập lại.

Tài khoản học cũ của người đó **vẫn còn** là tài khoản học bình thường (mất quyền quản trị). Muốn thì tự xóa trong app.
Máy chủ hiện **chưa có tài khoản quản trị nào** (người dùng chưa từng đăng nhập trang quản trị), nên bước 2 nhiều khả năng không chuyển dòng nào; vẫn viết để an toàn và có test.

### 4.4 Đăng nhập quản trị (Gateway)

- `/admin/v1/auth/login` tìm trong `admin_accounts` (không còn gọi `findPasswordAccount` của app học). Giữ nguyên: một thân lỗi chung, băm giả khi không có tên, đếm sai 5 lần / 15 phút, vé 5 phút.
- `accountUsable` = có dòng và `disabled_at IS NULL`.
- Token truy cập quản trị đã ký bằng `ADMIN_JWT_SECRET` riêng; claim `sub` từ nay là id quản trị. Token học không dùng được ở `/admin/v1/*` và ngược lại (như cũ).
- Bỏ phần đóng phiên quản trị ở luồng học: `revokeAllRefreshTokens`, `scheduleDeletion`, gộp tài khoản. Luồng học không đụng bảng quản trị nữa.
- `privateEventSharing`: bỏ phép nối `staff_roles` và `private_event_previews` để loại nhân sự khỏi bảng xếp hạng (nhân sự không còn là người học).
- Sự kiện riêng: `markPreview` ghi id quản trị vào `private_event_previews.admin_id` như trước (chỉ để biết nhân sự nào đã xem đáp án).
  Đánh đổi có chủ đích: hệ thống **không còn biết** một người vừa là quản trị vừa có tài khoản học, nên không tự chặn họ chơi sự kiện bằng tài khoản học. Quy ước vận hành: người soạn/duyệt sự kiện không tham gia sự kiện đó bằng tài khoản học.
- Cảnh báo email: gửi tới `admin_accounts.email` nếu có (do người vận hành đặt trên máy chủ, coi là tin cậy); không có thì bỏ qua như cũ.
- Đăng nhập app học: không đổi gì. Vì tên quản trị không có trong `password_credentials`, gõ tên/mật khẩu quản trị ở app học chỉ nhận "sai thông tin".

### 4.5 Lệnh trên máy chủ (`admin-cli`)

| Lệnh | Việc |
|---|---|
| `admin:create --username <tên> --role <vai trò> [--email <địa chỉ>]` | Hỏi mật khẩu **hai lần, ẩn ký tự** (tối thiểu 12 ký tự), tạo tài khoản + vai trò, in **mã mời** như `admin:grant`. Không nhận mật khẩu trên dòng lệnh (lịch sử shell). Máy không có bàn phím (e2e, script) dùng `--password-stdin`. |
| `admin:grant` / `admin:revoke` / `admin:reset-totp` / `admin:unlock` | Như cũ, nhưng tìm tên trong `admin_accounts`. |
| `admin:set-password --username <tên>` | Hỏi mật khẩu mới (ẩn), đóng mọi phiên quản trị của người đó. |
| `admin:disable --username <tên>` / `admin:enable` | Khóa / mở tài khoản, khóa thì đóng mọi phiên. |

Mọi lệnh ghi `admin_audit_log` với `actor_kind='cli'` như cũ. Không in mật khẩu; mã mời chỉ hiện một lần.

### 4.6 Trang quản trị (`apps/admin`)

Không đổi giao diện. Chỉ đổi bộ e2e: tạo tài khoản quản trị bằng `admin-cli create --password-stdin` thay vì `/v1/auth/register` + `grant`.
Tài khoản học trong e2e (người gửi góp ý, người bị báo cáo) vẫn đăng ký qua app học như cũ.

## 5. Kiểm thử

- Test migration (PGlite): DB có sẵn nhân sự cũ + nội dung do họ sửa ⇒ sau migration có `admin_accounts` cùng id, cột "người làm" còn đúng, phiên cũ bị thu hồi.
- Test đăng nhập quản trị: tên học + mật khẩu học ⇒ 401 chung; tên quản trị ở `/v1/auth/login` của app học ⇒ 401 chung.
- Test luồng học: đổi mật khẩu / xóa / gộp tài khoản học không đụng bảng quản trị.
- Test CLI: `create` từ chối mật khẩu ngắn, từ chối tên trùng, không nhận mật khẩu qua `--password`; `disable` đóng phiên.
- Sửa các test hiện có: `admin-auth`, `admin-cli`, `admin-feedback`, `private-events`, `private-event-sharing`, `feedback-schema-migration`, e2e `apps/admin`.
- CI xanh toàn bộ (core, verify, E2E, Gateway trên Postgres).

## 6. Triển khai và việc của người dùng

- Code chỉ chạy thật khi **cập nhật Gateway** trên máy ảo (từ máy tính của người dùng, qua SSH). Migration tự chạy lúc Gateway khởi động.
- Trước khi cập nhật: **sao lưu DB** (việc đang chờ ở nhật ký).
- Sau khi cập nhật, tạo tài khoản quản trị đầu tiên trên máy ảo:
  `corepack pnpm --filter @vietlearning/gateway admin:create --username <tên> --role owner`
  rồi gõ mật khẩu khi được hỏi, chép mã mời, mở `admin.becutit.me`, đăng nhập, nhập mã mời, quét mã 6 số, chép 10 mã dự phòng.
- Ghi các bước này vào `docs/van-hanh/QUAN-TRI-DANG-NHAP.md` (thay bước "tạo tài khoản học rồi grant").

## 7. Rủi ro

- Migration đổi khóa ngoại trên nhiều bảng: viết một transaction, có test cả PGlite lẫn Postgres (job "Gateway trên Postgres" của CI).
- `admin_audit_log` có trigger chặn UPDATE: không sửa dòng cũ; nhờ giữ nguyên id nên không cần sửa.
- Khối lượng: khoảng 15 tệp nguồn + 7 tệp test. Làm theo kế hoạch chia đợt (`superpowers:writing-plans`) sau khi người dùng duyệt spec này.

## 8. Ghi chú khi thực thi (21/12/2026)

- Hàm `revoke_private_event_sharing()` của migration `0021` **giữ nguyên**: chỉ bỏ hai trigger `event_share_staff` và `event_share_preview` gọi nó.
  Hai nhánh tương ứng trong hàm thành mã chết, vô hại; viết lại cả hàm trong migration mới rủi ro hơn lợi ích.
- Migration `0025` và snapshot `meta/0025_snapshot.json` **viết tay** (máy trên mây không cài được drizzle-kit): snapshot dựng từ `0024` bằng script theo đúng
  `schema.ts`. Lần đầu chạy `db:generate` trên máy, kiểm tra không sinh ra migration thừa; có thì báo lại.
- ~~Phía người học của sự kiện riêng bỏ kiểm `private_event_previews` và `staff_roles` (id quản trị không bao giờ trùng id người học).~~
  [Sửa 21/12 theo rà kiến trúc: sai với nhân sự cũ được migration giữ nguyên id. Phía người học vẫn chặn theo id vai trò và dấu xem đáp án.]
- Rà kiến trúc 21/12 tìm 2 chỗ migration `0025` chưa phủ (đã lên main nên không sửa được): nhân sự có tài khoản học **đang chờ xóa** vẫn được chuyển với tài khoản quản trị mở; dấu xem đáp án của người **đã bị thu hết vai trò** bị xóa. Chỉ ảnh hưởng DB đã có nhân sự. Máy chủ thật chưa có ai: kiểm `select count(*) from staff_roles` trước khi cập nhật (xem tài liệu vận hành).
