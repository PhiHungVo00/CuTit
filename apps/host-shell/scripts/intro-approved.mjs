/** Run from apps/host-shell against its real Vite production build. */
import assert from 'node:assert/strict';
import { chromium, devices, expect } from '@playwright/test';
import { preview } from 'vite';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withCandidate } from '../../../tools/intro-qa/rehearse.mjs';
import approved from '../../../tools/intro-qa/approved.json' with {type:'json'};

const out = await mkdtemp(join(tmpdir(), 'cutit-intro-screens-'));
const base = 'http://localhost:43872';
console.log('Screens:',out);
async function run(browser, name, device, offline, mistake) {
  const ctx = await browser.newContext({...device,locale:'vi-VN', reducedMotion:'reduce'});
  let page = await ctx.newPage();
  const errors = [];
  const next = label => page.getByRole('button',{name:label,exact:true});
  const heading = name => page.getByRole('heading',{name,exact:true});
  const screen = step => page.screenshot({path: join(out,name + '-' + step + '.png')});
  page.setDefaultTimeout(13000);
  page.on('pageerror',e=>errors.push(e.message));
  const unexpected = [];
  ctx.on('request',r=>{
    if (/^https?:/.test(r.url()) && ![base,'http://localhost:43871'].includes(new URL(r.url()).origin)) unexpected.push(new URL(r.url()).origin);
  });
  await ctx.addInitScript(() => {
    window.completedClips = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function() {
      const url=this.currentSrc || this.src;
      if (this instanceof HTMLAudioElement && (/^blob:/.test(url) || /\/audio\/[a-f0-9]{64}\.wav/.test(url))) {
        const hash = fetch(url).then(r=>r.arrayBuffer()).then(b=>crypto.subtle.digest('SHA-256',b))
          .then(buf=>Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('')).catch(()=>null);
        this.addEventListener('ended',async()=>window.completedClips.push(await hash),{once:true});
      }
      return play.call(this);
    };
  });
  async function heard(text,label='Nghe') {
    const before = await page.evaluate(()=>window.completedClips.length);
    await next(label).click();
    await page.waitForFunction(([n,hash])=>window.completedClips.slice(n).includes(hash),[before,approved.audio[text]]);
  }
  async function choose(answer,expected,chosen=answer) {
    const group=page.getByRole('group',{name:'Lựa chọn'});
    await expect(group).toBeVisible();
    const buttons=group.getByRole('button');
    await expect(buttons).toHaveCount(expected.length);
    for(const label of expected) await expect(group.getByRole('button',{name:label,exact:true})).toBeVisible();
    await group.getByRole('button',{name:chosen,exact:true}).click();
    await expect(group.getByRole('button',{name:answer,exact:true})).toHaveAttribute('data-result','right');
    if (chosen!==answer) await expect(group.getByRole('button',{name:chosen,exact:true})).toHaveAttribute('data-result','wrong');
    await next('Tiếp →').click();
  }
  async function checkImage(img,expected) {
    await expect(img).toBeVisible();
    await expect.poll(async()=>img.evaluate(async el=>{
      await el.decode();
      const bytes=await (await fetch(el.currentSrc)).arrayBuffer();
      const buf=await crypto.subtle.digest('SHA-256',bytes);
      return [el.naturalWidth,el.naturalHeight,Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('')];
    })).toEqual([512,512,expected]);
  }
  try {
    await page.goto(base);
    await next('Học thử, chưa cần tài khoản').click();
    await expect(heading('Chào bạn!')).toBeVisible();
    await expect.poll(()=>page.evaluate(async()=>!!(await caches.match('https://content.becutit.invalid/manifest.json'))),{timeout:10000}).toBe(true);
    await page.locator('a[href="/bat-dau"]').first().click();
    for(const option of ['Du lịch Việt Nam','English','Miền Nam']) {
      await page.getByText(option,{exact:true}).click();
      await next('Tiếp →').click();
    }
    await next('Đúng, tôi mới bắt đầu').click();
    await expect(heading('Lộ trình A1')).toBeVisible();
    let path = page.getByRole('region',{name:'Lộ trình A1'});
    await expect(path.locator('a[href="/bai-hoc/u0al1"][aria-current]')).toHaveAttribute('aria-current','step');
    assert.deepEqual([...new Set(await path.locator('a[href^="/bai-hoc/u0al"]').evaluateAll(links=>links.map(a=>a.getAttribute('href'))))], ['/bai-hoc/u0al1']);
    assert.equal(await page.evaluate(()=>localStorage.getItem('becutit.draftDialogues')),null);
    await screen('path');
    if(name==='pixel-online') {
      const chapter=page.locator('.ct-all').first();
      await chapter.screenshot({path:join(out,'after-menu.png')});
    }
    const testOut = path.locator('a[href="/kiem-tra/u0a"]');
    await expect(testOut).toHaveCount(0);
    await expect(path.locator('a[href="/kiem-tra/u1"]')).toHaveCount(1);
    await page.getByRole('link',{name:/Bắt đầu bài đầu tiên|Học tiếp/}).click();
    await expect(heading('a')).toBeVisible();
    const resources = [...Object.values(approved.audio).map(h=>'audio/'+h+'.wav'), ...Object.values(approved.images).map(h=>'media/'+h+'.webp')];
    const localReady = () => page.evaluate(async files=>Promise.all(files.map(async f=>{
      const hit=await caches.match('http://localhost:43871/'+f);
      if(!hit) return null;
      const sum=await crypto.subtle.digest('SHA-256',await hit.arrayBuffer());
      return Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('');
    })),resources);
    const digests=[...Object.values(approved.audio),...Object.values(approved.images)];
    await expect.poll(localReady,{timeout:15000}).toEqual(digests);
    await expect.poll(()=>page.evaluate(async()=>(await navigator.serviceWorker.getRegistration())?.active?.state),{timeout:20000}).toBe('activated');
    if(offline) {
      await ctx.setOffline(true);
      assert.equal(await page.evaluate(()=>navigator.onLine),false);
      console.log('offline state', await page.evaluate(async()=>({control:!!navigator.serviceWorker.controller, state:(await navigator.serviceWorker.ready).active.state, cached:!!(await caches.match('/index.html',{ignoreSearch:true}))})));
      if (name==='pixel-offline') {
        const url=page.url(), previous=page;
        page=await ctx.newPage();
        page.on('pageerror',e=>errors.push(e.message));
        page.setDefaultTimeout(13000);
        await previous.close();
        await page.goto(url,{waitUntil:'domcontentloaded'});
      } else {
        await page.reload({waitUntil:'domcontentloaded'});
      }
      await expect.poll(localReady).toEqual(digests);
      assert.equal(await page.evaluate(()=>navigator.onLine),false);
      await expect(heading('a')).toBeVisible();
    }
    for (const [vowel,word,alt,id,letters,syllables] of [
      ['a','cá','Con cá','m2',['a','o','ă'],['cá','bò','ò','bo']],
      ['o','bò','Con bò','m1',['o','a','b'],['bò','ò','bo']]
    ]) {
      await expect(heading(vowel)).toBeVisible();
      await heard(vowel);
      await next('Tiếp tục').click();
      await expect(heading('Nghe và chọn')).toBeVisible();
      await choose(vowel,letters,mistake&&vowel==='a'?'o':vowel);
      await checkImage(page.getByRole('img',{name:alt,exact:true}),approved.images[id]);
      await heard(word);
      await screen(id+'-teach');
      await next('Tiếp tục').click();
      await expect(heading('Hình này là gì?')).toBeVisible();
      await checkImage(page.locator('img.teach-pic'),approved.images[id]);
      await expect(page.locator('img.teach-pic')).toHaveAttribute('alt','');
      await screen(id+'-pick');
      await heard(word,'Nghe thay cho tranh');
      await expect(heading('Hình này là gì?')).toBeVisible();
      await expect(page.getByRole('button',{name:/Không nghe được lúc này/})).toHaveCount(0);
      await expect(page.locator('img.teach-pic')).toBeVisible();
      await choose(word,syllables);
      await page.getByRole('button',{name:/Không nói được lúc này/}).click();
    }
    if(mistake) await choose('a',['a','o','ă']);
    await expect(page.getByRole('heading',{name:/^Xong bài/})).toBeVisible();
    const played=await page.evaluate(()=>window.completedClips);
    for(const h of Object.values(approved.audio)) assert(played.includes(h));
    await screen('result');
    await page.getByRole('link',{name:'Về lộ trình'}).click();
    path=page.getByRole('region',{name:'Lộ trình A1'});
    const done=page.getByRole('link',{name:/a và o.*Đã xong/});
    await expect(done).toBeVisible();
    await page.reload({waitUntil:'domcontentloaded'});
    await expect(done).toBeVisible();
    await expect(path.locator('a[aria-current="step"]')).not.toHaveAttribute('href','/bai-hoc/u0al1');
    assert.equal(await page.evaluate(()=>localStorage.getItem('becutit.draftDialogues')),null);
    await screen('progress');
    if(name==='pixel-offline') {
      await page.goto(base+'/kiem-tra/u0a',{waitUntil:'domcontentloaded'});
      await expect(page.getByRole('alert').filter({hasText:'Không tìm thấy bài học này.'})).toBeVisible();
      await expect(next('Bắt đầu kiểm tra')).toHaveCount(0);
      await screen('blocked-empty-test');
      await page.getByRole('link',{name:'Về lộ trình'}).click();
      await expect(done).toBeVisible();
      await page.goto(base+'/bai-hoc/u0al2',{waitUntil:'domcontentloaded'});
      await expect(page.getByRole('alert').filter({hasText:'Không tìm thấy bài học này.'})).toBeVisible();
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log(name,'PASS', JSON.stringify({offline,mistake,audio:4,images:2,reload:true,mic:'skipped'}));
  } catch(e) {
    console.error(name,page.url(),await page.locator('body').innerText().then(t=>t.slice(0,700)),JSON.stringify({errors,unexpected}));
    await screen('failure');
    throw e;
  } finally { await ctx.close(); }
}
await withCandidate(async()=>{
  const server = await preview({preview:{host:'localhost',port:43872,strictPort:true,open:false}});
  let browser;
  try {
    const executablePath = process.env.QA_CHROMIUM_PATH;
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : { channel: 'chrome' }),
      headless: true,
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', '--disable-dev-shm-usage', '--disable-gpu']
    });
    const mobile=devices['Pixel 7'];
    const profiles = [
      ['pixel-online',mobile,false,false],
      ['pixel-offline',mobile,true,true],
      ['small-offline',{...mobile,viewport:{width:320,height:640},deviceScaleFactor:2},true,false],
      ['desktop-online',{viewport:{width:1366,height:850}},false,true],
    ];
    const selected = profiles.filter(([name])=>!process.env.QA_ONLY || name===process.env.QA_ONLY);
    assert(selected.length > 0, 'Unrecognized QA_ONLY profile');
    for (const profile of selected) await run(browser, ...profile);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.httpServer.close(resolve));
  }
});
