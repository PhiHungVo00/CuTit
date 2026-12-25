// Hàm thuần cho công cụ nhắc khi hai PR cùng sửa một tệp.
// Không gọi mạng, không đọc tệp, không phụ thuộc gói ngoài.

export const MARKER = '<!-- pr-overlap -->';
export const BOT_LOGIN = 'github-actions[bot]';
export const COMMENT_FOOTER =
  '_Bình luận tự động (workflow nhac-trung-tep), tự cập nhật tại chỗ._';

const LOCKFILE = 'pnpm-lock.yaml';
const DEFAULT_MAX_FILES = 20;
const DEFAULT_MAX_PRS = 20;
const DEFAULT_MAX_LENGTH = 59000; // Dưới trần 60000 ký tự của GitHub

/** Chuẩn hoá đường dẫn tệp từ API (dùng dấu /, bỏ tiền tố ./). */
export function normalizePath(value) {
  if (typeof value !== 'string') return '';
  let p = value.replace(/\\/g, '/');
  while (p.startsWith('./')) p = p.slice(2);
  return p;
}

/** Bỏ mọi pnpm-lock.yaml ở bất kỳ đường dẫn nào. */
export function isLockfile(filePath) {
  const p = normalizePath(filePath);
  if (!p) return false;
  const base = p.split('/').pop() || '';
  return base.toLowerCase() === LOCKFILE;
}

/** Tác giả dependabot: user.login bắt đầu bằng "dependabot" (không phân biệt hoa thường). */
export function isDependabotLogin(login) {
  return typeof login === 'string' && login.toLowerCase().startsWith('dependabot');
}

/**
 * Lấy danh sách đường dẫn duy nhất từ mảng files của GitHub API.
 * Tính cả previous_filename (tệp bị đổi tên), bỏ qua pnpm-lock.yaml.
 */
export function extractFilePaths(files) {
  const paths = new Set();
  if (!Array.isArray(files)) return [];
  for (const file of files) {
    if (!file || typeof file !== 'object') continue;
    for (const raw of [file.filename, file.previous_filename]) {
      const p = normalizePath(raw);
      if (!p || isLockfile(p)) continue;
      paths.add(p);
    }
  }
  return [...paths].sort();
}

/** Tìm các tệp trùng giữa hai tập đường dẫn. */
export function intersectPaths(a, b) {
  const setB = new Set(b);
  return [...new Set(a)].filter((p) => setB.has(p)).sort();
}

/**
 * Tìm các PR đang mở khác có tệp trùng với PR hiện tại.
 * each openPr: { number, user?: { login }, head?: { ref }, html_url?, files? }
 */
export function findOverlaps(currentFiles, openPrs, { currentNumber } = {}) {
  const current = Array.isArray(currentFiles)
    ? currentFiles.map(normalizePath).filter((p) => p && !isLockfile(p))
    : [];
  const overlaps = [];
  if (!Array.isArray(openPrs)) return overlaps;
  for (const pr of openPrs) {
    if (!pr || typeof pr !== 'object') continue;
    if (pr.number === currentNumber) continue;
    if (isDependabotLogin(pr.user?.login)) continue;
    const other = extractFilePaths(pr.files);
    const shared = intersectPaths(current, other);
    if (!shared.length) continue;
    overlaps.push({
      number: pr.number,
      branch: typeof pr.head?.ref === 'string' ? pr.head.ref : '',
      url: typeof pr.html_url === 'string' ? pr.html_url : '',
      files: shared,
    });
  }
  overlaps.sort((x, y) => Number(x.number) - Number(y.number));
  return overlaps;
}

/** Làm sạch một giá trị để đặt trong code span Markdown. */
export function sanitizeInline(value, maxLen = 200) {
  let s = String(value ?? '')
    // Bỏ ký tự điều khiển, xuống dòng, ký tự phân tách dòng
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/`/g, "'")
    .replace(/</g, '‹')
    .replace(/>/g, '›')
    .replace(/@/g, '@\u200b')
    .trim();
  if (s.length > maxLen) s = `${s.slice(0, maxLen - 1)}…`;
  return s;
}

/** Bọc giá trị không tin cậy trong code span an toàn. */
export function codeSpan(value, maxLen = 200) {
  return `\`${sanitizeInline(value, maxLen)}\``;
}

/** Văn bản thường an toàn: một dòng, không HTML, không @mention. */
export function sanitizePlain(value, maxLen = 500) {
  let s = String(value ?? '')
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`/g, "'")
    .replace(/@/g, '@\u200b');
  if (s.length > maxLen) s = `${s.slice(0, maxLen - 1)}…`;
  return s;
}

function safeUrl(url) {
  if (typeof url !== 'string') return '';
  if (!/^https?:\/\/[^\s()<>`]+$/i.test(url)) return '';
  return url;
}

function withFooter(lines, maxLength) {
  const footerLines = ['', COMMENT_FOOTER];
  let body = [...lines];
  const fits = () => [...body, ...footerLines].join('\n').length <= maxLength;
  while (!fits() && body.length > 0) {
    body.pop();
  }
  if (!fits()) {
    // Cực hiếm: maxLength quá nhỏ cho cả footer
    const joined = [...body, ...footerLines].join('\n');
    return joined.slice(0, Math.max(0, maxLength - 1)) + '…';
  }
  const result = [...body, ...footerLines].join('\n');
  // Nếu vừa cắt mất dòng nội dung thì thêm dấu báo đã rút gọn
  if (body.length < lines.length) {
    const trimmed = [...body, '', '… (nội dung đã được rút gọn)', ...footerLines].join('\n');
    if (trimmed.length <= maxLength) return trimmed;
  }
  return result;
}

/** Dựng bình luận khi có tệp trùng. */
export function buildComment(
  overlaps,
  { maxFilesPerPr = DEFAULT_MAX_FILES, maxPrs = DEFAULT_MAX_PRS, maxLength = DEFAULT_MAX_LENGTH } = {},
) {
  const lines = [
    MARKER,
    '### Nhắc: có PR khác đang sửa cùng tệp',
    '',
    'Các PR dưới đây đang sửa chung tệp với PR này. Hãy trao đổi với người đang giữ các PR đó trước khi sửa tiếp để tránh xung đột.',
    '',
  ];
  const shown = overlaps.slice(0, maxPrs);
  for (const o of shown) {
    const url = safeUrl(o.url);
    const link = url ? `[#${o.number}](${url})` : `#${o.number}`;
    lines.push(`- **PR ${link}** · nhánh ${codeSpan(o.branch || '(không rõ)', 120)}`);
    const files = Array.isArray(o.files) ? o.files : [];
    for (const f of files.slice(0, maxFilesPerPr)) {
      lines.push(`  - ${codeSpan(f)}`);
    }
    if (files.length > maxFilesPerPr) {
      lines.push(`  - … và ${files.length - maxFilesPerPr} tệp nữa`);
    }
  }
  if (overlaps.length > maxPrs) {
    lines.push(`- … và ${overlaps.length - maxPrs} PR nữa`);
  }
  return withFooter(lines, maxLength);
}

/** Dựng bình luận khi hết trùng (để sửa bình luận cũ tại chỗ). */
export function buildNoOverlapComment() {
  return [
    MARKER,
    '### Nhắc trùng tệp: đã hết',
    '',
    'Hiện không còn trùng tệp nào với các PR đang mở khác. Bình luận này được giữ lại và sẽ tự cập nhật khi PR thay đổi.',
    '',
    COMMENT_FOOTER,
  ].join('\n');
}

/** Dựng bảng tóm tắt ghi vào GITHUB_STEP_SUMMARY. */
export function buildSummary({
  currentNumber,
  dependabot = false,
  overlaps = [],
  warnings = [],
  note = '',
  maxFilesPerPr = DEFAULT_MAX_FILES,
} = {}) {
  const lines = ['## Nhắc trùng tệp PR', ''];
  lines.push(
    `- PR hiện tại: ${Number.isFinite(Number(currentNumber)) ? `#${Number(currentNumber)}` : '(không rõ)'}`,
  );
  if (dependabot) {
    lines.push('- PR của dependabot: bỏ qua kiểm tra trùng tệp.');
  } else if (!overlaps.length) {
    lines.push('- Kết quả: không có tệp nào trùng với các PR đang mở khác.');
  } else {
    lines.push(`- Kết quả: trùng tệp với ${overlaps.length} PR đang mở khác.`);
    lines.push('');
    for (const o of overlaps) {
      lines.push(`### PR #${Number(o.number)} · nhánh ${codeSpan(o.branch || '(không rõ)', 120)}`);
      const files = Array.isArray(o.files) ? o.files : [];
      for (const f of files.slice(0, maxFilesPerPr)) lines.push(`- ${codeSpan(f)}`);
      if (files.length > maxFilesPerPr) {
        lines.push(`- … và ${files.length - maxFilesPerPr} tệp nữa`);
      }
      lines.push('');
    }
  }
  if (note) lines.push('', `- Ghi chú: ${sanitizePlain(note)}`);
  if (Array.isArray(warnings) && warnings.length) {
    lines.push('', '### Cảnh báo', '');
    for (const w of warnings) lines.push(`- ${sanitizePlain(w)}`);
  }
  return `${lines.join('\n')}\n`;
}
