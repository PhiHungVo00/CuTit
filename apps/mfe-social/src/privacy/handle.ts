/** Luật handle (bản rút gọn của HandleSchema ở contracts; Gateway kiểm lại): 3–24, a-z 0-9 . _, không đầu/cuối '.', không '..' */
export const normalizeHandle = (s: string) => s.trim().replace(/^@/, '').toLowerCase();
export const isValidHandle = (h: string) => /^[a-z0-9._]{3,24}$/.test(h) && !h.startsWith('.') && !h.endsWith('.') && !h.includes('..');
