/** Run from apps/host-shell against its real Vite production build. */
import assert from 'node:assert/strict';
import { chromium, devices, expect } from '@playwright/test';
import { preview } from 'vite';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approved, chapter, gatewayPort, webPort, withCandidate } from '../../../tools/intro-qa/rehearse.mjs';

const out = await mkdtemp(join(tmpdir(), 'cutit-intro-screens-'));
const base = 'http://localhost:' + webPort;
const gateway = 'http://localhost:' + gatewayPort;
const pairs = [['ă','â'], ['e','ê'], ['i','y'], ['ô','ơ'], ['u','ư']];
console.log('Screens:',out);
async function run(browser, name, device, offline, mistake, exam=false) {
  if (exam) name += '-exam';
  const played = new Set();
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
    if (/^https?:/.test(r.url()) && ![base,gateway].includes(new URL(r.url()).origin)) unexpected.push(new URL(r.url()).origin);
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
    played.add(text);
  }
  async function choose(answer,expected,chosen=answer) {
    const group=page.getByRole('group',{name:'Lựa chọn'});
    await expect(group).toBeVisible();
    const buttons=group.getByRole('button');
    if (expected) {
      await expect(buttons).toHaveCount(expected.length);
      for (const label of expected) await expect(group.getByRole('button',{name:label,exact:true})).toBeVisible();
    } else {
      await expect(buttons).toHaveCount(4);
      const labels = await buttons.evaluateAll(bs => bs.map(b => b.lastChild.textContent.trim()));
      assert.equal(new Set(labels).size, 4);
      if (answer==='i' || answer==='y') assert(!labels.includes(answer==='i'?'y':'i'));
      if (chosen === null) chosen = labels.find(l => l !== answer);
    }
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
    await next('Bỏ qua').click();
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
    const stops = await path.locator('a[href^="/bai-hoc/u0al"]').evaluateAll(links=>links.map(a=>a.getAttribute('href')));
    assert.deepEqual([...new Set(stops)], Array.from({length:chapter?6:1}, (_,i)=>'/bai-hoc/u0al'+(i+1)));
    assert.equal(await page.evaluate(()=>localStorage.getItem('becutit.draftDialogues')),null);
    await screen('path');
    if(name==='pixel-online') {
      const chapterMenu=page.locator('.ct-all').first();
      if (await chapterMenu.isVisible()) await chapterMenu.screenshot({path:join(out,'after-menu.png')});
    }
    const testOut = path.locator('a[href="/kiem-tra/u0a"]');
    await expect(testOut).toHaveCount(chapter ? 1 : 0);
    await expect(path.locator('a[href="/kiem-tra/u1"]')).toHaveCount(1);
    if (exam) await testOut.click();
    else await page.getByRole('link',{name:/Bắt đầu bài đầu tiên|Học tiếp/}).click();
    const entry = () => exam ? next('Bắt đầu kiểm tra') : heading('a');
    await expect(entry()).toBeVisible();
    const resources = [...Object.values(approved.audio).map(h=>'audio/'+h+'.wav'), ...Object.values(approved.images).map(h=>'media/'+h+'.webp')];
    const localReady = () => page.evaluate(async ({files,gateway})=>Promise.all(files.map(async f=>{
      const hit=await caches.match(gateway+'/'+f);
      if(!hit) return null;
      const sum=await crypto.subtle.digest('SHA-256',await hit.arrayBuffer());
      return Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('');
    })),{files:resources,gateway});
    const digests=[...Object.values(approved.audio),...Object.values(approved.images)];
    await expect.poll(localReady,{timeout:15000}).toEqual(digests);
    await expect.poll(()=>page.evaluate(async()=>(await navigator.serviceWorker.getRegistration())?.active?.state),{timeout:20000}).toBe('activated');
    if(offline) {
      await ctx.setOffline(true);
      assert.equal(await page.evaluate(()=>navigator.onLine),false);
      console.log('offline state', await page.evaluate(async()=>({control:!!navigator.serviceWorker.controller, state:(await navigator.serviceWorker.ready).active.state, cached:!!(await caches.match('/index.html',{ignoreSearch:true}))})));
      if (name.startsWith('pixel-offline')) {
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
      await expect(entry()).toBeVisible();
    }
    if (exam) {
      // Use a fresh learner: once all lessons are completed, the path hides test-out.
      await next('Bắt đầu kiểm tra').click();
      const prompts = ['ă','â','ê','y','ơ','ư','cá','bò'];
      for (const fail of (mistake ? [true,false] : [false])) {
        for (const [i, answer] of prompts.entries()) {
          const picture = answer==='cá' || answer==='bò';
          const id = answer==='cá' ? 'm2' : 'm1';
          await expect(heading(picture ? 'Hình này là gì?' : 'Nghe và chọn')).toBeVisible();
          if (picture) await checkImage(page.locator('img.teach-pic'),approved.images[id]);
          await heard(answer, picture ? 'Nghe thay cho tranh' : 'Nghe');
          await choose(answer, answer==='bò' ? ['bò','ò','bo'] : undefined, fail && i < 2 ? null : answer);
        }
        if (fail) {
          await expect(page.getByText(/75%/)).toBeVisible();
          await next('Thử lại').click();
        }
      }
      await expect(page.getByText(/Đạt 100%/)).toBeVisible();
      assert.equal(played.size, prompts.length);
      await screen('result');
      assert.deepEqual(errors, []);
      assert.deepEqual(unexpected, []);
      console.log(name, 'PASS', JSON.stringify({offline, testOut:8, scores:mistake?[75,100]:[100]}));
      return;
    }
    for (const [vowel,word,alt,id,letters,syllables] of [
      ['a','cá','Con cá','m2',['a','o','ă'],['cá','bò','ò','bo']],
      ['o','bò','Con bò','m1',['o','a','b'],['bò','ò','bo']]
    ]) {
      await expect(heading(vowel)).toBeVisible();
      await heard(vowel);
      await next('Tiếp tục').click();
      await expect(heading('Nghe và chọn')).toBeVisible();
      await heard(vowel);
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
    assert.deepEqual([...played], ['a','cá','o','bò']);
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
    if (chapter) {
      for (const [i,pair] of pairs.entries()) {
        const url='/bai-hoc/u0al'+(i+2);
        const stop=path.locator('a[aria-current="step"]');
        await expect(stop).toHaveAttribute('href',url);
        await stop.click();
        for (const vowel of pair) {
          await expect(heading(vowel)).toBeVisible();
          await heard(vowel);
          await next('Tiếp tục').click();
          await expect(heading('Nghe và chọn')).toBeVisible();
          await heard(vowel);
          await choose(vowel);
        }
        await expect(page.getByRole('heading',{name:/^Xong bài/})).toBeVisible();
        await page.getByRole('link',{name:'Về lộ trình'}).click();
        await expect(path.locator('a[href="'+url+'"][data-state="done"]')).toBeVisible();
      }
      await page.reload({waitUntil:'domcontentloaded'});
      await expect(path.locator('a[href^="/bai-hoc/u0al"][data-state="done"]')).toHaveCount(6);
      await expect(path.locator('a[href="/kiem-tra/u0a"]')).toHaveCount(0);
      await screen('completed-chapter');
    } else if(name==='pixel-offline') {
      await page.goto(base+'/kiem-tra/u0a',{waitUntil:'domcontentloaded'});
      await expect(page.getByRole('alert').filter({hasText:'Không tìm thấy bài học này.'})).toBeVisible();
      await expect(next('Bắt đầu kiểm tra')).toHaveCount(0);
      await screen('blocked-empty-test');
      await page.getByRole('link',{name:'Về lộ trình'}).click();
      await expect(done).toBeVisible();
      await page.goto(base+'/bai-hoc/u0al2',{waitUntil:'domcontentloaded'});
      await expect(page.getByRole('alert').filter({hasText:'Không tìm thấy bài học này.'})).toBeVisible();
    }
    assert.deepEqual([...played].sort(),Object.keys(approved.audio).sort());
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log(name,'PASS', JSON.stringify({offline,mistake,audio:played.size,images:2,reload:true,mic:'skipped'}));
  } catch(e) {
    const body = await page.locator('body').innerText().catch(()=>'');
    console.error(name, page.url(), body.slice(0,700), JSON.stringify({errors,unexpected}));
    await screen('failure').catch(()=>{});
    throw e;
  } finally { await ctx.close(); }
}
await withCandidate(async()=>{
  const server = await preview({preview:{host:'localhost',port:webPort,strictPort:true,open:false}});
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
    for (const profile of selected) {
      await run(browser, ...profile);
      if (chapter) await run(browser, ...profile, true);
    }
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.httpServer.close(resolve));
  }
});
