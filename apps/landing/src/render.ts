/**
 * Dựng HTML các trang lúc build (Node, không vào gói trình duyệt): chèn chữ từ messages.ts vào khung trang.
 * Không có style nội tuyến và không có script nội tuyến (CSP của _headers cấm cả hai).
 */
import { formatMb, NATIVE_PREVIEW_URL, type ApkRelease } from './apk';
import { SCENES, SPRITE } from './canh';
import { messages, type Lang } from './messages';

export type PageId = 'home' | 'apk';
export type RenderContext = { appOrigin: string; apk: ApkRelease | null; legacyApk?: ApkRelease; siteOrigin: string };

/** Đường dẫn từng trang theo ngôn ngữ (đúng với 4 tệp HTML đầu vào) */
export const PATHS: Record<PageId, Record<Lang, string>> = {
  home: { vi: '/', en: '/en/' },
  apk: { vi: '/tai-apk', en: '/en/tai-apk' }
};

/** Ánh xạ đường dẫn tệp HTML của Vite => trang + ngôn ngữ */
export const PAGE_BY_FILE: Record<string, { page: PageId; lang: Lang }> = {
  '/index.html': { page: 'home', lang: 'vi' },
  '/en/index.html': { page: 'home', lang: 'en' },
  '/tai-apk/index.html': { page: 'apk', lang: 'vi' },
  '/en/tai-apk/index.html': { page: 'apk', lang: 'en' }
};

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function appLink(ctx: RenderContext, lang: Lang, path: string): string {
  const url = new URL(ctx.appOrigin);
  url.pathname = url.pathname.replace(/\/$/, '') + path;
  url.searchParams.set('lang', lang);
  return esc(url.href);
}

const REGIONS = ['bac', 'trung', 'nam'] as const;
const ACTORS = ['cu-tit-lang', 'cu-tit-cho', 'cu-tit-ben'] as const;

function header(lang: Lang, page: PageId, ctx: RenderContext): string {
  const m = messages[lang];
  const other: Lang = lang === 'vi' ? 'en' : 'vi';
  const sw = (l: Lang, label: string) =>
    `<a class="lang__opt" data-lang-switch="${l}" href="${PATHS[page][l]}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${label}</a>`;
  void other;
  return `<a class="skip" href="#main">${esc(m.nav.skip)}</a>
<header class="top"><div class="wrap top__in">
  <a class="brand" href="${PATHS.home[lang]}" aria-label="${esc(m.nav.home)}"><img src="/icon-192.png" width="36" height="36" alt=""><span class="brand__name">${esc(m.brand)}</span></a>
  <div class="top__right">
    <nav class="lang" aria-label="${esc(m.nav.langLabel)}">${sw('vi', 'VI')}<span aria-hidden="true">|</span>${sw('en', 'EN')}</nav>
    <a class="pill" data-nav="login" href="${appLink(ctx, lang, '/ho-so')}">${esc(m.nav.login)}</a>
  </div>
</div></header>`;
}

function footer(lang: Lang, ctx: RenderContext): string {
  const m = messages[lang];
  return `<footer class="foot"><div class="wrap foot__in">
  <a href="${appLink(ctx, lang, '/quyen-rieng-tu')}">${esc(m.footer.privacy)}</a>
  <a href="${appLink(ctx, lang, '/xoa-tai-khoan')}">${esc(m.footer.deleteAccount)}</a>
  <a href="${PATHS.apk[lang]}">${esc(m.footer.apkGuide)}</a>
  <a href="${appLink(ctx, lang, '/gop-y')}">${esc(m.footer.feedback)}</a>
  <span>&copy; ${new Date().getFullYear()} ${esc(m.footer.copy)}</span>
</div></footer>`;
}

// Không phụ thuộc vào việc phông hệ thống có ký tự mũi tên hay không.
const outboundArrow = '<svg class="outbound-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 13 13 3M4 3h9v9"/></svg>';

/** Chân và đầu trang của trang chủ theo bản thiết kế (nền sáng, Baloo 2). Hai nút chính vẫn là "web" và "APK". */
function homeNav(lang: Lang, ctx: RenderContext): string {
  const m = messages[lang];
  const sw = (l: Lang, label: string) =>
    `<a class="lang__opt" data-lang-switch="${l}" href="${PATHS.home[l]}" hreflang="${l}" lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${label}</a>`;
  return `<header class="landing-nav">
  <a class="brand" href="${PATHS.home[lang]}" aria-label="${esc(m.nav.home)}"><span class="emblem"><img src="/icon-192.png" width="38" height="38" alt=""></span>${esc(m.brand)}</a>
  <div class="landing-nav__right">
    <nav class="lang" aria-label="${esc(m.nav.langLabel)}">${sw('vi', 'VI')}<span aria-hidden="true">|</span>${sw('en', 'EN')}</nav>
    <a class="quiet" data-nav="login" href="${appLink(ctx, lang, '/ho-so')}">${esc(m.nav.login)} ${outboundArrow}</a>
  </div>
</header>`;
}

function homeFooter(lang: Lang, ctx: RenderContext): string {
  const m = messages[lang];
  return `<footer>
  <b>${esc(m.brand)}</b>
  <nav class="foot-links">
    <a href="${appLink(ctx, lang, '/quyen-rieng-tu')}">${esc(m.footer.privacy)}</a>
    <a href="${appLink(ctx, lang, '/xoa-tai-khoan')}">${esc(m.footer.deleteAccount)}</a>
    <a href="${PATHS.apk[lang]}">${esc(m.footer.apkGuide)}</a>
    <a href="${appLink(ctx, lang, '/gop-y')}">${esc(m.footer.feedback)}</a>
  </nav>
  <span>&copy; ${new Date().getFullYear()} ${esc(m.footer.copy)}</span>
</footer>`;
}

function home(lang: Lang, ctx: RenderContext): string {
  const m = messages[lang];
  const apk = ctx.apk
    ? `<a class="text-btn" data-cta="apk" href="${PATHS.apk[lang]}">${esc(ctx.legacyApk ? m.cta.apk : m.cta.apkPwa)} ${outboundArrow}</a>`
    : `<button class="text-btn" type="button" data-cta="apk" aria-disabled="true">${esc(m.cta.apkSoon)}</button>`;
  // Sau khi bản chính đã là React Native (có legacyApk) thì không còn bản thử để phân biệt.
  // Khối riêng dưới phần đầu trang: đặt cạnh hai nút chính sẽ đẩy Cu Tít khỏi màn 320px.
  const native = ctx.legacyApk ? '' : `<section class="landing-block" aria-label="${esc(m.cta.apkNative)}"><p><a class="text-btn" data-cta="apk-native" href="${NATIVE_PREVIEW_URL}">${esc(m.cta.apkNative)} ${outboundArrow}</a></p><p class="hero-footnote">${esc(m.cta.apkKinds)}</p></section>`;
  const worlds = SCENES.map((svg, i) => `<div class="mini-world" data-world="${i}" data-active="${i === 0}" aria-hidden="true">${svg}</div>`).join('');
  const actors = ACTORS.map(
    (f, i) => `<img class="scene-cutit" src="/img/${f}.webp" width="320" height="320" alt=""${i === 0 ? ' fetchpriority="high"' : ' hidden loading="lazy"'} decoding="async">`
  ).join('');
  const controls = m.scenes.items
    .map((it, i) => `<button type="button" data-scene-select="${i}" data-name="${esc(it.name)}" data-phrase="${esc(it.phrase)}" aria-pressed="${i === 0}"><span>0${i + 1}</span> ${esc(it.name)}</button>`)
    .join('\n');
  const icons = ['<svg viewBox="0 0 100 82" aria-hidden="true"><use href="#card-book-prop"></use></svg>', '<svg viewBox="-4 -4 32 32" aria-hidden="true"><use href="#chat"></use></svg>', '<svg viewBox="-4 -4 32 32" aria-hidden="true"><use href="#stamp"></use></svg>'];
  const steps = m.how.steps
    .map((st, i) => `<li class="shot"><figure aria-hidden="true">${icons[i]}<b>0${i + 1}</b></figure><h3>${esc(st.title)}</h3><p>${esc(st.body)}</p></li>`)
    .join('\n');
  const play = REGIONS.map(
    (r) => `<button class="play" type="button" data-play="${r}" data-region="${esc(m.ba[r])}" aria-pressed="false" data-error="${esc(m.ba.error)}"><span class="play__icon" aria-hidden="true"></span>${esc(m.ba[r])}</button>`
  ).join('\n');
  const faq = m.faq.items.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('\n');
  const first = m.scenes.items[0]!;
  return `<a class="skip" href="#main">${esc(m.nav.skip)}</a>
${SPRITE}
<div class="stage">
<div class="suggest" data-suggest-en hidden><span>${esc(messages.en.suggest.text)}</span> <a href="${PATHS.home.en}" hreflang="en" lang="en">${esc(messages.en.suggest.link)}</a>
  <button class="suggest__close" type="button" data-suggest-close aria-label="${esc(messages.en.suggest.close)}">×</button></div>
<div id="landing" class="landing" aria-labelledby="landing-heading">
${homeNav(lang, ctx)}
<main id="main">
<div class="landing-hero">
<div class="landing-copy"><p class="eyebrow hero-kicker"><span aria-hidden="true">✦</span> ${esc(m.hero.eyebrow)}</p>
<h1 id="landing-heading">${esc(m.hero.title)} <br><em>${esc(m.hero.titleEm)}</em></h1>
<p>${esc(m.hero.sub)}</p>
<div class="hero-actions"><a class="cta" data-cta="web" href="${appLink(ctx, lang, '/')}">${esc(m.cta.web)} <span aria-hidden="true">→</span></a>${apk}</div>
<p class="hero-footnote">${esc(m.hero.note)}</p>
<button class="text-btn music" type="button" data-music aria-pressed="false" data-on-label="${esc(m.hero.musicOn)}" data-off-label="${esc(m.hero.music)}" data-error="${esc(m.ba.error)}">${esc(m.hero.music)}</button>
</div>
<div class="expedition">
<figure class="fieldbook" aria-label="${esc(m.scenes.figure)}" data-scenic="0">
<div class="scene-window">
${worlds}<span class="scene-wipe" aria-hidden="true"></span><span class="scene-index" aria-hidden="true" data-scene-index>01 / 03</span>
<div class="actor-rail" aria-hidden="true">${actors}</div>
<span class="scene-twinkle" aria-hidden="true">✦</span>
</div>
<figcaption aria-live="polite" data-scene-label><span><b>${esc(first.name)}</b><small>${esc(first.phrase)}</small></span></figcaption>
<span class="hero-postmark" aria-hidden="true"><svg><use href="#stamp"></use></svg></span>
</figure>
<div class="expedition-controls" role="group" aria-label="${esc(m.scenes.label)}" hidden data-scene-controls>
${controls}
</div></div></div>
${native}
<section class="howto" aria-labelledby="how-title">
<header class="shot"><p class="eyebrow">${esc(m.how.eyebrow)}</p><h2 id="how-title">${esc(m.how.title)}</h2></header>
<ol class="how-steps">
${steps}
</ol></section>
<section class="landing-block faq ba shot" aria-labelledby="ba-title">
  <div><h2 id="ba-title">${esc(m.ba.title)}</h2></div>
  <div>
    <p class="ba__q" lang="vi">“${esc(m.ba.sentence)}”</p>
    <div class="ba__play" role="group" aria-label="${esc(m.ba.hint)}">${play}</div>
    <p class="ba__status" role="status" data-play-status data-loading="${esc(m.ba.loading)}" data-playing="${esc(m.ba.playing)}"></p>
    <p class="ba__xh">${esc(m.ba.honorific)} <span lang="vi">${esc(m.ba.toGrandpa)}</span> · <span lang="vi">${esc(m.ba.toSister)}</span> · <span lang="vi">${esc(m.ba.toYounger)}</span></p>
  </div>
</section>
<section class="landing-block faq shot" aria-labelledby="faq-title"><div><p class="eyebrow">${esc(m.faq.eyebrow)}</p><h2 id="faq-title">${esc(m.faq.heading)}</h2></div><div>
${faq}
</div></section>
</main>
${homeFooter(lang, ctx)}
</div>
</div>`;
}

function apkPage(lang: Lang, ctx: RenderContext): string {
  const m = messages[lang].apk;
  const a = ctx.apk;
  const legacy = ctx.legacyApk;
  const fallback = legacy ? `<h2>${esc(m.legacyTitle)}</h2>
    <p>${esc(m.legacyNote)}</p>
    <dl class="facts">
      <div><dt>${esc(m.version)}</dt><dd>${esc(legacy.version)}</dd></div>
      <div><dt>${esc(m.size)}</dt><dd>${esc(formatMb(legacy.bytes))}</dd></div>
      <div><dt>${esc(m.sha)}</dt><dd class="sha"><code>${esc(legacy.sha256)}</code></dd></div>
    </dl>
    <p><a class="text-btn" data-apk="legacy-download" href="${esc(legacy.url)}" download>${esc(m.legacyDownload)}</a></p>` : '';
  const web = `<a class="btn btn--main" data-cta="web" href="${appLink(ctx, lang, '/')}">${esc(m.openWeb)}</a>`;
  const steps = `<ol class="steps">${m.steps.map((s) => `<li>${esc(s)}</li>`).join('\n')}</ol>`;
  // Khi chưa có tệp, kể cả Android cũng cần đường học ngay. Không đợi JS đoán thiết bị.
  const content = a
    ? `<p>${esc(legacy ? m.rnIntro : m.intro)}</p>
    <div class="apk__not-android" data-apk="not-android" hidden><p>${esc(m.notAndroid)}</p>${web}</div>
    <dl class="facts">
      <div><dt>${esc(m.version)}</dt><dd>${esc(a.version)}</dd></div>
      <div><dt>${esc(m.size)}</dt><dd>${esc(formatMb(a.bytes))}</dd></div>
      <div><dt>${esc(m.minAndroid)}</dt><dd>${esc(a.minAndroid)}+</dd></div>
      <div><dt>${esc(m.sha)}</dt><dd class="sha"><code>${esc(a.sha256)}</code></dd></div>
    </dl>
    <p><a class="btn btn--main" data-apk="download" href="${esc(a.url)}" download>${esc(legacy ? m.rnDownload : messages[lang].cta.apkPwa)}</a></p>${legacy ? '' : `\n    <p>${esc(messages[lang].cta.apkKinds)}</p>\n    <p><a class="text-btn" data-apk="native-preview" href="${NATIVE_PREVIEW_URL}">${esc(messages[lang].cta.apkNative)}</a></p>`}${fallback ? "\n    "+fallback : ""}
    <h2>${esc(m.stepsTitle)}</h2>
    ${steps}`
    : `<div class="apk__web">
      <button class="apk__status" type="button" data-apk="download" aria-disabled="true" disabled>APK · ${esc(m.soon)}</button>
      <p>${esc(m.soonNote)}</p>
      ${web}
      <img src="/img/cutit-chao.webp" width="144" height="144" alt="">
    </div>
    <details><summary>${esc(messages[lang].footer.apkGuide)}</summary>${steps}</details>`;
  return `${header(lang, 'apk', ctx)}
<main id="main" class="wrap section apk">
  <h1>${esc(m.title)}</h1>
  ${content}
  <a class="apk__back" href="${PATHS.home[lang]}">${esc(m.back)}</a>
</main>
${footer(lang, ctx)}`;
}

export function renderBody(page: PageId, lang: Lang, ctx: RenderContext): string {
  return page === 'home' ? home(lang, ctx) : apkPage(lang, ctx);
}

/** Thẻ <head>: tiêu đề, mô tả, hreflang, Open Graph, Twitter card, biểu tượng */
export function renderHead(page: PageId, lang: Lang, ctx: RenderContext): string {
  const m = messages[lang];
  const title = page === 'home' ? m.meta.title : m.meta.apkTitle;
  const desc = page === 'home' ? m.meta.description : m.meta.apkDescription;
  const abs = (p: string) => `${ctx.siteOrigin}${p}`;
  const self = abs(PATHS[page][lang]);
  const og = abs('/og.png');
  // Chưa đặt LANDING_SITE_ORIGIN: bỏ canonical/hreflang/og:url (cần địa chỉ tuyệt đối; Vite cũng không cho link tương đối trỏ thư mục)
  const hasSite = ctx.siteOrigin !== '';
  const siteTags = hasSite
    ? [
        `<link rel="canonical" href="${self}">`,
        `<link rel="alternate" hreflang="vi" href="${abs(PATHS[page].vi)}">`,
        `<link rel="alternate" hreflang="en" href="${abs(PATHS[page].en)}">`,
        `<link rel="alternate" hreflang="x-default" href="${abs(PATHS[page].vi)}">`,
      ]
    : [];
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    ...siteTags,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(m.brand)}">`,
    `<meta property="og:locale" content="${lang === 'vi' ? 'vi_VN' : 'en_US'}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${self}">`,
    `<meta property="og:image" content="${og}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(m.meta.ogAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    `<meta name="twitter:image" content="${og}">`,
    `<link rel="icon" type="image/png" href="/icon-192.png">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`,
    `<meta name="theme-color" content="#faf9f5">`
  ].join('\n');
}
