import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const captures = (source, pattern) => Array.from(source.matchAll(pattern), (match) => match[1]);
const gatewayRoot = 'apps/gateway/src/';
const adminRoot = 'routes/admin/';
const gatewayPrefixes = {
  'app.ts': '',
  'routes/appVersion.ts': '/v1/app',
  'routes/auth.ts': '/v1/auth',
  'routes/authPassword.ts': '/v1/auth',
  'routes/contentRelease.ts': '/v1/content',
  'routes/audio.ts': '',
  'routes/media.ts': '',
  'routes/ws.ts': '',
  'routes/admin/auth.ts': '/admin/v1/auth',
  'routes/admin/audioOverview.ts': '/admin/v1/content',
  'routes/admin/content.ts': '/admin/v1/content',
  'routes/admin/contentAudio.ts': '/admin/v1/content',
  'routes/admin/contentImport.ts': '/admin/v1/content'
};

function gatewayRoutes(file, source) {
  const prefix = gatewayPrefixes[file] ?? (file.startsWith(adminRoot) ? '/admin/v1' : '/v1');
  const routes = [];
  // Đọc khai báo Fastify trong mã nguồn để thấy cả route sau cờ tính năng.
  for (const match of source.matchAll(/^\s*(?:app|server|scope|\w+Scope)\.(get|post|put|patch|delete|head|options|all|route)(?:<[^\n]*>)?\(\s*([^\n]+)/gm)) {
    const [, verb, args] = match;
    if (verb === 'route') {
      const declaration = source.slice(match.index).split(/\r?\n\s*\}\);/, 1)[0];
      const methods = /method:\s*(\[[^\]]+\]|['"][A-Z]+['"])/.exec(declaration)?.[1];
      const url = /url:\s*['"](\/[^'"]*)['"]/.exec(declaration)?.[1];
      if (!methods || !url) throw new Error(`Gateway/${file}: chưa đọc được khai báo .route()`);
      for (const method of captures(methods, /['"]([A-Z]+)['"]/g)) routes.push(`${method} ${prefix}${url}`);
      continue;
    }
    const method = verb.toUpperCase();
    const literal = /^['"](\/[^'"]*)['"]/.exec(args)?.[1];
    if (literal) {
      const auth = file === 'routes/identities.ts' && match.index < source.indexOf('export const identityRoutes:') ? '/auth' : '';
      routes.push(`${method} ${prefix}${auth}${literal}`);
      continue;
    }
    if (args.startsWith('`/audio/:id/${decision}`')) {
      const decisions = /for \(const decision of \[([^\]]+)\]/.exec(source)?.[1] ?? '';
      for (const decision of captures(decisions, /['"]([^'"]+)['"]/g)) routes.push(`${method} ${prefix}/audio/:id/${decision}`);
      if (decisions) continue;
    }
    const constant = /^([A-Z][A-Z_]+),/.exec(args)?.[1];
    if (constant) {
      const contract = constant === 'ACCOUNT_EXPORT_PATH' ? 'accountExport' : 'avatar';
      const definition = constant === 'CHAT_BLOB_URL_PATH'
        ? read(`${gatewayRoot}services/chat/blobUrl.ts`)
        : read(`packages/contracts/src/api/${contract}.ts`);
      const path = new RegExp(`\\b${constant}\\s*=\\s*['"](/[^'"]+)['"]`).exec(definition)?.[1];
      if (path) {
        routes.push(`${method} ${path.startsWith('/v1/') ? '' : prefix}${path}`);
        continue;
      }
    }
    throw new Error(`Gateway/${file}: chưa đọc được ${method} ${args}`);
  }
  return routes;
}

export function readRoutes() {
  const host = captures(read('apps/host-shell/src/routes.tsx'), /\bscreen\(\s*['"]([^'"]+)['"]/g);
  host.push(...captures(read('apps/host-shell/src/App.tsx'), /<Route\b[^>]*\bpath=['"]([^'"]+)['"]/g));
  const redirects = /\bLEGACY_REDIRECTS[^=]*=\s*\{([^}]+)\}/.exec(read('apps/host-shell/src/shell/navMap.ts'))?.[1] ?? '';
  host.push(...captures(redirects, /['"]([^'"]+)['"]\s*:/g));
  const admin = ['/', ...captures(read('apps/admin/src/App.tsx'), /\btype View\s*=([^;]+);/g)
    .flatMap((views) => captures(views, /'([^']+)'/g))];
  const landing = [...new Set([
    ...captures(read('apps/landing/src/render.ts'), /['"](\/[^'"]*index\.html)['"]:\s*\{\s*page:/g),
    ...captures(read('apps/landing/vite.config.ts'), /resolve\(root,\s*['"]([^'"]+\.html)['"]\)/g).map((path) => '/' + path)
  ].map((path) => path.replace(/index\.html$/, '')))];
  const files = ['app.ts', ...readdirSync(new URL(`../${gatewayRoot}routes/`, import.meta.url), { recursive: true })
    .filter((name) => name.endsWith('.ts')).map((name) => 'routes/' + name.replaceAll('\\', '/'))];
  const gateway = files.flatMap((file) => gatewayRoutes(file, read(gatewayRoot + file)));
  return { Host: host, Admin: admin, Landing: landing, Gateway: gateway };
}

export function compareMatrix(routes, matrix) {
  const rows = new Set(captures(matrix, /^\|\s*((?:Host|Admin|Landing|Gateway)\s*\|\s*`[^`]+`)\s*\|/gm)
    .map((row) => row.replace(/\s*\|\s*/, ' | ')));
  return Object.entries(routes).flatMap(([app, paths]) => paths
    .map((path) => `${app} | \`${path}\``)
    .filter((row) => !rows.has(row)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const routes = readRoutes();
  const missing = compareMatrix(routes, read('docs/qa/MA-TRAN-KIEM-THU.md'));
  if (missing.length > 0) {
    console.error('Thiếu dòng trong docs/qa/MA-TRAN-KIEM-THU.md:\n' + missing.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`Ma trận có đủ ${Object.values(routes).flat().length} mục route và màn hình.`);
  }
}
