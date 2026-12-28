/**
 * Dựng sẵn âm thanh khóa học theo miền (D9). Chạy:
 *   pnpm --filter @vietlearning/gateway tts:prebuild -- [--pack u1|all] [--dialect south|all] [--max-tries 4] [--limit N]
 *   pnpm --filter @vietlearning/gateway tts:prebuild -- --approve --pack u1 --dialect central [--reject "câu 1" --reject "câu 2"]
 *
 * --provider local (mặc định): máy chủ `tools/tts-local` (VieNeu-TTS + faster-whisper chạy trên máy, miễn phí) ở TTS_BASE_URL.
 * --provider gemini: Gemini TTS + Gemini STT (cần khóa Gemini trong cấu hình môi trường; gói miễn phí chỉ 10 lần/ngày).
 * --stt2 gemini [--stt2-delay-ms 4000]: dùng Gemini nghe lại câu/vế bị Whisper loại, với giọng VieNeu local.
 *
 * Mọi miền: kiểm nguyên văn, dấu thanh, từ địa phương và tên riêng. Tùy chọn `--human-review` đưa tệp
 * vào trạng thái “chờ nghe” ở `review/index.html`; người nghe duyệt rồi chạy `--approve`.
 * `--candidates N`: giữ tối đa 3 ứng viên điểm cao nhất cho câu bị loại (sinh tới N ứng viên, tối đa `--max-tries` lượt)
 *   và xuất trang nghe chọn `review/chon.html`; áp dụng lựa chọn bằng `--pick-file <tệp.json>`.
 *   Chỉ ứng viên v2 có khóa riêng gói và băm WAV được chọn; v1 giữ nguyên để phục hồi riêng.
 * `--skip-stt-single`: từ đơn tin giọng mẫu, không gọi STT (chỉ kiểm WAV không rỗng/không im lặng); câu nhiều tiếng vẫn kiểm STT.
 * Chạy lại nhiều lần an toàn: bỏ qua tệp đạt/chờ nghe, chỉ kiểm lại tệp chưa kiểm.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getCourse, speakableTexts, type Dialect } from '@vietlearning/content';
import { loadConfig } from '../src/config.js';
import { GeminiProvider } from '../src/providers/llm.js';
import { OpenAiCompatSttProvider, createSttProvider, type SttProvider } from '../src/providers/stt.js';
import { createTtsProvider } from '../src/providers/tts.js';
import { FileAudioStore } from '../src/services/tts/audioStore.js';
import {
  applyCandidatePicks,
  approveReviewed,
  isPackCandidate,
  prebuildAudioKey,
  runPrebuild,
  selectPrebuildPacks,
  type StateEntry,
} from '../src/services/tts/prebuild.js';
import { configureSecondListener } from './tts-stt2.js';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const args = (name: string) => process.argv.flatMap((a, i) => (a === `--${name}` && process.argv[i + 1] ? [process.argv[i + 1]] : []));
const flag = (name: string) => process.argv.includes(`--${name}`);

const DIALECTS: Dialect[] = ['north', 'central', 'south'];
const ALL_PACKS = [...getCourse().units.map((u) => u.id), 'tones', 'chung'];
const packArg = arg('pack', 'all')!;
const dialectArg = arg('dialect', 'all')!;
const packs = selectPrebuildPacks(packArg, ALL_PACKS);
const dialects = dialectArg === 'all' ? DIALECTS : [dialectArg as Dialect];
if (!dialects.every((d) => DIALECTS.includes(d))) throw new Error('--dialect phải là north | central | south | all');
const limit = arg('limit') ? Number(arg('limit')) : undefined;
const maxTries = Number(arg('max-tries', '4'));
const candidates = Number(arg('candidates', '0'));
if (!Number.isInteger(candidates) || candidates < 0) throw new Error('--candidates phải là số nguyên không âm');
const provider = arg('provider', 'local');

const config = loadConfig({ ...process.env, TTS_PROVIDER: provider === 'gemini' ? 'gemini' : 'openai-compatible' });
if (flag('stt2') && provider !== 'local') throw new Error('--stt2 gemini cần --provider local');
const stt2 = configureSecondListener(config, flag('stt2') ? arg('stt2') ?? '' : undefined, flag('stt2-delay-ms') ? arg('stt2-delay-ms') ?? '' : undefined);
const store = new FileAudioStore(config.TTS_AUDIO_DIR);
const tts = createTtsProvider(config);

const reviewKeys = (pack: string, dialect: Dialect) =>
  new Set(speakableTexts(pack, dialect).map((text) => prebuildAudioKey(text, dialect, tts!)));

if (flag('approve')) {
  if (!tts) throw new Error('Thiếu cấu hình TTS để xác định tệp cần duyệt');
  // --reject-file: JSON {"u1-central": ["câu sai", ...]} copy từ trang nghe duyệt; hoặc --reject "câu" (lặp lại được)
  const rf = arg('reject-file');
  const fromFile: Record<string, string[]> = rf ? JSON.parse(await readFile(rf, 'utf8')) : {};
  for (const pack of packs)
    for (const d of dialects) {
      const rejects = [...args('reject'), ...(fromFile[`${pack}-${d}`] ?? [])];
      const r = await approveReviewed(store, pack, d, rejects, reviewKeys(pack, d));
      console.log(`Duyệt ${pack}-${d}: đạt ${r.approved}, loại ${r.rejected} (chạy lại không có --approve để ghi manifest / tạo lại câu bị loại)`);
    }
  process.exit(0);
}

if (flag('pick-file')) {
  if (!tts) throw new Error('Thiếu cấu hình TTS để xác định khóa câu');
  const pf = arg('pick-file');
  if (!pf) throw new Error('Thiếu đường dẫn tệp sau --pick-file');
  const parsed = JSON.parse(await readFile(pf, 'utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('--pick-file phải chứa JSON dạng { "<gói>-<miền>": { "<câu>": "<khóa>" | null } }');
  }
  const fromFile = parsed as Record<string, unknown>;
  const matched = new Set<string>();
  const passedBy: Record<string, number> = {};
  let hasErrors = false;
  for (const pack of packs) {
    for (const d of dialects) {
      const id = `${pack}-${d}`;
      if (!(id in fromFile)) continue;
      matched.add(id);
      const rawPicks = fromFile[id];
      if (!rawPicks || typeof rawPicks !== 'object' || Array.isArray(rawPicks)) {
        console.error(`Mục "${id}" trong --pick-file phải là đối tượng { "<câu>": "<khóa>" | null }`);
        hasErrors = true;
        continue;
      }
      const r = await applyCandidatePicks({
        store,
        pack,
        dialect: d,
        texts: speakableTexts(pack, d),
        tts,
        picks: rawPicks as Record<string, string | null>,
      });
      for (const [method, count] of Object.entries(r.passedBy)) {
        passedBy[method] = (passedBy[method] ?? 0) + count;
      }
      console.log(`Chọn ứng viên ${id}: nhận ${r.picked}, giữ bị loại ${r.keptRejected}, bỏ qua ${r.skipped}`);
      for (const err of r.errors) {
        console.error(`  LỖI: ${err}`);
        hasErrors = true;
      }
    }
  }
  if (packArg === 'all' && dialectArg === 'all') {
    for (const id of Object.keys(fromFile)) {
      if (!matched.has(id)) {
        console.error(`  CẢNH BÁO: không nhận ra gói/miền "${id}" trong tệp chọn`);
        hasErrors = true;
      }
    }
  }
  console.log('\nSố câu đạt theo cách kiểm trong các gói đã xử lý');
  for (const [method, count] of Object.entries(passedBy)) console.log(`  ${method} · ${count}`);
  process.exit(hasErrors ? 1 : 0);
}

let stt: SttProvider | null;
if (provider === 'gemini') {
  // Kiểm lại chạy ngoài luồng người dùng: cho STT 30 giây (LLM_TIMEOUT_MS ≤ 9 s là giới hạn cho request của app)
  stt = config.GEMINI_API_KEY ? createSttProvider(new GeminiProvider(config.GEMINI_API_KEY, config.GEMINI_MODEL, 30_000)) : null;
} else {
  // Máy chạy local chậm khi bận: cho phép nới thời gian chờ STT (mặc định 120 s)
  stt = new OpenAiCompatSttProvider(config.TTS_BASE_URL, undefined, Number(process.env.TTS_STT_TIMEOUT_MS) || undefined);
  try {
    await fetch(config.TTS_BASE_URL.replace(/\/v1\/?$/, '') + '/health', { signal: AbortSignal.timeout(3000) });
  } catch {
    console.error(`Không gọi được máy chủ local ở ${config.TTS_BASE_URL}. Chạy trước: %USERPROFILE%/.becutit/tts/Scripts/python.exe -X utf8 tools/tts-local/server.py`);
    process.exit(2);
  }
}
if (!tts || !stt) {
  console.error('Thiếu cấu hình TTS/STT (provider gemini cần GEMINI_API_KEY trong cấu hình môi trường).');
  process.exit(2);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const DIALECT_VI: Record<Dialect, string> = { north: 'Bắc', central: 'Trung', south: 'Nam' };

/**
 * MỘT trang nghe duyệt cho mọi tệp “chờ nghe” của mọi gói × miền (mở thẳng từ đĩa; âm thanh ở thư mục cha).
 * Người nghe đánh dấu câu đọc sai => trang hiện JSON để dán vào `review/rejects.json`, rồi chạy `--approve`.
 */
async function writeReviewPage(): Promise<{ file: string; count: number }> {
  const rows: { id: string; key: string; s: StateEntry }[] = [];
  for (const d of DIALECTS)
    for (const pack of ALL_PACKS) {
      const state = (await store.readJson<Record<string, StateEntry>>(`state/${pack}-${d}.json`)) ?? {};
      // Chỉ hiện câu còn trong khóa học và có khóa của cách tổng hợp hiện tại.
      const current = reviewKeys(pack, d);
      for (const [key, s] of Object.entries(state)) if (s.status === 'review' && current.has(key)) rows.push({ id: `${pack}-${d}`, key, s });
    }
  const groups = [...new Set(rows.map((r) => r.id))];
  const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nghe duyệt âm thanh</title>
<style>body{font:16px system-ui;margin:16px;max-width:820px}h2{margin-top:28px}li{margin:6px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
li.on{background:#fff3c4}b{min-width:150px}small{color:#666}label{cursor:pointer}textarea{width:100%;height:140px}
.bar{position:sticky;top:0;background:#fff;padding:8px 0;border-bottom:1px solid #ddd}</style>
<h1>Nghe duyệt âm thanh dựng sẵn (${rows.length} tệp)</h1>
<p>Bấm ▶ để nghe từng câu, hoặc “Phát lần lượt” để nghe hết một nhóm. Câu nào <b>đọc sai chữ hoặc sai thanh</b> thì tích “sai”.
Xong thì copy khung JSON cuối trang gửi lại. Câu không tích = đạt. Dòng “STT” chỉ để tham khảo, Whisper hay nghe sai từ đơn.</p>
<div class="bar"><button id="stop">⏹ Dừng</button> <span id="now"></span></div>
${groups
  .map((g) => {
    const [pack, d] = [g.slice(0, g.lastIndexOf('-')), g.slice(g.lastIndexOf('-') + 1) as Dialect];
    const items = rows.filter((r) => r.id === g);
    return `<h2>${esc(pack)} · miền ${DIALECT_VI[d]} · giọng ${esc(tts!.voiceFor?.(d) ?? '')} (${items.length}) <button data-play="${g}">▶ Phát lần lượt</button></h2><ol>${items
      .map(
        (r) =>
          `<li data-g="${g}"><audio controls preload="none" src="../${r.key}.wav"></audio><b>${esc(r.s.text)}</b><label><input type="checkbox" data-g="${g}" data-t="${esc(r.s.text)}"> sai</label><small>STT: ${esc(r.s.heard ?? '—')}</small></li>`
      )
      .join('')}</ol>`;
  })
  .join('\n')}
<h2>Kết quả gửi lại</h2><textarea id="out" readonly>{}</textarea>
<script>
const out=document.getElementById('out');
function update(){const o={};document.querySelectorAll('input[type=checkbox]:checked').forEach(c=>{(o[c.dataset.g]??=[]).push(c.dataset.t)});out.value=JSON.stringify(o,null,1);}
document.addEventListener('change',update);
let stop=false;
document.getElementById('stop').onclick=()=>{stop=true;document.querySelectorAll('audio').forEach(a=>a.pause())};
document.querySelectorAll('[data-play]').forEach(b=>b.onclick=async()=>{stop=false;
 for(const li of document.querySelectorAll('li[data-g="'+b.dataset.play+'"]')){if(stop)break;
  li.classList.add('on');li.scrollIntoView({block:'center'});document.getElementById('now').textContent=li.querySelector('b').textContent;
  const a=li.querySelector('audio');a.currentTime=0;await a.play().catch(()=>{});
  await new Promise(r=>{a.onended=r;a.onpause=r});await new Promise(r=>setTimeout(r,700));li.classList.remove('on');}});
</script></html>`;
  const dir = join(store.dir, 'review');
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'index.html');
  await writeFile(file, html, 'utf8');
  return { file, count: rows.length };
}

/**
 * Trang nghe chọn ứng viên cho câu bị loại (tĩnh, mở trực tiếp bằng file://, không cần máy chủ).
 * Chủ dự án nghe tối đa 3 ứng viên, chọn bản đúng hoặc “Không bản nào đúng”, rồi tải tệp JSON dùng cho `--pick-file`.
 */
async function writeCandidatePickPage(): Promise<{ file: string; count: number }> {
  const rows: { id: string; pack: string; dialect: Dialect; s: StateEntry }[] = [];
  for (const d of DIALECTS)
    for (const pack of ALL_PACKS) {
      const state = (await store.readJson<Record<string, StateEntry>>(`state/${pack}-${d}.json`)) ?? {};
      const current = reviewKeys(pack, d);
      for (const [key, s] of Object.entries(state)) {
        const candidates = s.candidates?.filter((c) => isPackCandidate(pack, s.text, d, tts!, c));
        if (s.status === 'rejected' && current.has(key) && candidates?.length) {
          rows.push({ id: `${pack}-${d}`, pack, dialect: d, s: { ...s, candidates } });
        }
      }
    }
  const cards = rows
    .map((r, rowIdx) => {
      const radioName = `pick-${rowIdx}`;
      const cands = r.s.candidates!.slice(0, 3);
      const options = cands
        .map((c, idx) => {
          const pct = Math.round(c.score * 100);
          return `<label class="opt">
  <div class="opt-head"><input type="radio" name="${radioName}" value="${esc(c.key)}" data-g="${esc(r.id)}" data-t="${esc(r.s.text)}"> <b>Bản ${idx + 1}</b> <span class="score">${pct}% khớp</span></div>
  <audio controls preload="none" src="../${esc(c.key)}.wav"></audio>
  <div class="stt"><span><b>Whisper:</b> ${esc(c.heard || '—')}</span><span><b>Gemini:</b> ${esc(c.heard2 ?? '—')}</span></div>
</label>`;
        })
        .join('\n');
      return `<section class="card">
  <div class="card-head"><div class="text">${esc(r.s.text)}</div><span class="meta">${esc(r.pack)} · miền ${DIALECT_VI[r.dialect]}</span></div>
  ${options}
  <label class="opt none"><div class="opt-head"><input type="radio" name="${radioName}" value="" data-g="${esc(r.id)}" data-t="${esc(r.s.text)}" checked> <span>Không bản nào đúng (giữ bị loại)</span></div></label>
</section>`;
    })
    .join('\n');
  const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nghe chọn ứng viên âm thanh</title>
<style>
*{box-sizing:border-box}
body{font:16px/1.45 system-ui,-apple-system,sans-serif;margin:0;background:#f6f7f9;color:#1c2128}
.wrap{max-width:760px;margin:0 auto;padding:16px 14px 48px}
h1{font-size:22px;margin:0 0 8px}
p.lead{margin:0 0 14px;color:#57606a;font-size:14px}
.bar{position:sticky;top:0;z-index:10;background:#ffffff;border-bottom:1px solid #d0d7de;padding:10px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.bar span{font-size:14px;color:#57606a}
button#dl{background:#0969da;color:#fff;border:0;border-radius:8px;padding:10px 16px;font:600 15px system-ui;cursor:pointer;min-height:44px}
button#dl:active{background:#0757b5}
.card{background:#fff;border:1px solid #d0d7de;border-radius:12px;padding:14px;margin:14px 0}
.card-head{display:flex;justify-content:space-between;gap:8px;align-items:baseline;flex-wrap:wrap;margin-bottom:10px}
.text{font-size:18px;font-weight:700}
.meta{font-size:13px;color:#57606a;background:#eef1f4;padding:2px 8px;border-radius:999px}
label.opt{display:block;border:1px solid #d0d7de;border-radius:10px;padding:10px 12px;margin:8px 0;cursor:pointer;background:#fff;min-height:44px}
label.opt.sel{border-color:#0969da;background:#eef5ff}
label.opt.none.sel{border-color:#8c959f;background:#f3f4f6}
.opt-head{display:flex;align-items:center;gap:8px;min-height:24px}
.opt-head input{width:20px;height:20px;margin:0;flex-shrink:0}
.score{font-size:13px;color:#0969da;margin-left:auto}
audio{width:100%;height:40px;margin-top:8px;display:block}
.stt{margin-top:6px;font-size:13px;color:#57606a;display:flex;flex-direction:column;gap:2px;word-break:break-word}
textarea{width:100%;height:150px;font:13px/1.4 ui-monospace,monospace;border:1px solid #d0d7de;border-radius:8px;padding:10px;background:#fff;color:#1c2128}
.empty{background:#fff;border:1px dashed #d0d7de;border-radius:12px;padding:20px;text-align:center;color:#57606a}
</style>
<div class="bar"><span id="stat">Đang tải…</span><button type="button" id="dl"${rows.length ? '' : ' disabled'}>Tải tệp chọn</button></div>
<div class="wrap">
<h1>Nghe chọn ứng viên âm thanh (${rows.length} câu)</h1>
<p class="lead">Nghe tối đa 3 bản cho mỗi câu bị loại. Chọn một bản đọc đúng chữ và đúng thanh, hoặc chọn “Không bản nào đúng”. Xong bấm <b>Tải tệp chọn</b> để xuất tệp JSON rồi chạy với cờ <code>--pick-file</code>.</p>
${cards || '<div class="empty">Không có câu bị loại nào có ứng viên để nghe chọn.</div>'}
<h2 style="font-size:16px;margin:24px 0 8px">Nội dung JSON (dự phòng sao chép)</h2>
<textarea id="out" readonly>{}</textarea>
</div>
<script>
const total=${rows.length};
const out=document.getElementById('out');
const stat=document.getElementById('stat');
function build(){
  const o=Object.create(null);
  document.querySelectorAll('input[type=radio]:checked').forEach(r=>{
    const g=r.dataset.g,t=r.dataset.t;
    if(!o[g])o[g]=Object.create(null);
    o[g][t]=r.value||null;
  });
  return o;
}
function refresh(){
  let picked=0;
  document.querySelectorAll('label.opt').forEach(l=>{
    const r=l.querySelector('input[type=radio]');
    l.classList.toggle('sel',r.checked);
    if(r.checked&&r.value)picked++;
  });
  stat.textContent='Đã chọn '+picked+'/'+total+' câu (giữ bị loại: '+(total-picked)+')';
  out.value=JSON.stringify(build(),null,1);
}
document.addEventListener('change',refresh);
document.addEventListener('play',e=>{
  if(e.target.tagName!=='AUDIO')return;
  document.querySelectorAll('audio').forEach(a=>{if(a!==e.target)a.pause();});
},true);
document.getElementById('dl').onclick=()=>{
  const json=JSON.stringify(build(),null,1);
  const blob=new Blob([json],{type:'application/json;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download='chon-ung-vien.json';
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
refresh();
</script></html>`;
  const dir = join(store.dir, 'review');
  await mkdir(dir, { recursive: true });
  const file = join(dir, 'chon.html');
  await writeFile(file, html, 'utf8');
  return { file, count: rows.length };
}

let stopped = false;
const passedBy: Record<string, number> = {};
for (const pack of packs) {
  for (const dialect of dialects) {
    const texts = speakableTexts(pack, dialect);
    if (!texts.length) {
      console.error(`Gói "${pack}" không có văn bản nào.`);
      continue;
    }
    // mặc định duyệt tự động (quyết định 19/11); --human-review để bắt người nghe duyệt (cũ: miền Trung)
    const humanReview = flag('human-review');
    console.log(`\n== ${pack} · ${dialect} · ${texts.length} văn bản · TTS ${tts.model}/${tts.voiceFor?.(dialect) ?? tts.voice} · STT ${stt.name}${humanReview ? ' · chờ người nghe duyệt' : ''}`);
    const r = await runPrebuild({ pack, dialect, texts, tts, stt, stt2, store, maxTries, candidates, limit, humanReview, skipSingleWordStt: flag('skip-stt-single'), log: (l) => console.log('  ' + l) });
    for (const [method, count] of Object.entries(r.passedBy)) {
      passedBy[method] = (passedBy[method] ?? 0) + count;
    }
    console.log(
      `Kết quả ${pack}-${dialect}: đạt ${r.ok}/${r.total} · chờ nghe ${r.review} · loại ${r.rejected} · chưa kiểm ${r.unverified} · chưa tạo ${r.missing}` +
        ` · lần này tổng hợp ${r.synthesized}, kiểm ${r.verified}` +
        (r.stoppedBy ? ` · dừng vì ${r.stoppedBy}` : '')
    );
    for (const x of r.rejectedList) console.log(`  LOẠI “${x.text}” — nghe ra “${x.heard}”`);
    if (r.stoppedBy && r.stoppedBy !== 'limit') {
      stopped = true;
      break;
    }
  }
  if (stopped) break;
}
console.log('\nSố câu đạt theo cách kiểm trong các gói đã xử lý');
for (const [method, count] of Object.entries(passedBy)) console.log(`  ${method} · ${count}`);
const review = await writeReviewPage();
const pick = await writeCandidatePickPage();
console.log(`\nChờ người nghe: ${review.count} tệp — trang nghe duyệt: ${review.file}`);
console.log(`Nghe chọn ứng viên: ${pick.count} câu — trang nghe chọn: ${pick.file}`);
console.log(`Thư mục âm thanh: ${config.TTS_AUDIO_DIR} (gitignored — chưa commit, chờ quyết định lưu trữ GĐ5)`);
