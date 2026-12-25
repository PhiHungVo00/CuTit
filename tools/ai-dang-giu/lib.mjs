// Hàm thuần cho công cụ "ai đang giữ việc": so khớp đường dẫn/từ khóa,
// phân tích kết quả git và dựng báo cáo tiếng Việt. Không gọi lệnh, không gọi mạng.

export const MAX_FILES = 10;

// Ký tự điều khiển (C0, DEL, C1, xuống dòng phân đoạn) → khoảng trắng.
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

export function sanitizeInline(value) {
  return String(value ?? '')
    .replace(CONTROL_RE, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function normalizeRepoPath(value) {
  return String(value ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/{2,}/g, '/');
}

export function normalizeArg(value) {
  let s = String(value ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/');
  while (s.startsWith('./')) s = s.slice(2);
  s = s.replace(/\/+$/, '');
  if (s === '.' || s === '') return '';
  return s;
}

export function isLockfile(value) {
  return /(^|\/)pnpm-lock\.yaml$/.test(normalizeRepoPath(value));
}

// Khớp đúng đường dẫn, tiền tố thư mục, hoặc đuôi đường dẫn theo ranh giới "/".
export function pathMatchesArg(target, argNorm) {
  if (!argNorm) return false;
  const t = normalizeRepoPath(target);
  if (!t) return false;
  if (t === argNorm) return true;
  if (t.startsWith(`${argNorm}/`)) return true;
  if (t.endsWith(`/${argNorm}`)) return true;
  return false;
}

function argVariants(arg) {
  const raw = String(arg ?? '').trim();
  const norm = normalizeArg(arg);
  const out = [];
  if (raw) out.push(raw);
  if (norm && norm !== raw) out.push(norm);
  return out;
}

export function keywordMatches(keyword, fields) {
  const needle = String(keyword ?? '').toLowerCase();
  if (!needle) return false;
  return fields.some(
    (field) => typeof field === 'string' && field.toLowerCase().includes(needle),
  );
}

/**
 * So một mục (issue/PR/nhánh/worktree) với mọi tham số.
 * Mỗi tham số vừa so như đường dẫn vừa so như từ khóa (không phân biệt hoa thường).
 * Bỏ qua pnpm-lock.yaml.
 */
export function matchTarget(target, args) {
  const fields = [target?.title, target?.body, target?.branch];
  const paths = (target?.paths || [])
    .map(normalizeRepoPath)
    .filter((p) => p && !isLockfile(p));

  const matchedPaths = [];
  for (const p of paths) {
    const lower = p.toLowerCase();
    const hit = args.some((arg) => {
      const norm = normalizeArg(arg);
      if (pathMatchesArg(p, norm)) return true;
      return argVariants(arg).some((v) => lower.includes(v.toLowerCase()));
    });
    if (hit) matchedPaths.push(p);
  }

  const keywordHit = args.some((arg) =>
    argVariants(arg).some((v) => keywordMatches(v, fields)),
  );

  const uniquePaths = [...new Set(matchedPaths)].sort();
  return {
    matched: uniquePaths.length > 0 || keywordHit,
    matchedPaths: uniquePaths,
  };
}

// Ký tự có thể là một phần tên nhánh (dùng làm ranh giới token khi dò tên nhánh trong nội dung issue).
const BRANCH_CHAR_RE = /[\p{L}\p{N}_/-]/u;

// Nội dung có chứa đúng tên nhánh hiện tại theo ranh giới token không.
// Không bao giờ khớp khi nhánh rỗng hoặc là main.
export function contentContainsBranch(content, branch) {
  const needle = String(branch ?? '').trim();
  if (!needle || needle === 'main') return false;
  const text = String(content ?? '');
  let from = 0;
  while (from <= text.length) {
    const idx = text.indexOf(needle, from);
    if (idx < 0) return false;
    const before = idx > 0 ? text[idx - 1] : '';
    const end = idx + needle.length;
    const after = end < text.length ? text[end] : '';
    const beforeOk = !before || !BRANCH_CHAR_RE.test(before);
    const afterOk = !after || !BRANCH_CHAR_RE.test(after);
    if (beforeOk && afterOk) return true;
    from = idx + 1;
  }
  return false;
}

export function issueMatchesBranch(issue, branch) {
  return (
    contentContainsBranch(issue?.title, branch) ||
    contentContainsBranch(issue?.body, branch)
  );
}

// git status --porcelain -z: mục cách nhau bởi NUL; đổi tên/copy có thêm đường dẫn cũ ở mục kế.
export function parseStatusPorcelainZ(output) {
  const tokens = String(output ?? '').split('\0');
  const paths = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    const status = token.slice(0, 2);
    const p = token.slice(3);
    if (p) paths.push(p);
    if (/[RC]/.test(status)) {
      const old = tokens[i + 1];
      if (old) {
        paths.push(old);
        i += 1;
      }
    }
  }
  return [...new Set(paths)];
}

// git worktree list --porcelain
export function parseWorktreesPorcelain(text) {
  const entries = [];
  let cur = null;
  const flush = () => {
    if (cur && cur.path) entries.push(cur);
    cur = null;
  };
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (line.trim() === '') {
      flush();
      continue;
    }
    if (line.startsWith('worktree ')) {
      flush();
      cur = {
        path: line.slice('worktree '.length),
        branch: '',
        bare: false,
        detached: false,
        prunable: false,
      };
    } else if (!cur) {
      continue;
    } else if (line.startsWith('branch ')) {
      cur.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '');
    } else if (line === 'bare') {
      cur.bare = true;
    } else if (line === 'detached') {
      cur.detached = true;
    } else if (line === 'prunable' || line.startsWith('prunable ')) {
      cur.prunable = true;
    }
  }
  flush();
  return entries;
}

// Đầu ra --jq của gh api: mỗi tên tệp một dòng.
export function parseJqLines(output) {
  return String(output ?? '')
    .split(/\r?\n/)
    .filter((line) => line !== '');
}

export function formatFiles(paths, max = MAX_FILES) {
  const list = (paths || []).map(sanitizeInline).filter(Boolean);
  if (list.length === 0) return '';
  const shown = list.slice(0, max);
  const rest = list.length - shown.length;
  return `${shown.join(', ')}${rest > 0 ? ` và ${rest} tệp nữa` : ''}`;
}

function sourceErrorLine(label, error) {
  const reason = sanitizeInline(error);
  return `KHÔNG kiểm được ${label}${reason ? `: ${reason}` : ''}`;
}

/**
 * Dựng báo cáo từ kết quả 4 nguồn.
 * state: { args, issues, prs, branches, worktrees }
 * mỗi nguồn: { ok, error, items: [...] }
 */
export function buildReport(state) {
  const { args = [], issues, prs, branches, worktrees } = state;
  const lines = [];
  lines.push(`Đang dò ai đang giữ: ${args.map(sanitizeInline).join(', ')}`);
  lines.push('');

  let failures = 0;
  let holders = 0;

  const fail = (label, error) => {
    failures += 1;
    lines.push(sourceErrorLine(label, error));
  };
  const addFiles = (paths) => {
    if (!paths || paths.length === 0) return;
    lines.push(`  tệp khớp: ${formatFiles(paths)}`);
  };

  if (!issues?.ok) fail('issue đang mở', issues?.error);
  if (issues?.items?.length) {
    lines.push(`Issue đang mở khớp (${issues.items.length}):`);
    for (const it of issues.items) {
      lines.push(
        `- #${it.number} ${sanitizeInline(it.title)}${it.isSelf ? ' (của bạn)' : ''} — ${sanitizeInline(it.url)}`,
      );
      if (!it.isSelf) holders += 1;
    }
    lines.push('');
  }

  if (!prs?.ok) fail('PR đang mở', prs?.error);
  if (prs?.items?.length) {
    lines.push(`PR đang mở khớp (${prs.items.length}):`);
    for (const it of prs.items) {
      let line = `- #${it.number}`;
      if (it.title) line += ` ${sanitizeInline(it.title)}`;
      const meta = [];
      if (it.branch) meta.push(`nhánh ${sanitizeInline(it.branch)}`);
      if (it.isDraft) meta.push('nháp');
      if (it.isCrossRepository) meta.push('từ fork');
      if (meta.length) line += ` (${meta.join(', ')})`;
      if (it.isSelf) line += ' (của bạn)';
      line += ` — ${sanitizeInline(it.url)}`;
      lines.push(line);
      addFiles(it.matchedPaths);
      if (!it.isSelf) holders += 1;
    }
    lines.push('');
  }

  if (!branches?.ok) fail('nhánh remote', branches?.error);
  if (branches?.items?.length) {
    lines.push(`Nhánh remote có commit mới trong 7 ngày, chưa vào origin/main, khớp (${branches.items.length}):`);
    for (const it of branches.items) {
      lines.push(`- ${sanitizeInline(it.name)}${it.isSelf ? ' (của bạn)' : ''}`);
      addFiles(it.matchedPaths);
      if (!it.isSelf) holders += 1;
    }
    lines.push('');
  }

  if (!worktrees?.ok) fail('worktree', worktrees?.error);
  if (worktrees?.items?.length) {
    lines.push(`Worktree có thay đổi chưa commit khớp (${worktrees.items.length}):`);
    for (const it of worktrees.items) {
      const branch = it.branch ? ` (nhánh ${sanitizeInline(it.branch)})` : '';
      lines.push(
        `- ${sanitizeInline(it.path)}${branch}${it.isSelf ? ' (của bạn)' : ''}`,
      );
      addFiles(it.matchedPaths);
      if (!it.isSelf) holders += 1;
    }
    lines.push('');
  }

  const incomplete = failures > 0;
  let exitCode;
  if (holders > 0) {
    exitCode = 1;
    lines.push(
      `Kết luận: CÓ ${holders} mục đang giữ — hỏi chủ trước khi sửa.${
        incomplete ? ' (Vẫn còn nguồn KHÔNG kiểm được ở trên.)' : ''
      }`,
    );
  } else if (incomplete) {
    exitCode = 2;
    lines.push(
      'Kết luận: CHƯA ĐỦ DỮ LIỆU — có nguồn KHÔNG kiểm được ở trên; chưa thể kết luận.',
    );
  } else {
    exitCode = 0;
    lines.push('Kết luận: không ai đang giữ — có thể nhận việc (nhớ mở issue trước khi sửa).');
  }

  return { text: lines.join('\n'), exitCode, holders, incomplete };
}
