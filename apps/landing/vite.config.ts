import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { readApkRelease, readRnApkPair } from './src/apk';
import { PAGE_BY_FILE, renderBody, renderHead, type RenderContext } from './src/render';

const root = __dirname;

/**
 * Biến build:
 *  - LANDING_APP_ORIGIN : gốc của app (mặc định http://localhost:3000 khi dev), vd https://app.<tên>.id.vn
 *  - LANDING_SITE_ORIGIN: gốc của trang giới thiệu, dùng cho canonical/hreflang/Open Graph/sitemap (mặc định rỗng => đường dẫn tương đối, không sinh sitemap)
 *  - LANDING_APK_FILE   : đường dẫn apk-release.json (mặc định apps/landing/apk-release.json)
 */
const appOrigin = (process.env.LANDING_APP_ORIGIN || 'http://localhost:3000').replace(/\/$/, '');
const siteOrigin = (process.env.LANDING_SITE_ORIGIN || '').replace(/\/$/, '');
const apkFile = process.env.LANDING_APK_FILE || resolve(root, 'apk-release.json');
const rnMode = process.env.LANDING_RN_MODE === '1';
const legacyFile = process.env.LANDING_LEGACY_APK_FILE;
if (rnMode !== Boolean(legacyFile) || (rnMode && !process.env.LANDING_APK_FILE)) throw new Error('[landing] Cần đủ hai receipt và bật rõ chế độ RN.');

/** Vite chép các tệp public/audio vào dist; không thay tệp thiếu bằng âm thanh im lặng. */
function requireAudio() {
  for (const name of ['ba-mien-bac', 'ba-mien-trung', 'ba-mien-nam', 'sang-lang']) {
    for (const ext of ['ogg', 'mp3']) {
      const file = `public/audio/${name}.${ext}`;
      if (!existsSync(resolve(root, file))) throw new Error(`[landing] Thiếu ${file}`);
    }
  }
}

function landingPages(): Plugin {
  const ctx = (): RenderContext => ({ appOrigin, siteOrigin, ...(rnMode ? readRnApkPair(apkFile, legacyFile!) : { apk: readApkRelease(apkFile) }) });
  let cached: RenderContext | null = null;
  return {
    name: 'landing-pages',
    buildStart() {
      requireAudio();
      cached = ctx();
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        const info = PAGE_BY_FILE[path.split('?')[0]];
        if (!info) return html;
        const c = cached ?? ctx();
        return html
          .replace('<!--@head-->', renderHead(info.page, info.lang, c))
          .replace('<!--@body-->', renderBody(info.page, info.lang, c));
      }
    }
  };
}

function fontPreload(): Plugin {
  return {
    name: 'landing-font-preload',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const names = Object.keys(ctx.bundle ?? {}).filter((k) => /(be-vietnam-pro|baloo-2)-(latin|vietnamese)-800-normal.*\.woff2$/.test(k));
        return names.map((n) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: `/${n}` },
          injectTo: 'head' as const
        }));
      }
    }
  };
}

/** /tai-apk và /en/tai-apk (không có dấu / cuối) mở tai-apk/index.html, như Cloudflare Pages; mặc định Vite preview rơi về index.html trang chủ */
function dirUrls(): Plugin {
  type Mw = (req: { url?: string }, res: unknown, next: () => void) => void;
  const make = (dirOf: () => string): Mw => (req, _res, next) => {
    const path = (req.url ?? '').split('?')[0];
    if (path && !path.endsWith('/') && !/\.[a-z0-9]+$/i.test(path) && existsSync(resolve(dirOf(), '.' + path, 'index.html'))) req.url = path + '/';
    next();
  };
  let outDir = resolve(root, 'dist');
  return {
    name: 'landing-dir-urls',
    configResolved(c) {
      outDir = resolve(root, c.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(make(() => root));
    },
    configurePreviewServer(server) {
      server.middlewares.use(make(() => outDir));
    }
  };
}

function sitemap(): Plugin {
  return {
    name: 'landing-sitemap',
    generateBundle() {
      if (siteOrigin) {
        const urls = ['/', '/en/', '/tai-apk', '/en/tai-apk'].map((p) => `  <url><loc>${siteOrigin}${p}</loc></url>`).join('\n');
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n` });
      }
    }
  };
}

export default defineConfig({
  root,
  base: '/',
  plugins: [landingPages(), fontPreload(), sitemap(), dirUrls()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        home: resolve(root, 'index.html'),
        homeEn: resolve(root, 'en/index.html'),
        apk: resolve(root, 'tai-apk/index.html'),
        apkEn: resolve(root, 'en/tai-apk/index.html')
      }
    }
  },
  preview: { host: 'localhost' }
});
