// Kiểu cho scripts/csp.mjs (dùng trong vite.config.ts)
export function inlineScriptHashes(html: string): string[];
export function cspFor(options: { gateway: string; hashes: string[]; sentryDsn?: string }): string;
export function withCsp(headers: string, csp: string): string;
export function readCsp(headers: string): string | undefined;
