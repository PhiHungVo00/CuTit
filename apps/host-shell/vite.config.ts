import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';
import { cspFor, inlineScriptHashes, readCsp, withCsp } from './scripts/csp.mjs';
import { readAppVersion } from './scripts/version.mjs';

// Số phiên bản (nguồn duy nhất: package.json) đưa vào bundle; build = x·1 000 000 + y·1 000 + z.
const appVersion = readAppVersion();

// react-router 7 chỉ xuất bản development qua `exports`; trỏ thẳng vào bản production (nhỏ hơn ~0,6 kB gzip)
const requireFromRouterDom = createRequire(createRequire(import.meta.url).resolve('react-router-dom/package.json'));
const routerProd = join(dirname(requireFromRouterDom.resolve('react-router/package.json')), 'dist/production');

/**
 * Preload 4 file font (latin/vietnamese × 400/800) ngay trong HTML. Font khai báo font-display: optional
 * (styles/fonts.css); không preload thì trình duyệt chỉ phát hiện font SAU khi React vẽ chữ => luôn lỡ
 * khung ~100 ms và web không bao giờ hiện Be Vietnam Pro (đo bằng CSS.getPlatformFontsForNode).
 */
function preloadInitialAssets(): Plugin {
  return {
    name: 'becutit-preload-initial-assets',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {});
        const fonts = files.filter((f) => /(be-vietnam-pro-(latin|vietnamese)-(400|800)|baloo-2-(latin|vietnamese)-800)-normal-[\w-]+\.woff2$/.test(f));
        const tags = fonts.map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: '' }, injectTo: 'head' as const }));
        const firstChapterCast = files.find((f) => /^assets\/ba-nam-[\w-]+\.webp$/.test(f));
        if (!firstChapterCast) return tags;

        // Mở thẳng trang Học lần đầu: bắt đầu tải Bà Năm trước chunk lộ trình.
        return [{
          tag: 'script',
          injectTo: 'head',
          children: `if (location.pathname === '/') {
  try {
    if (!localStorage.getItem('becutit.learner') && !localStorage.getItem('becutit.progress')) {
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.setAttribute('fetchpriority', 'high');
      link.href = ${JSON.stringify(`/${firstChapterCast}`)};
      document.head.append(link);
    }
  } catch {}
}`
        }, ...tags];
      }
    }
  };
}

/**
 * CSP của bản web: tính từ index.html ĐÃ build (mã băm script nội tuyến) và gốc Gateway, ghi vào dist/_headers.
 * `vite preview` đọc lại đúng tệp đó, nên E2E chạy dưới cùng CSP với bản thật trên Cloudflare Pages.
 */
function webCsp(): Plugin {
  let outDir = '';
  let gateway = '';
  let sentryDsn: string | undefined;
  return {
    name: 'becutit-web-csp',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
      const env = loadEnv(config.mode, config.root, 'VITE_');
      gateway = new URL(env.VITE_GATEWAY_URL ?? 'http://localhost:4000').origin; // cùng mặc định với src/main.tsx
      sentryDsn = env.VITE_SENTRY_DSN;
    },
    writeBundle() {
      const file = join(outDir, '_headers');
      const html = readFileSync(join(outDir, 'index.html'), 'utf8');
      writeFileSync(file, withCsp(readFileSync(file, 'utf8'), cspFor({ gateway, hashes: inlineScriptHashes(html), sentryDsn })));
    },
    configurePreviewServer(server) {
      const csp = readCsp(readFileSync(join(outDir, '_headers'), 'utf8'));
      if (!csp) throw new Error('dist/_headers chưa có CSP: hãy build lại');
      server.middlewares.use((_req, res, next) => {
        res.setHeader('Content-Security-Policy', csp);
        next();
      });
    }
  };
}

/**
 * Host Shell ghép các remote MFE lúc build (không dùng Module Federation runtime).
 * - Mỗi màn hình là một chunk lazy riêng (xem src/routes.tsx).
 * - React chỉ có một bản (dedupe) và nằm trong chunk vendor cache lâu dài.
 * - PWA: precache toàn bộ shell + chunk màn hình để chạy offline và cài lên màn hình chính.
 */
export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion.version),
    'import.meta.env.VITE_APP_BUILD': JSON.stringify(String(appVersion.build))
  },
  plugins: [
    react(),
    tailwindcss(),
    preloadInitialAssets(),
    webCsp(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt', // SW mới đợi người dùng đồng ý (dự án 8, spec 5.6); nhắc ở src/update/web.ts
      injectRegister: false, // đăng ký lười từ src/update/web.ts sau khi trang đã hiển thị
      // Lưu sẵn hai âm báo đáp án để mở lại bài ngoại tuyến (OGG + MP3 dự phòng, ~9 kB).
      includeAssets: ['icons/apple-touch-icon.png', 'audio/sfx/{dung,sai}.{ogg,mp3}'],
      manifest: {
        name: 'Học Tiếng Việt Cùng Bé Cu Tít',
        short_name: 'Bé Cu Tít',
        description: 'Học tiếng Việt: xưng hô, phát âm 6 thanh, hội thoại cùng Bé Cu Tít',
        lang: 'vi',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#FBF3E4',
        theme_color: '#6FA544',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webp}'],
        // globIgnores ghi đè mặc định nên phải giữ '**/node_modules/**/*'.
        // Gọi trực tiếp cần mạng. Chỉ tải mã của chế độ thử khi người học chọn gọi.
        globIgnores: ['google-callback.*', '**/LiveCall-*.js', '**/liveSession-*.js', '**/node_modules/**/*']
      }
    })
  ],
  // Worker phân tích thanh điệu (mfe-speech-lab) dùng ES module import
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['zod'] },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: [
      { find: /^zod$/, replacement: fileURLToPath(new URL('../../packages/contracts/zod-browser.mjs', import.meta.url)) },
      { find: /^react-router$/, replacement: join(routerProd, 'index.mjs') },
      { find: /^react-router\/dom$/, replacement: join(routerProd, 'dom-export.mjs') }
    ]
  },
  // Vite 6 đổi mặc định JSON lớn thành JSON.parse("…"), làm gói dữ liệu khóa A1 phình quá ngân sách; giữ kiểu của Vite 5
  json: { stringify: false },
  build: {
    target: 'es2020',
    // SOURCEMAP=1: dựng thêm bản đồ mã để dịch stack trên Sentry (docs/van-hanh/THEO-DOI-LOI-HAN-MUC.md). Bản phát hành không kèm.
    sourcemap: process.env.SOURCEMAP === '1' ? 'hidden' : false,
    // Nhánh thử này chỉ tải sau thao tác. Giữ CSS, để import tĩnh lấy JS theo nhu cầu;
    // không lặp toàn bộ bảng nạp lại khung ứng dụng ngay trong chunk của màn cha.
    modulePreload: {
      resolveDependencies(filename, deps, { hostType, hostId }) {
        if (hostType !== 'js') return deps;
        // react-*.js đã được index.html nạp trước cùng gói đầu: không kê lại trong bảng nạp (tốn byte gói đầu).
        deps = deps.filter(p => !p.startsWith('assets/react-'));
        // Các trang văn bản mở theo yêu cầu; import tĩnh của màn tự tải kho chữ và phần đọc bản phát hành.
        if (/^assets\/(PagesRoute|PrivacyRoute|LearnerGuideRoute|HelpRoute)-/.test(filename)) {
          return deps.filter(p => p === filename || p.endsWith('.css'));
        }
        // Bài tình huống chỉ mở từ LessonRoute, nơi đã tải sẵn các chunk dùng chung: chỉ tải trước phần còn thiếu.
        if (filename.startsWith('assets/LessonDialogue-')) return deps.filter(p => p === filename || /^assets\/CuTit-/.test(p));
        // Màn chat, trình chạy bài và nói lại câu: import tĩnh của chunk đích đã tải đủ JS; bỏ bảng nạp trước (giữ CSS) để vừa ngân sách.
        if (/(SocialRoute|SpeakExercise|celebration)-/.test(hostId)) return deps.filter(p => p === filename || p.endsWith('.css'));
        const friendProof = filename.startsWith('assets/startDiligence-');
        const xpProof = filename.startsWith('assets/startVerifiedXp-');
        // Xác minh XP chạy nền sau khi bài học mở; import tĩnh tải JS cần thiết.
        if (!friendProof && !xpProof && !filename.startsWith('assets/DailyQuestReviewRoute-')) return deps;
        return deps.filter(p => p === filename || p.endsWith('.css') ||
          (friendProof && /^assets\/(diligence|session)-/.test(p)));
      }
    },
    // Nén kỹ hơn ở lúc build để giảm gói khởi động, giữ thời điểm nạp các chunk.
    minify: 'terser',
    terserOptions: { compress: { passes: 2 } },
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        // Tên file ổn định theo vai trò để đặt ngân sách kích thước (.size-limit.cjs)
        entryFileNames: 'assets/app-[hash].js',
        // Mã băm 7 ký tự thay 8 cho chunk lười: bản đồ phụ thuộc trong gói đầu liệt kê mọi tên chunk (~150 mã băm không nén được),
        // rút 1 ký tự/mã giữ gói đầu dưới ngân sách mà KHÔNG nới .size-limit (số byte từng dao động ±5 B theo mã băm).
        chunkFileNames: 'assets/[name]-[hash:7].js',
        // Mã băm base36 (ít ký tự khác nhau hơn base64) nén tốt hơn; gói đầu lại sát trần JS vài byte (30/12/2026).
        hashCharacters: 'base36',
        // Không kéo import lồng sâu lên đầu từng chunk lười (mỗi chunk chỉ kê import trực tiếp), đỡ byte lặp.
        hoistTransitiveImports: false,
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom']
        }
      }
    }
  },
  server: {
    port: 3000,
    host: true
  },
  preview: {
    port: 3000,
    allowedHosts: ['bs-local.com']
  }
});
