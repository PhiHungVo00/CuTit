import { execSync } from 'node:child_process'; import fs from 'node:fs';
const ADB = process.env.LOCALAPPDATA + '/Android/Sdk/platform-tools/adb.exe'; const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const list = await (await fetch('http://127.0.0.1:9333/json')).json();
const ws = new WebSocket(list.find((p) => p.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const ev = (expr) => new Promise((r) => { const i = ++id; pend.set(i, (d) => r(d.result?.result?.value)); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => fs.writeFileSync(`${out}/${n}.png`, execSync(`"${ADB}" exec-out screencap -p`, { maxBuffer: 50e6 }));
const go = async (r) => { await ev(`history.pushState({}, '', '${r}'); dispatchEvent(new PopStateEvent('popstate')); 1`); await sleep(2500); };
const txt = () => ev(`document.body.innerText`);
// 1) "1 days"
for (const r of ['/', '/ho-so', '/tien-do']) { await go(r); const t = await txt(); console.log(r, '"1 days" còn?', /\b1 days\b/.test(t), '| "1 day" có?', /\b1 day\b/.test(t)); shot('ngay' + r.replace(/\//g, '_')); }
// 2) Record
await go('/phat-am');
shot('record-truoc-cuon');
const m = `(() => { const btn=[...document.querySelectorAll('button')].find(b=>/^(Record|Ghi âm)/i.test(b.innerText.trim())); if(!btn) return JSON.stringify({err:'không thấy nút Record'}); btn.scrollIntoView({block:'end'}); let sc=btn.parentElement; while(sc && !(sc.scrollHeight>sc.clientHeight+2 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc=sc.parentElement; if(sc) sc.scrollTop=sc.scrollHeight; const tb=document.querySelector('.tabs-host .rail, .tabbar, .rail'); const b=btn.getBoundingClientRect(), t=tb?tb.getBoundingClientRect():null; return JSON.stringify({btnTop:b.top,btnBottom:b.bottom,tabTop:t&&t.top,gap:t&&(t.top-b.bottom),scroller:sc&&sc.className||sc&&sc.tagName,h:innerHeight}); })()`;
await sleep(300); console.log('record', await ev(m)); await sleep(600); console.log('record sau cuộn', await ev(m)); shot('record-sau-cuon');
ws.close();
