import { appendFile } from 'node:fs/promises';

const githubOrigin = 'https://api.github.com';
const repo = `${githubOrigin}/repos/PhiHungVo00/CuTit`;
const apkUrl = 'https://becutit.me/apk/app-versions.json';
const nextLink = /<(https:\/\/api\.github\.com\/[^>]+)>;\s*rel="next"/;

const ketQua = {
  success: 'Thành công', failure: 'Thất bại', cancelled: 'Đã hủy', skipped: 'Bỏ qua',
  timed_out: 'Hết thời gian', action_required: 'Cần xử lý', neutral: 'Trung tính',
  stale: 'Đã cũ', startup_failure: 'Lỗi khởi động',
  queued: 'Đang xếp hàng', in_progress: 'Đang chạy',
  waiting: 'Đang chờ', pending: 'Đang chờ', requested: 'Đã yêu cầu chạy', completed: 'Đã kết thúc',
};
const dinhDangGio = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short',
});

async function docJson(url, fetchImpl, token) {
  const headers = { 'User-Agent': 'cutit-tong-hop' };
  if (new URL(url).origin === githubOrigin) {
    headers.Accept = 'application/vnd.github+json';
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let statusCode;
  try {
    const phanHoi = await fetchImpl(url, {
      method: 'GET', headers, signal: AbortSignal.timeout(20_000),
    });
    statusCode = phanHoi.status;
    const body = await phanHoi.json();
    return { statusCode, body, link: phanHoi.headers.get('link') };
  } catch {
    return { statusCode, error: true };
  }
}

function loiDoc(phanHoi) {
  if (phanHoi.statusCode >= 400) return `máy chủ trả lỗi HTTP ${phanHoi.statusCode}`;
  if (phanHoi.error) return 'yêu cầu thất bại hoặc phản hồi không phải JSON';
  return 'phản hồi thiếu dữ liệu hoặc sai định dạng';
}

function laDanhSach(body) {
  return Array.isArray(body) && body.every((muc) => muc && typeof muc === 'object');
}

async function docDanhSach(url, doc) {
  const daDoc = new Set();
  const muc = new Map();
  while (url) {
    if (daDoc.has(url)) return { loi: loiDoc({}) };
    daDoc.add(url);

    const phanHoi = await doc(url);
    if (phanHoi.statusCode !== 200 || !laDanhSach(phanHoi.body)) {
      return { loi: loiDoc(phanHoi) };
    }

    // Giữ vị trí xuất hiện đầu tiên và nội dung mới nhất nếu một mục lặp giữa các trang.
    for (const viec of phanHoi.body) muc.set(viec.number, viec);
    url = phanHoi.link?.match(nextLink)?.[1];
  }
  return { muc: [...muc.values()] };
}

function escapeTieuDe(tieuDe) {
  // Mã hóa dấu câu để Markdown không nhận cú pháp hoặc tự tạo liên kết từ tiêu đề.
  // Ngắt @mention cả khi trình hiển thị đã giải mã thực thể HTML.
  return String(tieuDe)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/[!-/:-@\[-`{-~]/g, (kyTu) =>
      kyTu === '@' ? '&#64;&#8203;' : `&#${kyTu.charCodeAt(0)};`);
}

function themMuc(dong, ten, ketQuaDoc, loc) {
  dong.push('');
  if (ketQuaDoc.loi) {
    dong.push(`### ${ten} — Chưa lấy được danh sách: ${ketQuaDoc.loi}.`);
    return;
  }

  const muc = ketQuaDoc.muc.filter(loc);
  dong.push(`### ${ten} (${muc.length})`, '');
  if (muc.length === 0) dong.push('- Không có mục nào.');
  for (const viec of muc) {
    dong.push(`- #${viec.number} ${escapeTieuDe(viec.title)} — ${viec.html_url}`);
  }
}

function tongHopPhatHanh(dong, phanHoiApk, phanHoiGitHub) {
  dong.push('## TỔNG HỢP PHÁT HÀNH — CuTit', '', '### Phiên bản đang đăng', '');
  const { apk, web } = phanHoiApk.body ?? {};
  const loiApk = phanHoiApk.statusCode !== 200 || typeof apk?.latestVersion !== 'string' || !apk.latestVersion;
  if (loiApk) {
    dong.push(`- Chưa đọc được phiên bản: ${loiDoc(phanHoiApk)}.`);
  } else {
    const build = Number.isInteger(apk.latestBuild) ? ` (bản dựng ${apk.latestBuild})` : '';
    dong.push(`- Android APK ${apk.latestVersion}${build}`);
    if (apk.apkFile?.url) dong.push(`- Tải APK: ${apk.apkFile.url}`);
    if (web?.latestVersion) dong.push(`- Web ${web.latestVersion}`);
  }

  dong.push('', '### 5 lượt chạy phát hành gần nhất trên main', '');
  const luotChay = phanHoiGitHub.body?.workflow_runs;
  const loiLuotChay = phanHoiGitHub.statusCode !== 200 || !laDanhSach(luotChay);
  if (loiLuotChay) {
    dong.push(`- Chưa lấy được lượt chạy: ${loiDoc(phanHoiGitHub)}.`);
  } else if (luotChay.length === 0) {
    dong.push('- Chưa có lượt chạy nào.');
  } else {
    for (const luot of luotChay) {
      const ma = luot.conclusion || luot.status;
      const trangThai = Object.hasOwn(ketQua, ma) ? ketQua[ma] : 'Chưa rõ kết quả';
      const mocGio = Date.parse(luot.created_at);
      const gio = Number.isFinite(mocGio) ? ` · ${dinhDangGio.format(mocGio)}` : '';
      dong.push(`- Lượt #${luot.run_number} — ${trangThai}${gio} — ${luot.html_url}`);
    }
  }
  return loiApk || loiLuotChay;
}

export async function run({
  fetchImpl = fetch,
  env = process.env,
  stdout = process.stdout,
} = {}) {
  const doc = (url) => docJson(url, fetchImpl, env.GITHUB_TOKEN);
  const [apk, luotChay, issues, prs] = await Promise.all([
    doc(apkUrl),
    doc(`${repo}/actions/workflows/phat-hanh.yml/runs?branch=main&per_page=5`),
    docDanhSach(`${repo}/issues?state=open&per_page=100`, doc),
    docDanhSach(`${repo}/pulls?state=open&per_page=100`, doc),
  ]);

  const dong = [];
  const loiPhatHanh = tongHopPhatHanh(dong, apk, luotChay);
  dong.push('', '## VIỆC ĐANG MỞ — CuTit');
  themMuc(dong, 'Issue đang mở', issues, (viec) => !Object.hasOwn(viec, 'pull_request'));
  themMuc(dong, 'PR nháp', prs, (viec) => viec.draft === true);
  themMuc(dong, 'PR mở sẵn sàng rà', prs, (viec) => viec.draft === false);

  const markdown = dong.join('\n') + '\n';
  stdout.write(markdown);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, markdown, 'utf8');
  return loiPhatHanh || issues.loi || prs.loi ? 1 : 0;
}

if (import.meta.main) process.exitCode = await run();
