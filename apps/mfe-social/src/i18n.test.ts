import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { learnerStore } from '@vietlearning/state';
import { tMsg } from './i18n';

/** Đọc khối vi và khối en từ mã nguồn để so khóa (defineMessages không lộ từ điển). */
// Đưa về LF trước khi tách: checkout Windows (autocrlf) để lại CRLF
const blocks = (source: string) => source.replace(/\r\n/g, '\n').split(/\n  \},\n  \{\n/);
const [viBlock, enBlock] = blocks(readFileSync('src/i18n.ts', 'utf8'));
const keys = (b: string) => [...b.matchAll(/^\s+'?([\w.]+)'?: /gm)].map((m) => m[1]!).filter((k) => k !== 'import');

describe('Chuỗi vi + en', () => {
  it('tách được khối vi và en dù nguồn là CRLF', () => {
    expect(blocks('a\r\n  },\r\n  {\r\nb')).toEqual(['a', 'b']);
  });

  it('mọi khóa có đủ vi và en, không trùng khóa, không rỗng', () => {
    const vi = keys(viBlock!);
    const en = keys(enBlock!);
    expect(vi.length).toBeGreaterThan(100);
    expect(new Set(vi).size).toBe(vi.length);
    expect(en.sort()).toEqual([...vi].sort());
  });

  // Chuỗi nằm riêng trong chunk lười của từng màn cũng phải đủ hai thứ tiếng
  it.each(['src/friends/i18n.ts', 'src/friends/discoveryI18n.ts', 'src/chat/openDirectI18n.ts'])('%s: đủ khóa vi và en, không trùng', (file) => {
    const [vi, en] = blocks(readFileSync(file, 'utf8')).map(keys);
    expect(vi!.length).toBeGreaterThan(1);
    expect(new Set(vi).size).toBe(vi!.length);
    expect(en!.sort()).toEqual([...vi!].sort());
  });

  it('tiếng Anh khác tiếng Việt ở các chuỗi chính và có đủ biến {name}/{n}', () => {
    for (const lang of ['vi', 'en'] as const) {
      learnerStore.getState().setPreferences({ uiLanguage: lang });
      for (const k of ['list.title', 'chat.send', 'retry', 'safety.report', 'find.title'] as const) expect(tMsg(k).length).toBeGreaterThan(1);
      expect(tMsg('safety.blockConfirm', { name: 'Minh' })).toContain('Minh');
      expect(tMsg('list.unread', { n: 3 })).toContain('3');
    }
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    expect(tMsg('chat.send')).toBe('Send');
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    expect(tMsg('chat.send')).toBe('Gửi');
  });
});
