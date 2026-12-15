import { expect, it } from 'vitest';
import { avatarLayers, avatarPreview, chibiSvg, initialChibi, variants } from './chibiArt';

it('243 tổ hợp tạo ảnh vuông khác nhau, không tải tài nguyên bên ngoài', () => {
  const rendered = new Set<string>();
  for (const hair of variants) for (const face of variants) for (const outfit of variants) {
    for (const accessory of variants) for (const backdrop of variants) {
      const svg = chibiSvg({ hair, face, outfit, accessory, backdrop });
      expect(svg).toContain('width="256" height="256"');
      expect(svg).not.toMatch(/<script|href=|<image|<foreignObject/i);
      rendered.add(svg);
    }
  }
  expect(rendered.size).toBe(3 ** avatarLayers.length);
  expect(avatarPreview(initialChibi)).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
});
