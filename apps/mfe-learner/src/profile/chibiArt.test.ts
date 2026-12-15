import { expect, it } from 'vitest';
import { avatarChoices, avatarLayers, avatarPlan, avatarPresets, changeChoice, initialAvatarImage, initialChibi, sameChoices, type ChibiChoices } from './chibiArt';

it('giữ nguyên WebP mặc định và hai mẫu V3 đã duyệt', () => {
  expect(initialAvatarImage(avatarPresets[0])).toContain('cutit-chan-dung.webp');
  expect(initialAvatarImage(avatarPresets[2])).toContain('green.webp');
  expect(initialAvatarImage(avatarPresets[3])).toContain('glasses.webp');
  expect(avatarPlan(avatarPresets[3])).toMatchObject({ art: 'glasses', accessory: null, glasses: false });
});
it('mẫu khởi đầu không khóa phối tóc, áo, nét mặt hay phụ kiện', () => {
  const female = avatarPresets[1];
  expect(avatarPlan(female)).toMatchObject({ art: 'long', hat: false, scarf: false, outfit: 'blouse' });
  const cross = changeChoice(changeChoice(female, 'hair', 2), 'outfit', 1);
  expect(cross).toEqual({ ...female, hair: 2, outfit: 1 });
  expect(avatarPlan(cross)).toMatchObject({ art: 'bare', short: 'straight', outfit: 'green' });
  expect(changeChoice(cross, 'face', 9)).toBe(cross);
  expect(sameChoices(cross, { ...cross, hat: true })).toBe(false);
});
it('nón, khăn và kính độc lập; ảnh nền dài không có nón hay khăn sẵn', () => {
  for (const hat of [false, true]) for (const scarf of [false, true]) for (const glasses of [false, true]) {
    const p = { ...avatarPresets[1], hat, scarf, glasses } satisfies ChibiChoices;
    expect(avatarPlan(p)).toMatchObject({ art: 'long', legacy: false, hat, scarf, glasses });
  }
});
it('các nhóm thật sự đổi lớp và không đè lựa chọn khác', () => {
  expect(avatarLayers.map((k) => avatarChoices[k].length)).toEqual([8, 4, 5, 3, 4]);
  const many = { ...avatarPresets[1], face: 2, outfit: 1, accessory: 2, backdrop: 1 } as const;
  expect(changeChoice(many, 'outfit', 3)).toEqual({ ...many, outfit: 3 });
  expect(avatarPlan(many)).toMatchObject({ art: 'long', face: 'laugh', outfit: 'green', accessory: 'flower' });
  expect(sameChoices(many, { ...many })).toBe(true);
});
