import { hash, verify } from '@node-rs/argon2';
import { COMMON_PASSWORDS } from './commonPasswords.js';

/** Algorithm.Argon2id = 2 (const enum của thư viện — không dùng trực tiếp được khi bật isolatedModules) */
const ARGON2ID = 2;

/**
 * Mật khẩu (dự án 3, spec 5.2): argon2id theo khuyến nghị OWASP Password Storage Cheat Sheet
 * (m = 19 MiB, t = 2, p = 1). Thư viện `@node-rs/argon2` (MIT, bản dựng sẵn — không cần build native trên Windows).
 * Chuỗi băm dạng PHC (`$argon2id$v=19$m=19456,t=2,p=1$…`) mang theo tham số => nâng tham số sau này vẫn kiểm được hash cũ.
 *
 * Quy tắc "mật khẩu yếu" theo NIST SP 800-63B (không bắt ký hiệu/chữ hoa, chỉ chặn mật khẩu hay gặp và theo ngữ cảnh).
 */
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

/**
 * Chuẩn hóa Unicode NFC trước khi băm/kiểm (NIST SP 800-63B 5.1.1.2): mật khẩu có dấu tiếng Việt gõ bằng bộ gõ dựng
 * sẵn (NFC) hay tổ hợp (NFD, ví dụ một số bàn phím/Unikey) phải cho cùng một chuỗi băm.
 */
const normalize = (password: string): string => password.normalize('NFC');

export function hashPassword(password: string): Promise<string> {
  return hash(normalize(password), OPTIONS);
}

/** Sai mật khẩu hoặc hash hỏng => false (không ném) */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, normalize(password));
  } catch {
    return false;
  }
}

/**
 * Hash giả tính một lần: khi tên đăng nhập KHÔNG tồn tại vẫn chạy một lần argon2 verify cùng tham số, để thời gian trả
 * `invalid_credentials` gần giống hệt trường hợp sai mật khẩu (không dò được tên qua thời gian phản hồi).
 */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('becutit-dummy-password-for-timing');
  await verifyPassword(await dummyHash, password);
}

/** Ngữ cảnh riêng của app (NIST: "context-specific words") */
const CONTEXT_WORDS = ['becutit', 'cutit', 'hoctiengviet', 'tiengviet', 'matkhau', 'password'];

/**
 * Đuôi dễ đoán: xét các chữ số trong đuôi số/ký hiệu/khoảng trắng ở cuối mật khẩu.
 * Dễ đoán khi ít hơn 4 chữ số, là năm 19xx/20xx, dãy liên tiếp tăng/giảm (1234, 4321) hoặc cùng một chữ số (0000).
 */
function isPredictableTail(tail: string): boolean {
  const digits = tail.replace(/[^\p{N}]/gu, '');
  if (digits.length < 4) return true;
  if (/^(?:19|20)\d{2}$/u.test(digits)) return true;
  if (/^(\p{N})\1+$/u.test(digits)) return true;
  const step = Number(digits[1]) - Number(digits[0]);
  if (step !== 1 && step !== -1) return false;
  for (let i = 2; i < digits.length; i++) {
    if (Number(digits[i]) - Number(digits[i - 1]) !== step) return false;
  }
  return true;
}

/**
 * true = mật khẩu yếu theo luật QUẢN TRỊ (=> 400 weak_password). Mật khẩu đã qua PasswordSchema (8–128 ký tự).
 * - trùng đúng một mục trong ~10 000 mật khẩu phổ biến (không phân biệt hoa thường), hoặc chỉ một ký tự lặp lại: `password`, `aaaaaaaa`;
 * - bỏ số/ký hiệu ở đuôi, phần đầu (≥ 4 ký tự) là từ ngữ cảnh của app: `becutit4821`;
 * - bỏ số/ký hiệu ở đuôi, phần đầu (≥ 4 ký tự) nằm trong danh sách phổ biến CHỈ yếu khi đuôi dễ đoán (xem `isPredictableTail`):
 *   `password123`, `iloveyou2024!`, `dragon1234` yếu; `hung4821`, `dragon4821` được nhận;
 * - chứa tên đăng nhập (bỏ dấu chấm/gạch dưới cũng tính): chỉ yếu khi bỏ một lần tên ra, phần còn lại ngắn hơn 4 ký tự
 *   hoặc chỉ gồm số/ký hiệu với đuôi dễ đoán: `mai.le2024`, `maile123`, `Mai.Le` yếu; `mai.le4821`, `mai.le@Saigon4821` được nhận.
 */
export function isWeakAdminPassword(password: string, username: string): boolean {
  const p = password.normalize('NFC').toLowerCase();
  if (COMMON_PASSWORDS.has(p)) return true;
  const stem = p.replace(/[\p{N}\p{P}\p{S}\s]+$/u, '');
  if (stem.length >= 4 && CONTEXT_WORDS.includes(stem)) return true;
  if (stem.length >= 4 && COMMON_PASSWORDS.has(stem) && isPredictableTail(p.slice(stem.length))) return true;
  if (/^(.)\1*$/u.test(p)) return true;
  const u = username.toLowerCase();
  const bare = (s: string) => s.replace(/[._]/g, '');
  const remainders: string[] = [];
  if (u.length >= 3) {
    if (p.includes(u)) remainders.push(p.replace(u, ''));
    const bp = bare(p);
    if (bare(u) && bp.includes(bare(u))) remainders.push(bp.replace(bare(u), ''));
  }
  if (remainders.some((rest) => rest.length < 4 || (/^[\p{N}\p{P}\p{S}\s]+$/u.test(rest) && isPredictableTail(rest)))) return true;
  return false;
}

/**
 * true = mật khẩu yếu theo luật NGƯỜI HỌC (=> 400 weak_password). Mật khẩu đã qua PasswordSchema (8–128 ký tự).
 * Chuẩn hóa NFC + chữ thường; chỉ chặn khi:
 * - nguyên mật khẩu có trong COMMON_PASSWORDS;
 * - chỉ một ký tự lặp lại (tính theo code point);
 * - trùng đúng tên đăng nhập, kể cả khi bỏ dấu chấm/gạch dưới ở cả hai bên (tên rỗng sau khi bỏ dấu không tính);
 * - nguyên mật khẩu có trong CONTEXT_WORDS.
 * Không suy đoán theo phần đầu/phần đuôi.
 */
export function isWeakLearnerPassword(password: string, username: string): boolean {
  const p = password.normalize('NFC').toLowerCase();
  if (COMMON_PASSWORDS.has(p) || CONTEXT_WORDS.includes(p)) return true;
  if (/^(.)\1*$/u.test(p)) return true;
  const u = username.normalize('NFC').toLowerCase();
  const bare = (s: string) => s.replace(/[._]/g, '');
  if (u && p === u) return true;
  const bu = bare(u);
  return bu.length > 0 && bare(p) === bu;
}
