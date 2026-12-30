# Kế hoạch backup và khôi phục

> Phạm vi: DB của Gateway (Postgres khi triển khai; PGlite khi dev), kho tệp, âm thanh và ảnh.
> Đã diễn tập trên PostgreSQL 16 tạm với dữ liệu giả. Chưa xác nhận backup của máy chủ thật, lịch chạy, nơi lưu và người phụ trách.

## 1. Mục tiêu

| Chỉ số | Mục tiêu | Ghi chú |
|---|---|---|
| RPO (mất tối đa bao nhiêu dữ liệu) | ≤ 24 giờ với `pg_dump`; vài phút với PITR | App là local-first: hàng đợi đồng bộ trên máy vẫn còn sự kiện chưa gửi, nên khi máy mở lại app thì phần lớn dữ liệu mất sẽ được đẩy lên lại. |
| RTO (bao lâu chạy lại được) | ≤ 4 giờ | `pg_restore` DB cỡ hiện tại mất dưới 1 giây; thời gian chủ yếu là dựng hạ tầng. |
| Thử khôi phục | Mỗi tháng một lần, và sau mỗi migration lớn | Backup chưa thử khôi phục thì coi như chưa có backup. |

## 2. Hai lớp backup khi deploy (Postgres/Neon)

1. **PITR của nhà cung cấp** (lớp 1, khôi phục nhanh):
   - Neon có "restore window" hay "history retention": khôi phục hoặc tạo nhánh DB tại một thời điểm bất kỳ trong cửa sổ đó. Đặt cửa sổ tối đa gói cho phép, mục tiêu ≥ 7 ngày `[CẦN ĐIỀN: gói, số ngày]`.
   - Supabase có PITR ở gói trả phí.
   - Lớp này nằm **cùng nhà cung cấp** với DB chính, nên không chống được mất tài khoản, xóa project hay nhà cung cấp gặp sự cố. Vì vậy cần lớp 2.
2. **`pg_dump` và kho tệp hằng ngày sang Azure Blob** (lớp 2, khác nhà cung cấp với DB chính):
   - `becutit-backup.timer` chạy lúc 02:00 giờ Việt Nam, gọi `node apps/gateway/dist/scripts/backup-azure.js` trên máy chủ (`deploy/azure/becutit-backup.*`).
   - Mỗi lần tạo hai tệp trong `backup/ngay/`: `becutit-<UTC>.dump` và `becutit-<UTC>.tep.tar.gz` (nội dung `BLOB_DIR`). Azure đối chiếu MD5 khi nhận; mã SHA-256 nằm ở metadata `sha256`. Không ghi đè bản đã có và không giữ bản sao trên máy chủ.
   - Máy ảo ghi bằng managed identity, không có khóa Azure nào nằm trên máy. Kho riêng tư, bật xóa mềm 14 ngày để bản bị xóa nhầm hoặc cố ý vẫn lấy lại được.
   - Thời gian giữ: 30 ngày, do lifecycle rule của kho xóa. Cộng 14 ngày xóa mềm, dữ liệu của tài khoản đã xóa còn trong bản sao lưu tối đa khoảng 44 ngày. Khôi phục từ bản cũ thì phải làm lại việc xóa (§5).
   - Cấu hình trong `/etc/becutit/backup.env` (root:becutit, 640): `BACKUP_AZURE_CONTAINER_URL=https://<kho>.blob.core.windows.net/backup` và `BACKUP_PING_URL` (địa chỉ Sentry Cron; quá hạn không thấy tín hiệu thì Sentry gửi email).
   - Máy chủ cần `postgresql-client-17` (Neon chạy PG 17). Host `-pooler` của Neon được tự đổi sang host trực tiếp.
   - Trạng thái 25/12/2026: đã cài trên `becutit-kr`, bản sao lưu thật đầu tiên đã lên Azure (DB 459 KiB, kho tệp 49.589 KiB), lịch đã bật. **Đã khôi phục thử ngày 30/12/2026** (mục 4). Cùng ngày đã đặt `BACKUP_PING_URL` tới Sentry Cron `sao-luu-dem` (dự án `becutit-gateway`, `0 19 * * *` UTC, trễ tối đa 60 phút); chạy tay một lượt, Sentry nhận tín hiệu `ok`. Email khi hỏng chưa thử thật.

### Backup chứa dữ liệu cá nhân

- Mã hóa khi lưu: Azure Storage tự mã hóa. Tốt hơn nữa là mã hóa trước khi đẩy (`age` hoặc `gpg`, khóa giải mã cất ngoài server) `[CẦN ĐIỀN]`.
- Chỉ người phụ trách vận hành có quyền đọc bucket.
- Backup cũng tuân theo thời hạn lưu trong chính sách quyền riêng tư: hết hạn giữ thì tự xóa theo lifecycle.

## 3. Script

```bash
# Backup (cần pg_dump cùng hoặc MỚI HƠN bản major của server: Neon PG 16/17 ⇒ cài postgresql-client-17)
DATABASE_URL=postgres://... BACKUP_DIR=/var/backups/becutit pnpm --filter @vietlearning/gateway db:backup

# Thử khôi phục vào DB TẠM (tạo trống trước; script từ chối nếu trùng host+cổng+tên DB với DATABASE_URL)
RESTORE_DATABASE_URL=postgres://.../becutit_restore_test \
  pnpm --filter @vietlearning/gateway db:restore-test -- --file /var/backups/becutit/becutit-20261119T020000Z.dump
```

- **Neon: `pg_dump` phải dùng chuỗi kết nối TRỰC TIẾP (không pooled).** Host pooled có hậu tố `-pooler` và đi qua PgBouncer chế độ transaction, mà chế độ này không giữ thiết lập phiên `pg_dump` cần ([Neon docs](https://neon.com/docs/manage/backup-pg-dump)). Script đọc `BACKUP_DATABASE_URL`, rồi `DATABASE_URL_UNPOOLED`, rồi `DATABASE_URL`, và **từ chối** host có `-pooler`.
- `pgConnectionEnv` chỉ giữ `sslmode` trong các tham số của URL; bỏ `channel_binding`, `options`… Cần tham số khác thì đặt biến `PG*` tương ứng trực tiếp.
- `backup-db.ts`:
  - chạy `pg_dump --format=custom --no-owner --no-privileges --compress=6`;
  - ghi `becutit-<UTC>.dump` kèm `.sha256`;
  - dọn bản cục bộ quá hạn.
  - URL và mật khẩu đi qua biến `PG*`, không nằm trong argv hay log.
  - Không có `DATABASE_URL` (dev dùng PGlite) thì báo rồi thoát. Backup PGlite bằng cách sao chép thư mục `apps/gateway/.data/pglite` khi Gateway đã tắt.
- `restore-test.ts`:
  - chạy `pg_restore --single-transaction --exit-on-error` vào DB tạm;
  - kiểm tra số migration (`drizzle.__drizzle_migrations`) bằng số migration trong `apps/gateway/drizzle/meta/_journal.json`;
  - kiểm tra các bảng chính có mặt và in số dòng;
  - sai thì thoát mã 1.
  - Cần **tự xác minh đích trống**. Script không kiểm kê đối tượng có sẵn; nạp lần hai vào schema trùng sẽ lỗi nhưng DB còn bảng khác không nhất thiết bị chặn.
  - **Kiểm tra SHA-256 trước khi gọi**: tại thư mục chứa tệp chạy `sha256sum -c <tên.dump>.sha256` với bản đối chiếu đáng tin cậy. Script không tự kiểm. Phép chặn trùng chỉ so host, cổng và tên DB với `DATABASE_URL` nếu có; không phát hiện hai bí danh của cùng DB. Cần kiểm đích độc lập với cả URL sao lưu trực tiếp.
  - Dùng mã nguồn tại mốc backup để đối chiếu số migration. Chỉ thử nâng lên phiên bản mới hơn sau khi xác minh đúng bản cũ.
- Phần thuần của script có test trong `apps/gateway/test/backup.test.mjs`:
  - tách URL;
  - chặn khôi phục đè DB chính;
  - chọn bản quá hạn.

### Lần thử thật đầu tiên (19/11/2026, máy dev, Docker `postgres:16-alpine`, pg_dump 16.14)

1. Gateway chạy migration 0000–0006 trên Postgres thật, tạo 3 khách, 1 lần khôi phục sai, xóa 1 tài khoản. `audit_events` có 5 dòng; các dòng của tài khoản đã xóa có `user_id` = null.
2. `db:backup`: 45 KiB, sha256 khớp (`sha256sum -c` OK).
3. `db:restore-test` với đích trùng DB chính bị **từ chối**. Với đích là DB tạm: **ĐẠT** (0,4 s, 7 migration; users 2, refresh_tokens 2, audit_events 5).
4. Khôi phục lần hai vào DB đã có dữ liệu: `pg_restore` lỗi như mong đợi.

### Diễn tập nhanh bằng dữ liệu giả (không thay cho lần thử từ kho độc lập)

Trên Linux, dùng tài khoản không phải root, Node.js 24 và `initdb`, `pg_ctl`, `pg_dump`, `pg_restore` PostgreSQL 16 có trong `PATH`. Từ thư mục gốc sau khi cài các phụ thuộc:

```bash
pnpm --filter @vietlearning/gateway... run build
env -i PATH="$PATH" LANG=C TZ=UTC node apps/gateway/scripts/restore-smoke.mjs
```

Lệnh không nhận URL hay tệp đầu vào. Nó sinh thông tin kết nối tạm, chỉ mở PostgreSQL trên `127.0.0.1`, tạo hai DB trống trong một cụm riêng và gọi đúng `backup-db.ts` / `restore-test.ts` bằng trình nạp `tsx`. Gateway dùng yêu cầu nội bộ, không mở cổng web. Kết thúc tự dừng cụm và dọn thư mục tạm. Không dùng tài khoản, ảnh hoặc giọng của người thật.

**Mốc 15/12/2026 (giờ Việt Nam), mã nền `1118a85`, PostgreSQL 16.16.** Bản thử `becutit-20261214T171307Z.dump` (UTC) 153.089 byte, khôi phục DB 0,2 giây. Đây là thời gian `pg_restore` trên mẫu nhỏ, **không phải RTO**. Không còn lưu tệp dump.

- Đối chiếu SHA-256 của bản chép; đổi một byte trong bộ nhớ thì bộ kiểm chặn. Đích trùng DB nguồn bị từ chối. Lần nạp lặp vào DB đã có schema báo lỗi; dữ liệu vẫn khớp. Đủ 16 migration; số hàng và băm nội dung khớp ở 57 bảng của `public` và `drizzle` trước khi Gateway mở DB đích.
- **Chỉ khôi phục DB: `/healthz` trả 200 nhưng WAV trả 404.** Chép riêng kho tệp từ cùng mốc không có luồng ghi: khớp 10 tệp. Qua Gateway kiểm manifest, 4 gói nội dung, gói âm thanh, WAV im lặng và SVG thử. Chỉ kiểm kho tệp cục bộ `FsBlobStore`; không thử R2/Neon thật.
- Đồng bộ không đăng nhập bị từ chối. Sau khi làm mới phiên khách thử, bài học, 240 giây học và thẻ ôn còn nguyên. Bốn sự kiện cũ không cộng lại XP; gửi một sự kiện chờ hai lần, XP là 18 → 19 → 19.

Đây không phải lần thử kho ngoài định kỳ. Còn phải phục hồi từ bản sao độc lập, đối chiếu lệnh xóa và phiên đã thu hồi, thử quyền của tài khoản dịch vụ, xác nhận lịch chạy, thời gian lưu, người phụ trách và đo RPO/RTO thực tế. Bản dump dùng `--no-owner --no-privileges`, không chứng minh quyền vận hành đã khôi phục.

**Kiểm chốt cách ly của lệnh diễn tập.** Không dùng lệnh này để nạp bản sao thật. Nếu nhận tham số ngoài, `NODE_ENV=production` hoặc cấu hình DB, kho tệp hay đường dẫn dotenv, lệnh dừng với mã 2. Chỉ cho phép URL tự sinh trong cụm tạm, kiểm địa chỉ loopback và thư mục cụm, dùng tệp cấu hình trống và không chép đè thư mục đã tồn tại. Các chốt này không thay thế quy trình kiểm đích của hai lệnh vận hành độc lập.

Ví dụ kiểm từ chối trước khi động tới DB: `env -i PATH="$PATH" BACKUP_DIR=khong-dung node apps/gateway/scripts/restore-smoke.mjs` phải dừng với mã 2, không in giá trị biến. Khi kiểm, 28 cấu hình/tham số giả đều bị từ chối, gồm cả URL ngoài máy và URL localhost đưa từ ngoài. Chạy lại môi trường trống: `becutit-20261214T171811Z.dump`, 153.086 byte, 0,3 giây cho bước khôi phục DB, kết quả đối chiếu không đổi.

## 4. Sổ thử khôi phục định kỳ

| Ngày | Bản backup | Nơi khôi phục | Kết quả | Thời gian | Người |
|---|---|---|---|---|---|
| 2026-11-19 | becutit-20261119T120629Z.dump (thử nghiệm Docker) | Postgres 16 tạm | ĐẠT | 0,4 s | Claude (phiên audit-sự-cố) |
| 2026-12-30 | becutit-20261229T190210Z (bản đêm, lấy từ Azure) | PGlite tạm trên `becutit-kr` | ĐẠT: sha256 khớp, 34 migration, 70 bảng, 85 khóa ngoại, 3.212 tệp | DB 37,5 s | Claude |
| 2026-12-30 | becutit-20261230T083928Z (từ Azure) | như trên | ĐẠT: sha256 khớp, 36 migration, 72 bảng, 88 khóa ngoại, 3.224 tệp (bằng kho đang chạy) | DB 47,8 s | Claude |
| [CẦN ĐIỀN mỗi tháng] | | | | | |

Mỗi lần thử: lấy bản **từ object storage** (không lấy bản cục bộ), kiểm tra sha256, chạy `db:restore-test`, ghi vào bảng, rồi **xóa DB tạm** vì nó chứa dữ liệu thật.

Trên máy chủ (không cần cài thêm, không chạm Neon hay kho tệp đang chạy): chép `deploy/azure/thu-khoi-phuc.mjs` vào thư mục nhà của người vận hành (không dùng `/tmp` dùng chung vì script chạy bằng `sudo`) rồi chạy `sudo nice node ~/thu-khoi-phuc.mjs <mốc, vd. 20261229T190210Z>`. Script tải hai tệp bằng định danh máy ảo, đối chiếu sha256, nạp DB vào PGlite trong bộ nhớ, giải nén kho tệp vào `/var/tmp`, in số đếm rồi xóa thư mục tạm (kể cả khi bị ngắt; nếu máy tắt ngang thì tự xóa `/var/tmp/khoi-phuc-thu-*`).

Giới hạn của cách này: PGlite không phải PostgreSQL 17 và không chạy `pg_restore` trực tiếp, nên đây là kiểm bản sao lưu đọc được đầy đủ, không phải đo RTO. Trước khi phát hành thật vẫn nên thử một lần vào PostgreSQL thật.

## 5. Khôi phục thật (sự cố mất dữ liệu)

1. Dừng ghi: tắt Gateway. Chế độ bảo trì riêng chưa có. Client local-first vẫn chạy offline và xếp hàng sự kiện.
2. Ưu tiên PITR (Neon: tạo nhánh tại thời điểm ngay trước sự cố, kiểm tra, rồi đổi `DATABASE_URL`). Nếu không được thì `pg_restore` bản gần nhất vào DB mới.
3. **Làm lại các lần xóa tài khoản.** Bản khôi phục có thể làm sống lại tài khoản đã bị người dùng xóa sau thời điểm backup, và việc này vi phạm quyền xóa. Cách làm:
   - Bảng `deleted_accounts` (chỉ lưu hash của refresh token và mã khôi phục, giữ 90 ngày) và các dòng `account.deleted` trong `audit_events` không chứa `user_id`. Nên đối chiếu như sau: lấy `credential_hash` trong `deleted_accounts` của **DB đang chạy** (bản trước sự cố, nếu còn đọc được) có `deleted_at` > thời điểm backup.
   - Trên DB đã khôi phục, xóa user có `recovery_code_hash` hoặc `refresh_tokens.token_hash` trùng các hash đó.
   - Nếu mất DB cũ: không mặc định rằng tài khoản và phiên khôi phục từ bản cũ đều an toàn. Giữ dịch vụ tách biệt, đối chiếu các lần xóa và thu hồi phiên với nguồn độc lập. Nếu không thể xác minh, ghi nhận phần chưa rõ trong hồ sơ sự cố và yêu cầu người phụ trách phê duyệt cách xử lý trước khi mở lại.
4. Chạy Gateway: migration mới hơn bản backup tự chạy lúc mở DB.
5. Client local-first tự đẩy lại sự kiện chưa đồng bộ qua `/v1/sync` (idempotent theo `clientEventId`).
6. Nếu mất dữ liệu do sự cố bảo mật: theo [SU-CO-LO-DU-LIEU.md](SU-CO-LO-DU-LIEU.md).

## 6. Kho tệp phải khôi phục cùng DB

`pg_dump` không chứa dữ liệu trên kho tệp. Gateway hiện có `BlobStore` với `BLOB_PROVIDER=fs` hoặc `r2`. Gói nội dung được đọc ở `content/packs/`. Hai route `audio.ts` và `media.ts` tra `content/audio/` và `content/media/` trước; nếu thiếu có thể đọc từ `TTS_AUDIO_DIR` và `MEDIA_DIR`. Kết quả diễn tập ở mục 3 cố ý để các thư mục dự phòng trống để phát hiện thiếu kho chính.

1. Chọn mốc có thể đối chiếu giữa DB, phiên bản phát hành và kho tệp. Dừng các luồng ghi trong lúc chụp hoặc ghi lại phiên bản tương ứng của từng đối tượng. Lưu riêng danh sách khóa, kích thước và SHA-256. Sao lưu cả thư mục dự phòng đang thực sự dùng (WAV, `packs/`, `state/` và ảnh); không giả định có thể tạo lại đúng bản âm đã duyệt.
2. Khôi phục sang kho tách biệt. Đối chiếu danh sách và băm trước khi mở cho người dùng. Kiểm manifest và tải thực tế gói, ảnh, âm thanh qua Gateway, không chỉ gọi `/healthz`.
3. Kho có thể còn tệp riêng tư như tệp đính kèm góp ý và trò chuyện. Giới hạn quyền như backup DB; đối chiếu các lần xóa sau mốc backup trước khi phục vụ lại. Lần thử cục bộ trên **không** sao lưu hay kiểm dữ liệu riêng tư và không chứng minh đã có bản sao khác vùng.
