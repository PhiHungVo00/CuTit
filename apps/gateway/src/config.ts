import { config as loadDotenv } from 'dotenv';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { CONTENT_LIMITS } from './services/content/limits.js';
import { validProxyCidrs } from './lib/clientIp.js';

/**
 * Thứ tự nạp biến môi trường (biến đã có thì KHÔNG bị ghi đè):
 * 1. Biến môi trường của tiến trình (CI, server thật)
 * 2. apps/gateway/.env của checkout hiện tại (gitignored)
 * 3. Tệp dùng chung cho mọi checkout/worktree trên máy dev, NGOÀI repo:
 *    %USERPROFILE%\.becutit\gateway.env (Windows) hoặc ~/.becutit/gateway.env — đặt API key ở đây
 *    để không phải chép lại sau mỗi lần merge/tạo worktree. Đổi vị trí bằng BECUTIT_ENV_FILE.
 */
loadDotenv();
loadDotenv({ path: process.env.BECUTIT_ENV_FILE ?? join(homedir(), '.becutit', 'gateway.env') });

/**
 * Cấu hình Gateway đọc từ biến môi trường và được xác thực bằng Zod ngay khi khởi động.
 * Thiếu hoặc sai cấu hình => dừng tiến trình sớm thay vì chạy với giá trị nguy hiểm.
 */
/** apps/gateway/.data/pglite (tính từ dist/ hoặc src/, không phụ thuộc thư mục chạy lệnh) */
const DEFAULT_PGLITE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'pglite');
/** apps/gateway/.data/tts: âm thanh dựng sẵn (GĐ2), không commit */
const DEFAULT_TTS_AUDIO_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'tts');
/** ~/.becutit/blobs: tệp đính kèm góp ý (dự án 5a), NGOÀI repo */
const DEFAULT_BLOB_DIR = join(homedir(), '.becutit', 'blobs');
/** apps/gateway/config/app-versions.json: phiên bản app mới nhất/tối thiểu theo kênh (dự án 8) */
const DEFAULT_APP_VERSIONS_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'app-versions.json');

const boolFromEnv = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/** Dòng `KEY=` để trống trong .env nghĩa là "chưa đặt", không phải chuỗi rỗng. */
const blankToUndefined = (source: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ''));

/** `a,b:model,c:org/model:free` — ký tự cho tên + model (có `/`, `:`, `.`, `-`, `_`, `@`) */
const CHAIN_RE = /^[\w.@/-]+(:[\w.@/:+-]+)?(,[\w.@/-]+(:[\w.@/:+-]+)?)*$/;

/** Biến môi trường của các nhà cung cấp AI kiểu OpenAI-compatible (khóa, URL, chế độ JSON): đọc trực tiếp ở providers/registry.ts */
const AI_ENV_RE = /^[A-Z][A-Z0-9_]*_(API_KEY|API_TOKEN|BASE_URL|JSON_MODE|ACCOUNT_ID)$/;

/** Khóa 32 byte từ hex (64 ký tự) hoặc base64 (44 ký tự); không hợp lệ => null */
export function decodeKey32(v: string): Buffer | null {
  const s = v.trim();
  if (/^[0-9a-fA-F]{64}$/.test(s)) return Buffer.from(s, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(s)) {
    const b = Buffer.from(s, 'base64');
    return b.length === 32 ? b : null;
  }
  return null;
}

// Giữ nguyên chuỗi URL cấu hình sau khi kiểm, như Zod 3.
const untrimmedUrl = z.stringFormat('url', (value) => URL.canParse(value), { error: 'Invalid url' });

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    HOST: z.string().default('0.0.0.0'),
    TRUST_PROXY_HOPS: z.coerce.number().int().nonnegative().default(1),
    TRUST_PROXY_CIDRS: z.string().default('')
      .transform((value) => value ? value.split(',').map((entry) => entry.trim()) : [])
      .refine(validProxyCidrs, 'TRUST_PROXY_CIDRS cần danh sách IP hoặc CIDR hợp lệ'),
    CORS_ORIGIN: z.string().default('http://localhost:3000,http://localhost:5173'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET phải dài tối thiểu 32 ký tự').optional(),
    AUTH_REQUIRED: boolFromEnv.optional(),
    /**
     * Muối HMAC băm IP trong nhật ký bảo mật `audit_events` (không lưu IP thô). Production bắt buộc; KHÔNG đổi khi
     * xoay JWT_SECRET lúc xử lý sự cố (đổi muối => không đối chiếu được IP trước/sau). Dev/test thiếu => ngẫu nhiên mỗi lần chạy
     * (an toàn hơn muối cố định công khai nếu lỡ chạy server thật mà quên NODE_ENV=production).
     */
    AUDIT_IP_SALT: z.string().min(32, 'AUDIT_IP_SALT phải dài tối thiểu 32 ký tự').optional(),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(60),
    /** Giới hạn theo IP cho /v1/auth/* (tạo khách = một hạn mức AI mới => phải chặt) */
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
    /** GĐ4c: tạo / nhập mã mời bạn học — mỗi route, mỗi người, mỗi phút (chống dò mã) */
    FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(5),
    /** Production: Postgres (Neon/Supabase). Không đặt => PGlite nhúng */
    DATABASE_URL: untrimmedUrl.optional(),
    /** Thư mục dữ liệu PGlite, hoặc `memory://` (mặc định khi NODE_ENV=test) */
    PGLITE_DIR: z.string().optional(),
    MAX_TTS_CHARS_PER_DAY: z.coerce.number().int().positive().default(15000),
    MAX_STT_SECONDS_PER_DAY: z.coerce.number().int().positive().default(600),
    MAX_LLM_TOKENS_PER_DAY: z.coerce.number().int().positive().default(100000),
    /** GĐ3: số lượt hội thoại AI (chat, nhập vai, gọi thoại) mỗi tài khoản mỗi ngày UTC */
    MAX_CHAT_TURNS_PER_DAY: z.coerce.number().int().positive().default(60),
    /**
     * TRẦN DÙNG CHUNG CẢ APP mỗi ngày (giờ Việt Nam), tách khỏi hạn mức từng người: chặn cả app đốt hết hạn mức miễn phí
     * của nhà cung cấp AI. 0 = không giới hạn. Mặc định ≈ hạn mức hàng ngày của tầng miễn phí hay gặp (Groq: 1 000 yêu cầu,
     * 8 giờ âm thanh). Hết trần => 429 quota_exceeded kèm scope: "global" (không trừ gì của người dùng).
     */
    GLOBAL_MAX_TURNS_PER_DAY: z.coerce.number().int().min(0).default(2000),
    GLOBAL_MAX_LLM_TOKENS_PER_DAY: z.coerce.number().int().min(0).default(4_000_000),
    GLOBAL_MAX_STT_SECONDS_PER_DAY: z.coerce.number().int().min(0).default(28_800),
    GLOBAL_MAX_VISION_PER_DAY: z.coerce.number().int().min(0).default(500),
    MAX_VISION_PER_DAY: z.coerce.number().int().min(0).default(200),
    // Dùng prefault để giá trị mặc định vẫn đi qua transform boolFromEnv.
    LIVE_CALL_ENABLED: boolFromEnv.prefault('false'),
    LIVE_MODEL: z.string().trim().min(1).default('gemini-4-live'),
    LIVE_VOICE: z.string().trim().min(1).default('Kore'),
    // Hạn mức 0 chặn cuộc gọi Live.
    LIVE_MAX_CALL_SECONDS: z.coerce.number().int().nonnegative().default(300),
    LIVE_MAX_SECONDS_PER_DAY: z.coerce.number().int().nonnegative().default(1200),
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: z.coerce.number().int().nonnegative().default(7200),
    LIVE_MAX_SESSIONS_PER_DAY: z.coerce.number().int().nonnegative().default(12),
    LIVE_HEARTBEAT_SECONDS: z.coerce.number().int().positive().default(20),
    AUDIO_BODY_LIMIT_MB: z.coerce.number().positive().default(8),
    // LLM + Vision (Nguyên tắc 1, 2, 4): khóa chỉ nằm ở server. Không đặt => Gateway dùng bộ giả lập (mock: true)
    // Giá trị giữ chỗ trong .env cũ (vd. "AIzaSy...") hoặc quá ngắn => coi như CHƯA cấu hình (chạy bộ giả lập),
    // không làm Gateway từ chối khởi động
    GEMINI_API_KEY: z
      .string()
      .optional()
      .transform((v) => (v && v.length >= 20 && !v.includes('...') ? v : undefined)),
    GEMINI_MODEL: z.string().regex(/^[a-z0-9.-]+$/).default('gemini-3.5-flash-lite'),
    LLM_TIMEOUT_MS: z.coerce.number().int().positive().max(9000, "LLM_TIMEOUT_MS phải nhỏ hơn timeout 10 giây của client (ảnh, giọng nói)").default(8000),
    // Chuỗi dự phòng theo năng lực: `nhà_cung_cấp[:model]` cách nhau bằng dấu phẩy, thử từ trái sang phải.
    // Vd. LLM_CHAIN=gemini,openrouter:google/gemma-3-27b-it:free,groq:openai/gpt-oss-120b (xem docs/van-hanh/AI-CHUOI-DU-PHONG.md)
    // Không đặt: LLM_CHAIN/STT_CHAIN/VISION_CHAIN = "gemini" nếu có GEMINI_API_KEY (hành vi cũ), không có => bộ giả lập.
    LLM_CHAIN: z.string().regex(CHAIN_RE, 'LLM_CHAIN: danh sách nhà_cung_cấp[:model] cách nhau bằng dấu phẩy').optional(),
    STT_CHAIN: z.string().regex(CHAIN_RE, 'STT_CHAIN: danh sách nhà_cung_cấp[:model] cách nhau bằng dấu phẩy').optional(),
    /** Chuỗi STT thứ hai cho app đã hỏi lại đồng ý bản 4 (voiceConsent ≥ 4); bỏ trống = không dùng */
    STT_CHAIN_CONSENT4: z.string().regex(CHAIN_RE, 'STT_CHAIN_CONSENT4: danh sách nhà_cung_cấp[:model] cách nhau bằng dấu phẩy').optional(),
    VISION_CHAIN: z.string().regex(CHAIN_RE, 'VISION_CHAIN: danh sách nhà_cung_cấp[:model] cách nhau bằng dấu phẩy').optional(),
    /** Tổng thời gian cho cả chuỗi (client chờ ~10 s): các nguồn chia nhau ngân sách này */
    LLM_CHAIN_BUDGET_MS: z.coerce.number().int().min(1000).max(9500).default(9000),
    /** Ngắt mạch: nghỉ bao lâu sau 429/lỗi cấu hình (ms), số lỗi tạm thời liên tiếp, thời gian nghỉ sau chuỗi lỗi đó */
    AI_BREAKER_MS: z.coerce.number().int().min(1000).default(180_000),
    AI_BREAKER_FAILURES: z.coerce.number().int().min(1).default(3),
    AI_BREAKER_TRANSIENT_MS: z.coerce.number().int().min(1000).default(60_000),
    /** Thời gian chừa cho MỖI nguồn dự phòng phía sau khi gọi một nguồn (nguồn đầu chậm không ăn hết LLM_CHAIN_BUDGET_MS) */
    AI_CHAIN_RESERVE_MS: z.coerce.number().int().min(0).max(5000).default(3000),
    /** Ngôn ngữ gợi ý cho STT kiểu Whisper */
    STT_LANGUAGE: z.string().regex(/^[a-z]{2,3}$/).default('vi'),
    // GĐ2 — TTS theo miền (D9). Mặc định TẮT kể cả khi có khóa: chỉ bật rõ ràng (vd. lúc chạy script dựng sẵn)
    // 'local' = VieNeu-TTS chạy trên máy qua tools/tts-local (không khóa); 'openai-compatible' = máy chủ kiểu OpenAI /v1/audio/speech
    TTS_PROVIDER: z.enum(['none', 'gemini', 'openai-compatible', 'local']).default('none'),
    GEMINI_TTS_MODEL: z.string().regex(/^[a-z0-9.-]+$/).default('gemini-3.8-flash-tts'),
    GEMINI_TTS_VOICE: z.string().regex(/^[A-Za-z]{2,30}$/).default('Kore'),
    /** Gốc API kiểu OpenAI (có /v1). Cùng máy chủ cung cấp /audio/transcriptions để script dựng sẵn kiểm lời đọc */
    TTS_BASE_URL: untrimmedUrl.prefault('http://127.0.0.1:8765/v1'),
    TTS_MODEL: z.string().regex(/^[\w.-]{1,60}$/).default('vieneu-v3-turbo'),
    /** Giọng theo miền (tên giọng mẫu có dấu tiếng Việt, vd. “Thùy Dung”) */
    TTS_VOICE_NORTH: z.string().min(1).max(60).default('Trúc Ly'),
    TTS_VOICE_CENTRAL: z.string().min(1).max(60).default('Ngọc Trân'),
    TTS_VOICE_SOUTH: z.string().min(1).max(60).default('Thùy Dung'),
    /** Thư mục âm thanh dựng sẵn (<hash>.wav, packs/, state/) — gitignored */
    TTS_AUDIO_DIR: z.string().optional(),
    /** Thư mục tranh bài học dựng sẵn (<hash>.svg/.webp, packs/) */
    MEDIA_DIR: z.string().min(1).optional(),
    /** Gốc URL công khai của Gateway để trả audioUrl tuyệt đối (sau proxy). Không đặt => lấy từ Host của request */
    PUBLIC_BASE_URL: untrimmedUrl.optional(),
    // ---- Dự án 3: mật khẩu, OTP email, gửi mail (spec docs/superpowers/specs/2026-11-21-dang-nhap-design.md) ----
    /**
     * Muối HMAC cho mã OTP email + khóa bộ đếm giới hạn (IP, tên đăng nhập, email). Production bắt buộc (≥ 32 ký tự).
     * Đổi pepper => mọi mã OTP đang chờ và bộ đếm hết hiệu lực (không mất dữ liệu người dùng).
     */
    AUTH_OTP_PEPPER: z.string().min(32, 'AUTH_OTP_PEPPER phải dài tối thiểu 32 ký tự').optional(),
    /** Làm chậm (không khóa) khi một tên đăng nhập bị sai > 50 lần/giờ từ nhiều IP (ms) */
    AUTH_LOGIN_SLOWDOWN_MS: z.coerce.number().int().min(0).max(10_000).default(2000),
    /**
     * Gửi mail (Nguyên tắc 4: đổi nhà cung cấp qua env). 'none' (mặc định, chưa có mật khẩu ứng dụng Gmail) => mọi luồng
     * cần mail trả provider_unavailable, quên mật khẩu vẫn 202 và giao diện chỉ đường mã dự phòng.
     */
    MAIL_PROVIDER: z.enum(['none', 'gmail-smtp', 'resend']).default('none'),
    /** Địa chỉ người gửi; vắng => MAIL_SMTP_USER. Resend bắt buộc có, thuộc tên miền đã xác minh */
    MAIL_FROM: z.string().min(3).max(200).optional(),
    MAIL_SMTP_USER: z.string().email().optional(),
    /** Mật khẩu ứng dụng Gmail (16 ký tự) — chỉ ở server */
    MAIL_SMTP_PASS: z.string().min(8).optional(),
    /** Khóa Resend, quyền "Sending access" — chỉ ở server */
    RESEND_API_KEY: z.string().min(8).optional(),
    /** Trần thư/ngày (giờ VN) cả app. Vắng => 450 (Gmail ~500/ngày) hoặc 90 (Resend miễn phí 100/ngày). Hết trần => provider_unavailable */
    MAIL_DAILY_CAP: z.coerce.number().int().min(0).optional(),
    /** Trần thư/ngày MỖI NGƯỜI DÙNG ở luồng gắn email (/v1/me/email/start) — một tài khoản không đốt được trần chung (rà PR #18 mục 2) */
    MAIL_USER_DAILY_CAP: z.coerce.number().int().min(1).default(5),
    /** Phần trần chung dành riêng cho quên/đặt lại mật khẩu: luồng gắn email chỉ dùng tới cap × (1 − tỉ lệ) */
    MAIL_RESET_RESERVE_RATIO: z.coerce.number().min(0).max(0.9).default(0.2),
    /** Hạn mức AI của khách = hệ số × hạn mức tài khoản thật (khuyến khích đăng nhập; spec mục 6) */
    GUEST_QUOTA_FACTOR: z.coerce.number().min(0).max(1).default(0.5),
    // ---- Dự án 8: cập nhật ứng dụng (spec docs/superpowers/specs/2026-11-21-cap-nhat-ung-dung-design.md mục 5.3) ----
    /** Tệp phiên bản app theo kênh; mặc định config/app-versions.json cạnh gói */
    APP_VERSIONS_FILE: z.string().optional(),
    /** Đọc lại tệp phiên bản sau chừng này ms (e2e đặt 0) */
    APP_VERSIONS_TTL_MS: z.coerce.number().int().min(0).default(60_000),
    /** Giới hạn theo IP cho GET /v1/app/version */
    APP_VERSION_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(30),
    /** Host (cách nhau bằng dấu phẩy) được phép trong apkFile.url của kênh apk; rỗng = không cho phép apkFile */
    APK_DOWNLOAD_HOSTS: z.string().default(''),
    DILIGENCE_ENABLED: boolFromEnv.optional(),
    // ---- Dự án 4 (Task 5): WebSocket /ws ----
    /** Cờ chat/gọi. Mặc định: TẮT ở production, BẬT ở dev/test. Tắt => /ws không đăng ký (404). (Task 4 dùng chung cờ này.) */
    CHAT_ENABLED: boolFromEnv.optional(),
    PRIVATE_EVENTS_ENABLED: boolFromEnv.optional(),
    PRIVATE_EVENT_SHARING_ENABLED: boolFromEnv.optional(),
    FRIEND_CHALLENGES_ENABLED: boolFromEnv.optional(),
    /** Giới hạn bắt tay GET /ws theo IP (số lần nối/phút); sau khi nối còn giới hạn khung/giây theo kết nối */
    WS_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(30),
    // ---- Dự án 5a: trang quản trị /admin/v1 (spec docs/superpowers/specs/2026-11-21-gop-y-bao-loi-design.md mục 5.4) ----
    /** Bật khối /admin/v1. Mặc định: TẮT ở production, BẬT ở dev/test. Tắt => các đường dẫn /admin/v1 trả 404 (không đăng ký) */
    ADMIN_API_ENABLED: boolFromEnv.optional(),
    /** Nguồn CORS DUY NHẤT của /admin/v1 (có credentials); /v1 không bao giờ nhận nguồn này. Chỉ gồm giao thức + máy chủ + cổng */
    ADMIN_ORIGIN: untrimmedUrl
      .transform((v) => new URL(v))
      .refine((v) => /^https?:$/.test(v.protocol), 'ADMIN_ORIGIN phải là http(s)')
      .refine((v) => v.pathname === '/' && !v.search && !v.hash, 'ADMIN_ORIGIN chỉ gồm giao thức + máy chủ + cổng')
      .transform((v) => v.origin)
      .prefault('http://localhost:5180'),
    /**
     * Khóa AES-256-GCM mã hóa bí mật TOTP: ĐÚNG 32 byte, viết dạng hex (64 ký tự) hoặc base64 (44 ký tự).
     * KHÔNG sinh ngẫu nhiên khi thiếu (bí mật đã mã hóa sẽ không giải mã được sau khi khởi động lại). Thiếu => /admin/v1 trả 503 admin_disabled.
     * Đổi khóa => mọi người phải đăng ký lại mã 6 số (chạy admin:reset-totp). Không bao giờ ghi vào log.
     */
    ADMIN_MFA_KEY: z
      .string()
      .refine((v) => decodeKey32(v) !== null, 'ADMIN_MFA_KEY phải là đúng 32 byte, dạng hex (64 ký tự) hoặc base64 (44 ký tự)')
      .optional(),
    /** Khóa ký access JWT quản trị (typ:'admin'), RIÊNG với JWT_SECRET. Thiếu => /admin/v1 trả 503 admin_disabled */
    ADMIN_JWT_SECRET: z.string().min(32, 'ADMIN_JWT_SECRET phải dài tối thiểu 32 ký tự').optional(),
    /** Khóa HMAC ký URL tệp đính kèm cho quản trị (sống 5 phút), RIÊNG với mọi khóa khác. Thiếu => chỉ cấp URL tệp và /admin/v1/blob trả 503 admin_disabled */
    ADMIN_BLOB_URL_SECRET: z.string().min(32, 'ADMIN_BLOB_URL_SECRET phải dài tối thiểu 32 ký tự').optional(),
    /** Giới hạn theo IP mỗi phút cho các route quản trị cần đăng nhập (hàng chờ, chi tiết, nhật ký) */
    ADMIN_API_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(120),
    /** Giới hạn theo IP mỗi phút cho /admin/v1/blob (không cần đăng nhập, chữ ký là xác thực) */
    ADMIN_BLOB_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(60),
    // ---- Dự án 5a: góp ý/báo lỗi + kho tệp (spec docs/superpowers/specs/2026-11-21-gop-y-bao-loi-design.md §5.3) ----
    /** Kho tệp dùng chung. `fs` (mặc định, dev/test) hoặc `r2`. */
    BLOB_PROVIDER: z.enum(['fs', 'r2']).default('fs'),
    /** Thư mục kho tệp `fs`; mặc định ~/.becutit/blobs (ngoài repo) */
    BLOB_DIR: z.string().min(1).optional(),
    R2_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/i).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    R2_BUCKET: z.string().min(1).optional(),
    CONTENT_BLOB_CAP_MB: z.coerce.number().positive().default(2000),
    /**
     * Nút "Tạo âm thanh" trong trang soạn (Task 14 làm lại), RIÊNG với TTS_PROVIDER của người học (/v1/speech/synthesize
     * vẫn tắt mặc định). Không đặt => `gemini` nếu có GEMINI_API_KEY, ngược lại tắt. Tắt hẳn: CONTENT_TTS_PROVIDER=none.
     * `local` = VieNeu-TTS chạy trên máy, không cần khóa: phải đặt rõ vì máy chủ đọc không tự chạy cùng Gateway.
     * `same` = dùng đúng TTS_PROVIDER.
     */
    CONTENT_TTS_PROVIDER: z.enum(['none', 'gemini', 'same', 'local']).optional(),
    /**
     * Task 15: nhập .docx/.pdf/văn bản dán qua LLM. Không đặt => BẬT khi có nguồn LLM thật (LLM_CHAIN hoặc
     * GEMINI_API_KEY), tắt khi chỉ có bộ giả lập. Tắt hẳn: CONTENT_AI_IMPORT_ENABLED=false (503 ai_import_disabled).
     */
    CONTENT_AI_IMPORT_ENABLED: boolFromEnv.optional(),
    CONTENT_AI_IMPORT_PER_EDITOR_PER_DAY: z.coerce.number().int().nonnegative().default(20),
    /**
     * Thời gian tối đa cho MỘT đoạn tài liệu khi nhập qua AI (ms). Nhập AI dùng chuỗi LLM riêng (cùng LLM_CHAIN) với
     * ngân sách này và ngắt mạch riêng, để tài liệu dài không làm mở ngắt mạch của chat/gia sư cho người học.
     */
    CONTENT_AI_IMPORT_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(CONTENT_LIMITS.aiChunkMaxMs).default(90_000),
    /** Trần dung lượng tệp góp ý (MB). Vượt => 507 storage_full cho yêu cầu CÓ tệp; bản chỉ có chữ vẫn nhận */
    BLOB_TOTAL_CAP_MB: z.coerce.number().positive().default(8000),
    /** Giới hạn số lần gửi góp ý theo IP mỗi giờ (cộng 5 góp ý/người/ngày) */
    FEEDBACK_IP_PER_HOUR: z.coerce.number().int().positive().default(20),
    // ---- Dự án 4: bạn bè (chat, gọi, nhóm) ----
    /** Trần số yêu cầu/phút/người cho các route chat (cao hơn RATE_LIMIT_PER_MINUTE chung vì tải chat > 60/phút; chống spam thật nằm ở ChatLimiter) */
    CHAT_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(600),
    /** Trần dung lượng ảnh/giọng nói CHAT (MB), RIÊNG với BLOB_TOTAL_CAP_MB của góp ý. Vượt => 507 storage_full cho tệp; tin chữ vẫn gửi được (Task 8) */
    CHAT_BLOB_TOTAL_CAP_MB: z.coerce.number().positive().default(5000),
    /** Khóa HMAC ký URL tệp chat (sống 5 phút), RIÊNG với mọi khóa khác. Dev/test thiếu => sinh ngẫu nhiên; production bật chat mà thiếu => lỗi cấu hình */
    CHAT_BLOB_URL_SECRET: z.string().min(32, 'CHAT_BLOB_URL_SECRET phải dài tối thiểu 32 ký tự').optional(),
    /** Thông báo đẩy: `none` (không đẩy) | `log` (ghi log, dev/test) | `fcm`. Mặc định: `log` ở dev/test, `none` ở production */
    PUSH_PROVIDER: z.enum(['none', 'log', 'fcm']).optional(),
    /** Đường dẫn tệp khóa tài khoản dịch vụ Firebase (KHÔNG commit, không in). Thiếu khi PUSH_PROVIDER=fcm => chạy bản log */
    FCM_SERVICE_ACCOUNT_FILE: z.string().min(1).optional(),
    /** Bản build tối thiểu được phép bật thông báo hàng loạt (0 = dựa vào cờ announcementCapable của APK mới) */
    MIN_ANNOUNCEMENT_BUILD: z.coerce.number().int().min(0).default(0),
    /** Số lần gửi thông báo hàng loạt tối đa trong 24 giờ */
    BROADCAST_MAX_PER_DAY: z.coerce.number().int().min(0).max(20).default(1),
    /** Trần mềm số thành viên đang ở trong một nhóm học (spec 6.1: không giới hạn thật, nhưng Gateway không bị lạm dụng) */
    GROUP_SOFT_CAP: z.coerce.number().int().positive().default(1000),
    // ---- Dự án 4 (Task 13): cuộc gọi — STUN/TURN (spec mục 7.3). Khóa TURN CHỈ ở server, không bao giờ vào phản hồi/log ----
    /** `none` (chỉ STUN miễn phí, mặc định) | `static` (coturn tự dựng để thử) | `cloudflare` (Realtime TURN, cần CF_TURN_KEY_ID + CF_TURN_API_TOKEN) */
    TURN_PROVIDER: z.enum(['none', 'static', 'cloudflare', 'hf']).default('none'),
    /** `hf`: token Hugging Face (CHỈ ở server, không in/commit) + TTL credential (giây, mặc định 600) */
    HF_TOKEN: z.string().min(1).max(500).optional(),
    HF_TURN_TTL_SEC: z.coerce.number().int().min(60).max(86400).default(600),
    CF_TURN_KEY_ID: z.string().min(1).max(200).optional(),
    CF_TURN_API_TOKEN: z.string().min(1).max(500).optional(),
    /** Danh sách STUN (cách nhau bằng dấu phẩy). Vắng => Cloudflare + Google */
    STUN_URLS: z.string().optional(),
    /** `static`: danh sách URL turn:/turns: (cách nhau bằng dấu phẩy) + tài khoản thử */
    TURN_STATIC_URLS: z.string().optional(),
    TURN_STATIC_USER: z.string().max(300).optional(),
    TURN_STATIC_CREDENTIAL: z.string().max(300).optional(),
    /** Ngân sách TURN mỗi tháng (GB): 70% cảnh báo, 100% ngừng cấp TURN (chỉ còn STUN) */
    TURN_MONTHLY_BUDGET_GB: z.coerce.number().positive().optional(),
    /** Trần số người trong một cuộc gọi (mesh: 6) */
    CALL_MAX_PARTICIPANTS: z.coerce.number().int().min(2).max(6).default(6),
    // ---- Kế hoạch SaaS S1.1 + S1.2: báo lỗi và theo dõi hạn mức (docs/van-hanh/THEO-DOI-LOI-HAN-MUC.md) ----
    /** DSN của project Sentry `becutit-gateway`. Không đặt => không gửi gì ra ngoài */
    SENTRY_DSN: untrimmedUrl.optional(),
    SENTRY_ENVIRONMENT: z.string().regex(/^[\w.-]{1,40}$/).default('production'),
    /** Phiên bản đang chạy (vd. mã commit), hiện trên Sentry */
    SENTRY_RELEASE: z.string().regex(/^[\w.@+-]{1,100}$/).optional(),
    /** Ngưỡng cảnh báo sớm (%). Hạ xuống 1 để thử đường cảnh báo */
    QUOTA_ALERT_PCT: z.coerce.number().min(0.01).max(99).default(80),
    /** Khóa API Neon CHỈ của dự án này (không phải chuỗi nối DB). Thiếu một trong hai => bỏ qua phần giờ chạy và lưu lượng Neon */
    NEON_API_KEY: z.string().min(1).optional(),
    NEON_PROJECT_ID: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
    /** Hạn mức gói miễn phí của Neon mỗi dự án (neon.com/docs/introduction/plans, xem 23/12/2026) */
    NEON_CU_HOURS_LIMIT: z.coerce.number().positive().default(100),
    NEON_TRANSFER_GB_LIMIT: z.coerce.number().positive().default(5),
    /** Cỡ DB tối đa (MB, 0 = không theo dõi) */
    DB_SIZE_LIMIT_MB: z.coerce.number().min(0).default(1000)
  })
  .transform((env) => ({
    ...env,
    // Ngân sách TURN mặc định theo nhà cung cấp: hf chỉ ~10 GB/tháng (mặc định 8), còn lại theo gói Cloudflare ~1.000 GB (mặc định 800)
    TURN_MONTHLY_BUDGET_GB: env.TURN_MONTHLY_BUDGET_GB ?? (env.TURN_PROVIDER === 'hf' ? 8 : 800),
    // Mặc định BẬT ở mọi môi trường (người học nhận tài khoản khách qua POST /v1/auth/guest).
    // AUTH_REQUIRED=false chỉ dành cho test cô lập / thử nhanh: principal ẩn danh `anon:<ip>`.
    AUTH_REQUIRED: env.AUTH_REQUIRED ?? true,
    // Dev/test thiếu JWT_SECRET => sinh ngẫu nhiên mỗi lần chạy (access token cũ hết hiệu lực khi khởi động lại,
    // client tự làm mới bằng refresh token lưu trong DB). Production thiếu => lỗi ở superRefine.
    JWT_SECRET: env.JWT_SECRET ?? (env.NODE_ENV === 'production' ? undefined : randomBytes(32).toString('hex')),
    jwtSecretGenerated: !env.JWT_SECRET && env.NODE_ENV !== 'production',
    AUDIT_IP_SALT: env.AUDIT_IP_SALT ?? (env.NODE_ENV === 'production' ? undefined : randomBytes(32).toString('hex')),
    AUTH_OTP_PEPPER: env.AUTH_OTP_PEPPER ?? (env.NODE_ENV === 'production' ? undefined : randomBytes(32).toString('hex')),
    PGLITE_DIR: env.PGLITE_DIR ?? (env.NODE_ENV === 'test' ? 'memory://' : DEFAULT_PGLITE_DIR),
    TTS_AUDIO_DIR: env.TTS_AUDIO_DIR ?? DEFAULT_TTS_AUDIO_DIR,
    MEDIA_DIR: env.MEDIA_DIR ?? join(dirname(env.TTS_AUDIO_DIR || DEFAULT_TTS_AUDIO_DIR), 'media'),
    BLOB_DIR: env.BLOB_DIR ?? DEFAULT_BLOB_DIR,
    DILIGENCE_ENABLED: env.DILIGENCE_ENABLED ?? false,
    APP_VERSIONS_FILE: env.APP_VERSIONS_FILE ?? DEFAULT_APP_VERSIONS_FILE,
    ADMIN_API_ENABLED: env.ADMIN_API_ENABLED ?? env.NODE_ENV !== 'production',
    CHAT_ENABLED: env.CHAT_ENABLED ?? env.NODE_ENV !== 'production',
    PRIVATE_EVENTS_ENABLED: env.PRIVATE_EVENTS_ENABLED ?? false,
    PRIVATE_EVENT_SHARING_ENABLED: env.PRIVATE_EVENT_SHARING_ENABLED ?? false,
    FRIEND_CHALLENGES_ENABLED: env.FRIEND_CHALLENGES_ENABLED ?? false,
    CHAT_BLOB_URL_SECRET: env.CHAT_BLOB_URL_SECRET ?? (env.NODE_ENV === 'production' ? undefined : randomBytes(32).toString('hex')),
    MAIL_DAILY_CAP: env.MAIL_DAILY_CAP ?? (env.MAIL_PROVIDER === 'resend' ? 90 : 450),
    PUSH_PROVIDER: env.PUSH_PROVIDER ?? (env.NODE_ENV === 'production' ? ('none' as const) : ('log' as const)),
    // Người dùng chọn (2026-12-13): hai tính năng soạn bài bật mặc định trên máy chủ khi đã có khóa thật.
    CONTENT_TTS_PROVIDER: env.CONTENT_TTS_PROVIDER ?? (env.GEMINI_API_KEY ? ('gemini' as const) : ('none' as const)),
    CONTENT_AI_IMPORT_ENABLED: env.CONTENT_AI_IMPORT_ENABLED ?? Boolean(env.LLM_CHAIN || env.GEMINI_API_KEY),
    apkDownloadHosts: env.APK_DOWNLOAD_HOSTS.split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
    corsOrigins: env.CORS_ORIGIN.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  }))
  .superRefine((env, ctx) => {
    if (env.BLOB_PROVIDER === 'r2') {
      for (const key of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'] as const) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: `BLOB_PROVIDER=r2 cần ${key}` });
      }
    }
    if (!env.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'Production bắt buộc cấu hình JWT_SECRET (≥ 32 ký tự)'
      });
    }
    if (!env.AUDIT_IP_SALT) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUDIT_IP_SALT'],
        message: 'Production bắt buộc cấu hình AUDIT_IP_SALT (≥ 32 ký tự, khác JWT_SECRET)'
      });
    }
    if (!env.AUTH_OTP_PEPPER) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_OTP_PEPPER'],
        message: 'Production bắt buộc cấu hình AUTH_OTP_PEPPER (≥ 32 ký tự, khác JWT_SECRET)'
      });
    }
    if (env.MAIL_PROVIDER === 'gmail-smtp' && (!env.MAIL_SMTP_USER || !env.MAIL_SMTP_PASS)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_SMTP_USER'],
        message: 'MAIL_PROVIDER=gmail-smtp cần MAIL_SMTP_USER và MAIL_SMTP_PASS (mật khẩu ứng dụng Gmail)'
      });
    }
    for (const key of ['RESEND_API_KEY', 'MAIL_FROM'] as const) {
      if (env.MAIL_PROVIDER === 'resend' && !env[key]) {
        ctx.addIssue({ code: 'custom', path: [key], message: `MAIL_PROVIDER=resend cần ${key}` });
      }
    }
    if (env.ADMIN_JWT_SECRET && (env.ADMIN_JWT_SECRET === env.JWT_SECRET || env.ADMIN_JWT_SECRET === env.AUDIT_IP_SALT || env.ADMIN_JWT_SECRET === env.AUTH_OTP_PEPPER)) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_JWT_SECRET'],
        message: 'ADMIN_JWT_SECRET phải khác JWT_SECRET, AUDIT_IP_SALT và AUTH_OTP_PEPPER (tách khóa quản trị khỏi khóa app)'
      });
    }
    if (env.ADMIN_BLOB_URL_SECRET && [env.JWT_SECRET, env.AUDIT_IP_SALT, env.AUTH_OTP_PEPPER, env.ADMIN_JWT_SECRET].includes(env.ADMIN_BLOB_URL_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['ADMIN_BLOB_URL_SECRET'],
        message: 'ADMIN_BLOB_URL_SECRET phải khác JWT_SECRET, AUDIT_IP_SALT, AUTH_OTP_PEPPER và ADMIN_JWT_SECRET'
      });
    }
    if (env.CHAT_ENABLED && !env.CHAT_BLOB_URL_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['CHAT_BLOB_URL_SECRET'],
        message: 'Bật chat ở production bắt buộc cấu hình CHAT_BLOB_URL_SECRET (≥ 32 ký tự, khác mọi khóa khác)'
      });
    }
    if (env.CHAT_BLOB_URL_SECRET && [env.JWT_SECRET, env.AUDIT_IP_SALT, env.AUTH_OTP_PEPPER, env.ADMIN_JWT_SECRET, env.ADMIN_BLOB_URL_SECRET].includes(env.CHAT_BLOB_URL_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['CHAT_BLOB_URL_SECRET'],
        message: 'CHAT_BLOB_URL_SECRET phải khác JWT_SECRET, AUDIT_IP_SALT, AUTH_OTP_PEPPER, ADMIN_JWT_SECRET và ADMIN_BLOB_URL_SECRET'
      });
    }
    if (env.TURN_PROVIDER === 'cloudflare' && (!env.CF_TURN_KEY_ID || !env.CF_TURN_API_TOKEN)) {
      ctx.addIssue({ code: 'custom', path: ['CF_TURN_KEY_ID'], message: 'TURN_PROVIDER=cloudflare cần CF_TURN_KEY_ID và CF_TURN_API_TOKEN' });
    }
    if (env.TURN_PROVIDER === 'hf' && env.TURN_MONTHLY_BUDGET_GB !== undefined && env.TURN_MONTHLY_BUDGET_GB > 10) {
      ctx.addIssue({ code: 'custom', path: ['TURN_MONTHLY_BUDGET_GB'], message: 'TURN_PROVIDER=hf chỉ có ~10 GB/tháng: TURN_MONTHLY_BUDGET_GB phải ≤ 10 (mặc định 8)' });
    }
    if (env.TURN_PROVIDER === 'hf' && !env.HF_TOKEN) {
      ctx.addIssue({ code: 'custom', path: ['HF_TOKEN'], message: 'TURN_PROVIDER=hf cần HF_TOKEN' });
    }
    if (env.TURN_PROVIDER === 'static' && !env.TURN_STATIC_URLS) {
      ctx.addIssue({ code: 'custom', path: ['TURN_STATIC_URLS'], message: 'TURN_PROVIDER=static cần TURN_STATIC_URLS' });
    }
    if (env.corsOrigins.includes('*')) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGIN'],
        message: 'Không cho phép wildcard "*" trong CORS_ORIGIN'
      });
    }
  });

export type GatewayConfig = z.infer<typeof EnvSchema> & {
  /** `<ID>_API_KEY` / `_BASE_URL` / `_JSON_MODE` / `CLOUDFLARE_ACCOUNT_ID`… (không dùng để log) */
  aiEnv: Record<string, string>;
};

export function loadConfig(source: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const parsed = EnvSchema.safeParse(blankToUndefined(source));
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Cấu hình Gateway không hợp lệ:\n  ${detail}`);
  }
  const aiEnv = Object.fromEntries(Object.entries(blankToUndefined(source)).filter(([k]) => AI_ENV_RE.test(k))) as Record<string, string>;
  return { ...parsed.data, aiEnv };
}
