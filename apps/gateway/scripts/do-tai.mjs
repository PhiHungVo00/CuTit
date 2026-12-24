/**
 * Đo tải Gateway trên máy riêng — KHÔNG chạy vào máy chủ thật (đốt hạn mức Neon).
 *   DATABASE_URL=postgres://... node scripts/do-tai.mjs
 * Biến: MUC (số người, mặc định 50,100,200,400), GIAY (mỗi mức, 60), TRE_DB_MS (độ trễ khứ hồi tới DB, 70: Hàn Quốc ↔ Singapore),
 *       LOI (danh sách CPU cho Gateway, "0,1"), HEAP_MB (512), NHIP (giây giữa hai lượt của một người, 20).
 * Mỗi người ảo: có tài khoản khách, mỗi NHIP giây một lượt gồm đồng bộ kết quả học rồi đọc tùy chỉnh.
 * NHIP 20 là GIẢ ĐỊNH (app gửi 2 giây sau mỗi lần có kết quả, một câu hỏi mất khoảng 10–30 giây), chưa đo từ người học thật.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createConnection, createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const dbUrl = new URL(process.env.DATABASE_URL ?? '');
if (!['localhost', '127.0.0.1'].includes(dbUrl.hostname)) throw new Error('Chỉ đo với Postgres trên máy này');
const levels = (process.env.MUC ?? '50,100,200,400').split(',').map(Number);
const seconds = Number(process.env.GIAY ?? 60);
const oneWay = Number(process.env.TRE_DB_MS ?? 70) / 2;
const pace = Number(process.env.NHIP ?? 20) * 1000;
const PORT = 4700;

/** Chuyển tiếp TCP có độ trễ, giữ đúng thứ tự gói */
const proxy = createServer((c) => {
  const s = createConnection({ host: dbUrl.hostname, port: Number(dbUrl.port || 5432) });
  for (const [a, b] of [[c, s], [s, c]]) {
    a.setNoDelay(true);
    a.on('data', (d) => setTimeout(() => !b.destroyed && b.write(d), oneWay));
    a.on('close', () => setTimeout(() => b.destroy(), oneWay));
    a.on('error', () => b.destroy());
  }
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const viaProxy = new URL(dbUrl);
viaProxy.hostname = '127.0.0.1';
viaProxy.port = String(proxy.address().port);

const secret = () => randomUUID() + randomUUID();
const gw = spawn(
  'taskset',
  ['-c', process.env.LOI ?? '0,1', process.execPath, `--max-old-space-size=${process.env.HEAP_MB ?? 512}`, fileURLToPath(new URL('../dist/index.js', import.meta.url))],
  {
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', PORT: String(PORT), HOST: '127.0.0.1', DATABASE_URL: viaProxy.toString(),
      JWT_SECRET: secret(), AUDIT_IP_SALT: secret(), AUTH_OTP_PEPPER: secret(), CORS_ORIGIN: 'http://localhost',
      BECUTIT_ENV_FILE: 'khong-co-tep.env', BLOB_DIR: '/tmp/do-tai-blobs'
    }
  }
);
process.on('exit', () => gw.kill('SIGKILL'));
process.on('SIGTERM', () => process.exit(1));
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; ; i++) {
  if (await fetch(`${base}/healthz/db`).then((r) => r.ok, () => false)) break;
  if (i > 300) throw new Error('Gateway không khởi động');
  await sleep(500);
}

const rss = async () => {
  const { readFile } = await import('node:fs/promises');
  return Math.round(Number(/VmRSS:\s+(\d+)/.exec(await readFile(`/proc/${gw.pid}/status`, 'utf8'))[1]) / 1024);
};
const pct = (a, p) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0);

let samples = [];
let errors = {};
async function call(path, init, record = true) {
  const t = performance.now();
  try {
    const r = await fetch(base + path, { ...init, signal: AbortSignal.timeout(15_000) });
    const body = await r.text();
    if (record) {
      samples.push(performance.now() - t);
      if (!r.ok) errors[r.status] = (errors[r.status] ?? 0) + 1;
    }
    return r.ok ? JSON.parse(body) : null;
  } catch {
    if (record) errors['quá giờ'] = (errors['quá giờ'] ?? 0) + 1;
    return null;
  }
}

const users = [];
async function addUser() {
  const n = users.length;
  const ip = `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`; // mỗi người một IP để không vướng giới hạn theo IP
  users.push({ ip });
  const g = await call('/v1/auth/guest', { method: 'POST', headers: { 'x-forwarded-for': ip } }, false);
  users[n].headers = { authorization: `Bearer ${g.accessToken}`, 'content-type': 'application/json', 'x-forwarded-for': ip };
}

const rows = [];
for (const n of levels) {
  while (users.length < n) await Promise.all(Array.from({ length: Math.min(20, n - users.length) }, addUser));
  samples = [];
  errors = {};
  const until = Date.now() + seconds * 1000;
  await Promise.all(
    users.slice(0, n).map(async (u) => {
      await sleep(Math.random() * pace);
      while (Date.now() < until) {
        const start = Date.now();
        const at = new Date().toISOString();
        const events = [
          { clientEventId: randomUUID(), at, type: 'xp.add', source: 'review', amount: 1, day: at.slice(0, 10) },
          { clientEventId: randomUUID(), at, type: 'attempt.add', attempt: { skill: 'sentence', correct: true, score: 90, at } }
        ];
        await call('/v1/sync', { method: 'POST', headers: u.headers, body: JSON.stringify({ events }) });
        await call('/v1/preferences', { headers: u.headers });
        await sleep(Math.max(0, pace - (Date.now() - start)));
      }
    })
  );
  samples.sort((a, b) => a - b);
  rows.push({ 'người cùng lúc': n, 'yêu cầu/giây': +(samples.length / seconds).toFixed(1), 'p50 ms': pct(samples, 0.5), 'p95 ms': pct(samples, 0.95), 'p99 ms': pct(samples, 0.99), lỗi: JSON.stringify(errors), 'RAM MB': await rss() });
  console.table([rows.at(-1)]);
}
console.table(rows);
gw.kill('SIGTERM');
await new Promise((r) => gw.on('exit', r));
process.exit(0);
