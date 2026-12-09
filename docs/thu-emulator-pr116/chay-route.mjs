// Đi qua mọi route của app trên emulator qua Chrome DevTools, chụp ảnh + ghi lỗi. Dùng: node chay-route.mjs <outDir> [tên-lọc]
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const ADB = process.env.LOCALAPPDATA + '/Android/Sdk/platform-tools/adb.exe';
const out = process.argv[2]; const only = process.argv[3];
fs.mkdirSync(out + '/anh', { recursive: true });
const ROUTES = ['/', '/bat-dau', '/xung-ho', '/van-hoa', '/hoi-thoai', '/nhap-vai', '/phat-am', '/phuong-ngu', '/luyen-tap', '/ghep-cau', '/camera', '/ho-so', '/bai-hoc/u1l1', '/kiem-tra/u1', '/goi-thoai', '/on-tap', '/luyen-tap-chung', '/tien-do', '/ban-be', '/tin-nhan', '/tin-nhan/moi', '/ban-be/tim', '/moi', '/goi/demo', '/dang-nhap', '/gop-y', '/gop-y/cua-toi', '/cai-dat', '/cai-dat/tai-khoan', '/quyen-rieng-tu', '/xoa-tai-khoan', '/phong-thanh'];
const list = await (await fetch('http://127.0.0.1:9333/json')).json();
const ws = new WebSocket(list.find((p) => p.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); let events = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method) events.push(d); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Runtime.enable'); await send('Log.enable');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = [];
const PKG = 'vn.edu.uit.becutit';
// PRE: JS chạy một lần trước khi đi route (vd đổi giao diện tối / tiếng Việt qua localStorage), rồi nạp lại app
if (process.env.PRE) { await ev(process.env.PRE); await send('Page.reload'); await sleep(4000); }
for (const r of ROUTES) {
  if (only && !r.includes(only)) continue;
  const slug = r === '/' ? 'home' : r.slice(1).replace(/\//g, '_');
  try { execSync(`"${ADB}" logcat -c`); } catch {}
  events = [];
  try { execSync(`"${ADB}" shell dumpsys gfxinfo ${PKG} reset`); } catch {}
  const t0 = Date.now();
  await ev(`history.pushState({}, '', ${JSON.stringify(r)}); dispatchEvent(new PopStateEvent('popstate')); 1`);
  await sleep(2500);
  const info = await ev(`(() => { const de = document.documentElement; return JSON.stringify({ path: location.pathname, overflowX: de.scrollWidth - de.clientWidth, vw: innerWidth, len: document.body.innerText.length, text: document.body.innerText.slice(0, 160).replace(/\s+/g, ' '), h1: (document.querySelector('h1,h2')||{}).innerText||'', wide: [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > innerWidth + 2 && getComputedStyle(e).position !== 'fixed').length }); })()`);
  let jank = null; try { const g = execSync(`"${ADB}" shell dumpsys gfxinfo ${PKG}`).toString(); const tot = +(g.match(/Total frames rendered: (\d+)/) || [])[1]; const jk = +(g.match(/Janky frames: (\d+)/) || [])[1]; const p90 = (g.match(/90th percentile: (\d+)ms/) || [])[1]; jank = { frames: tot, janky: jk, p90ms: +p90 }; } catch {}
  const png = execSync(`"${ADB}" exec-out screencap -p`, { maxBuffer: 50e6 });
  fs.writeFileSync(`${out}/anh/${slug}.png`, png);
  let log = ''; try { log = execSync(`"${ADB}" logcat -d -v brief *:W`, { maxBuffer: 50e6 }).toString(); } catch {}
  const logLines = log.split('\n').filter((l) => /FATAL|AndroidRuntime|ANR|chromium|Console|vn\.edu\.uit|becutit/i.test(l)).slice(0, 15);
  fs.writeFileSync(`${out}/logcat-${slug}.txt`, logLines.join('\n'));
  const errs = events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && ['error', 'warning'].includes(e.params.entry.level))).map((e) => e.method === 'Runtime.exceptionThrown' ? 'EXC ' + (e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text).slice(0, 200) : e.params.entry.level + ' ' + e.params.entry.text.slice(0, 200) + ' ' + (e.params.entry.url||''));
  const row = { route: r, jank, ...JSON.parse(info || '{}'), errs, fatal: logLines.some((l) => /FATAL|ANR in/.test(l)) };
  report.push(row); console.log(r, '→', row.path, 'ovf', row.overflowX, 'wide', row.wide, 'len', row.len, errs.length ? 'ERR ' + errs.length : '', row.fatal ? 'FATAL' : '', jank ? `frames ${jank.frames} janky ${jank.janky} p90 ${jank.p90ms}ms` : '', '|', row.h1 || row.text.slice(0, 50));
}
fs.writeFileSync(`${out}/ket-qua-route.json`, JSON.stringify(report, null, 1));
ws.close();
