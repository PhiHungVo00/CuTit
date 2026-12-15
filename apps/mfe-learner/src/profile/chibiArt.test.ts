import { expect, it } from 'vitest';
import { avatarChoices, avatarLayers, avatarPlan, avatarPresets, changeChoice, initialAvatarImage, initialChibi, sameChoices } from './chibiArt';

it('giữ nguyên tệp chân dung mặc định và hai mẫu raster đã duyệt', () => {
  expect(initialAvatarImage(initialChibi)).toContain('cutit-chan-dung.webp');
  expect(initialAvatarImage(avatarPresets[1])).toContain('green.webp');
  expect(initialAvatarImage(avatarPresets[2])).toContain('glasses.webp');
  expect(avatarPlan(avatarPresets[2])).toMatchObject({ art: 'glasses', accessory: null, face: null, outfit: null });
});
it('chọn một nhóm không ghi đè bốn nhóm khác', () => {
  const many = { hair: 3, face: 2, outfit: 1, accessory: 2, backdrop: 1 } as const;
  expect(changeChoice(many, 'outfit', 3)).toEqual({ ...many, outfit: 3 });
  expect(sameChoices(changeChoice(many, 'outfit', 3), many)).toBe(false);
  expect(sameChoices({ ...many }, many)).toBe(true);
  expect(avatarPlan(many)).toMatchObject({ art: 'wave', face: 'laugh', outfit: 'green', accessory: 'bow' });
});
it('bốn lựa chọn mỗi nhóm ánh xạ sang đủ lớp, từng cấu hình có kế hoạch riêng', () => {
  const planned = new Set<string>();
  for (const hair of avatarChoices) for (const face of avatarChoices) for (const outfit of avatarChoices) {
    for (const accessory of avatarChoices) for (const backdrop of avatarChoices) {
      const plan = avatarPlan({ hair, face, outfit, accessory, backdrop });
      planned.add(JSON.stringify(plan));
    }
  }
  expect(planned.size).toBe(avatarChoices.length ** avatarLayers.length);
});
