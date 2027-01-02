import { z } from 'zod';

const coordinate = String.raw`\d{1,4}(?:\.\d{1,2})?`;
const point = `${coordinate} ${coordinate}`;
const path = new RegExp(`^M ${point}(?: L ${point}| C ${point} ${point} ${point}){1,80}$`);

/** Một lần đặt bút trên lưới tô chữ in, viewBox cao 800. */
export const TraceGuideSchema = z.object({
  width: z.number().int().min(100).max(800),
  strokes: z.array(z.string().max(2000).regex(path)).min(1).max(12),
}).strict().superRefine(({ width, strokes }, ctx) => {
  for (const [index, stroke] of strokes.entries()) {
    const coordinates = stroke.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    const outside = coordinates.some((n, i) => n > (i % 2 === 0 ? width : 800));
    const stationary = coordinates.every((n, i) => n === coordinates[i % 2]);
    if (outside || stationary) ctx.addIssue({ code: 'custom', path: ['strokes', index], message: 'stroke_outside_or_empty' });
  }
});

export type TraceGuide = z.infer<typeof TraceGuideSchema>;
