// Chỉ dùng trong test (đọc tệp bằng node:fs): không nằm trong src/ nên không bị biên dịch hay đóng vào bundle.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });

/** Các dòng mã nguồn (.ts/.tsx/.css, trừ test) dưới `dir` còn ký tự emoji, dạng "tệp:dòng: nội dung" */
export function findEmojiIcons(dir) {
  return files(dir).flatMap((p) =>
    readFileSync(p, 'utf8')
      .split('\n')
      .flatMap((line, i) => (/\p{Extended_Pictographic}/u.test(line) ? [`${p}:${i + 1}: ${line.trim()}`] : []))
  );
}
