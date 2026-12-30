export const PASSWORD_MIN = 8;

// Tập con của danh sách Gateway, cộng từ ngữ cảnh dài ít nhất PASSWORD_MIN.
export const LEARNER_COMMON_PASSWORDS = [
  '12345678', '123456789', '1234567890', '11111111', '123123123', '12341234', '12344321', '87654321', '11223344',
  'password', 'password1', 'password123', 'passw0rd', 'iloveyou', 'qwertyui', 'qwertyuiop', 'qwerty123', 'abc12345', 'abcd1234',
  '1q2w3e4r', '1q2w3e4r5t', '1qaz2wsx', '1a2b3c4d', '1234abcd', '1234qwer', '12121212', '10101010', '22222222', '88888888',
  'trustno1', 'sunshine', 'princess', 'baseball', 'football', 'superman', 'computer', 'internet', 'whatever', 'starwars',
  'jennifer', 'michelle', 'chocolate', 'butterfly', 'letmein1', 'welcome1', 'changeme', 'hoctiengviet', 'tiengviet',
] as const;

const commonPasswords: ReadonlySet<string> = new Set(LEARNER_COMMON_PASSWORDS);
const contextWords: ReadonlySet<string> = new Set(['becutit', 'cutit', 'hoctiengviet', 'tiengviet', 'matkhau', 'password']);
const bare = (value: string) => value.replace(/[._]/g, '');

export type PasswordProblem = 'short' | 'username' | 'repeated' | 'common';

export function passwordProblem(password: string, username: string): PasswordProblem | null {
  if (password.length < PASSWORD_MIN) return 'short';

  const p = password.normalize('NFC').toLowerCase();
  const u = username.normalize('NFC').toLowerCase();
  const bareUsername = bare(u);
  if ((u && p === u) || (bareUsername && bare(p) === bareUsername)) return 'username';
  if (/^(.)\1*$/u.test(p)) return 'repeated';
  if (commonPasswords.has(p) || contextWords.has(p)) return 'common';
  return null;
}
