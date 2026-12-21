import { describe, expect, it } from 'vitest';
import { AuditEntrySchema } from '@vietlearning/contracts/api';
import { actionLabel, targetLabel } from './friendly.js';
import { makeT } from './i18n.js';

describe('nhãn nhật ký quản trị', () => {
  it.each(['vi', 'en'] as const)('mọi mã hành động có nhãn riêng (%s)', (lang) => {
    const t = makeT(lang);
    const missing = AuditEntrySchema.shape.action.options.filter((a) => actionLabel(t, a) === t('act_other'));
    expect(missing).toEqual([]);
  });

  it('đích là loại mục nội dung thì dùng nhãn loại', () => {
    const t = makeT('vi');
    expect(targetLabel(t, 'word')).toBe(t('kindWord'));
    expect(targetLabel(t, 'content_audio')).toBe(t('tgt_content_audio'));
    expect(targetLabel(t, 'khong_ro')).toBeNull();
    expect(targetLabel(t, 'toString')).toBeNull();
  });
});
