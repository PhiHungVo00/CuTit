import { describe, expect, it } from 'vitest';
import { messages } from '../src/messages';
import { renderBody } from '../src/render';
import { readFileSync } from 'node:fs';

/** Liệt kê đường dẫn của mọi chuỗi lá (mảng: theo chỉ số) */
function keys(obj: unknown, prefix = ''): string[] {
  if (typeof obj === 'string') return [prefix];
  if (Array.isArray(obj)) return obj.flatMap((v, i) => keys(v, `${prefix}[${i}]`));
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe('messages', () => {
  it('mỗi khóa ở vi đều có ở en và ngược lại', () => {
    expect(keys(messages.en).sort()).toEqual(keys(messages.vi).sort());
  });
  it('không có chuỗi rỗng', () => {
    for (const lang of ['vi', 'en'] as const) {
      for (const k of keys(messages[lang])) {
        const v = k.split(/[.[\]]+/).filter(Boolean).reduce<any>((o, p) => o[p], messages[lang]);
        expect(v.trim(), `${lang}:${k}`).not.toBe('');
      }
    }
  });
  it('tiêu đề đúng chữ đã duyệt', () => {
    expect(messages.vi.hero.title).toBe('Đi một vòng,');
    expect(messages.en.hero.title).toBe('Take a lap,');
  });
});

describe('RN tải APK sau khi duyệt cutover',()=>{
  const pair=JSON.parse(readFileSync(new URL('./rn-apk-release.mau.json',import.meta.url),'utf8'));
  it('RN primary, Android 6 secondary; không thêm lời RN ở legacy mode',()=>{
    for(const lang of ['vi','en'] as const){
      const normal=renderBody('apk',lang,{appOrigin:'https://app.becutit.me',siteOrigin:'https://becutit.me',apk:pair.legacy});
      expect(normal).not.toContain('data-apk="legacy-download"');
      expect(normal).not.toContain(messages[lang].apk.rnDownload);
      const after=renderBody('apk',lang,{appOrigin:'https://app.becutit.me',siteOrigin:'https://becutit.me',apk:pair.rn,legacyApk:pair.legacy});
      expect(after).toContain(`data-apk="download" href="${pair.rn.url}"`);
      expect(after).toContain(`data-apk="legacy-download" href="${pair.legacy.url}"`);
      expect(after).toContain(messages[lang].apk.rnDownload);
      expect(after).toContain(messages[lang].apk.legacyDownload);
      expect(after).toContain(pair.rn.sha256);
      expect(after).toContain(pair.legacy.sha256);
    }
  });
});
