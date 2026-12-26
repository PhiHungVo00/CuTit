import { describe, expect, it } from 'vitest';
import { checkStroke, measureStroke, type Point } from './checkStroke';
import strokesData from './strokes.json';

const STROKES = strokesData as Record<string, { width: number; strokes: string[] }>;

function sampleCircle(cx: number, cy: number, r: number, fromRad: number, toRad: number, steps: number, wobbleAmp = 0): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = fromRad + (toRad - fromRad) * t;
    const rr = r + wobbleAmp * Math.sin(t * Math.PI * 6);
    pts.push({ x: cx + rr * Math.cos(angle), y: cy + rr * Math.sin(angle) });
  }
  return pts;
}

describe('checkStroke', () => {
  it('đạt khi tô đúng nét thẳng, nét cong, nét khép kín và nét có ít điểm', () => {
    const line = measureStroke('M 100 100 L 860 100');
    expect(checkStroke(line, [{ x: 100, y: 100 }, { x: 860, y: 100 }], 900)).toEqual({ ok: true });

    const strokeA0 = measureStroke(STROKES.a!.strokes[0]!);
    const strokeA1 = measureStroke(STROKES.a!.strokes[1]!);
    expect(checkStroke(strokeA0, strokeA0.points, 440)).toEqual({ ok: true });
    expect(checkStroke(strokeA1, strokeA1.points, 440)).toEqual({ ok: true });

    const strokeO = measureStroke(STROKES.o!.strokes[0]!);
    expect(checkStroke(strokeO, sampleCircle(150, 400, 100, 0, -Math.PI * 2, 40), 440)).toEqual({ ok: true });

    const huyen = measureStroke(STROKES.huyen!.strokes[0]!);
    expect(checkStroke(huyen, [{ x: 65, y: 215 }, { x: 135, y: 267 }], 440)).toEqual({ ok: true });

    const strokeV = measureStroke(STROKES.v!.strokes[0]!);
    expect(checkStroke(strokeV, strokeV.points, 440)).toEqual({ ok: true });
  });

  it('không đạt khi kéo vạch ngang ngoài chữ hoặc lệch khỏi nét mẫu', () => {
    const line = measureStroke('M 100 100 L 860 100');
    expect(checkStroke(line, [{ x: 100, y: 300 }, { x: 860, y: 300 }], 900).ok).toBe(false);

    const strokeO = measureStroke(STROKES.o!.strokes[0]!);
    expect(checkStroke(strokeO, [{ x: 50, y: 400 }, { x: 250, y: 400 }], 440).ok).toBe(false);

    const strokeA0 = measureStroke(STROKES.a!.strokes[0]!);
    expect(checkStroke(strokeA0, [{ x: 0, y: 150 }, { x: 300, y: 150 }], 440).ok).toBe(false);

    const strokeL = measureStroke(STROKES.l!.strokes[0]!);
    expect(checkStroke(strokeL, [{ x: 75, y: 220 }, { x: 300, y: 220 }], 440).ok).toBe(false);
  });

  it('nét chấm: chạm góc không đạt, chạm gần tâm đạt, kéo xa bị loại', () => {
    const nang = measureStroke(STROKES.nang!.strokes[0]!);
    expect(checkStroke(nang, [{ x: -120, y: 333 }], 440)).toEqual({ ok: false, reason: 'dot-far' });
    expect(checkStroke(nang, [{ x: 100, y: 553 }], 440)).toEqual({ ok: true });
    expect(checkStroke(nang, [{ x: 135, y: 523 }], 440)).toEqual({ ok: true });
    expect(checkStroke(nang, [{ x: 100, y: 553 }, { x: 260, y: 553 }], 440)).toEqual({ ok: false, reason: 'dot-drag' });

    const dotI = measureStroke(STROKES.i!.strokes[1]!);
    expect(checkStroke(dotI, [{ x: -145, y: 149.5 }], 440)).toEqual({ ok: false, reason: 'dot-far' });
    expect(checkStroke(dotI, [{ x: 75, y: 242 }], 440)).toEqual({ ok: true });
  });

  it('không đạt khi tô ngược chiều (cả nét thẳng, nét cong và vòng khép kín)', () => {
    const line = measureStroke('M 100 100 L 860 100');
    expect(checkStroke(line, [{ x: 860, y: 100 }, { x: 100, y: 100 }], 900)).toEqual({ ok: false, reason: 'direction' });

    const strokeO = measureStroke(STROKES.o!.strokes[0]!);
    expect(checkStroke(strokeO, sampleCircle(150, 400, 100, 0, Math.PI * 2, 40), 440)).toEqual({
      ok: false,
      reason: 'direction',
    });

    const huyen = measureStroke(STROKES.huyen!.strokes[0]!);
    expect(checkStroke(huyen, [{ x: 135, y: 267 }, { x: 65, y: 215 }], 440)).toEqual({
      ok: false,
      reason: 'direction',
    });

    const strokeA0 = measureStroke(STROKES.a!.strokes[0]!);
    expect(checkStroke(strokeA0, [...strokeA0.points].reverse(), 440)).toEqual({
      ok: false,
      reason: 'direction',
    });

    // Bắt đầu gần đầu nét nhưng kéo ngược ra ngoài
    expect(checkStroke(line, [{ x: 150, y: 100 }, { x: 20, y: 100 }], 900).ok).toBe(false);
  });

  it('vẫn đạt khi trẻ tô run tay nhẹ, hơi lệch đầu nét, thiếu đoạn ngắn cuối hoặc lố tay nhẹ', () => {
    const line = measureStroke('M 100 100 L 860 100');
    const shakyLine: Point[] = [];
    for (let i = 0; i <= 30; i++) {
      shakyLine.push({ x: 100 + (760 * i) / 30, y: 100 + 25 * Math.sin(i * 0.6) });
    }
    expect(checkStroke(line, shakyLine, 900)).toEqual({ ok: true });

    const strokeO = measureStroke(STROKES.o!.strokes[0]!);
    expect(checkStroke(strokeO, sampleCircle(150, 400, 100, 0, -Math.PI * 2, 48, 25), 440)).toEqual({ ok: true });

    const huyen = measureStroke(STROKES.huyen!.strokes[0]!);
    expect(
      checkStroke(
        huyen,
        [
          { x: 77, y: 205 },
          { x: 96, y: 256 },
          { x: 118, y: 242 },
          { x: 138, y: 270 },
        ],
        440
      )
    ).toEqual({ ok: true });

    // Phủ ~82% nét vẫn đạt; lố qua cuối nét 30 đơn vị vẫn đạt
    expect(checkStroke(line, [{ x: 100, y: 100 }, { x: 720, y: 100 }], 900)).toEqual({ ok: true });
    expect(checkStroke(line, [{ x: 100, y: 100 }, { x: 890, y: 100 }], 900)).toEqual({ ok: true });
  });

  it('loại đường rỗng, nét quá ngắn, tô dấu sắc lên dấu huyền và vẽ nửa nét từ giữa', () => {
    const line = measureStroke('M 100 100 L 860 100');
    expect(checkStroke(line, [], 900)).toEqual({ ok: false, reason: 'empty' });
    expect(checkStroke(line, [{ x: 100, y: 100 }, { x: 480, y: 100 }], 900)).toEqual({
      ok: false,
      reason: 'coverage',
    });

    const huyen = measureStroke(STROKES.huyen!.strokes[0]!);
    expect(checkStroke(huyen, [{ x: 65, y: 267 }, { x: 135, y: 215 }], 440).ok).toBe(false);
    expect(checkStroke(huyen, [{ x: 100, y: 241 }, { x: 120, y: 256 }], 440).ok).toBe(false);
  });
});



// Mọi nét thật trong strokes.json: tô đúng mẫu, run tay ±12, phải đạt; tô ngược nét dài phải trượt.
it('mọi chữ và dấu: tô theo nét mẫu (kể cả run nhẹ) đều đạt', () => {
  const failed: string[] = [];
  for (const [glyph, data] of Object.entries(strokesData as unknown as Record<string, { strokes: string[] }>)) {
    data.strokes.forEach((d, i) => {
      const m = measureStroke(d);
      const jitter = m.points.map((p, k) => ({ x: p.x + (k % 2 ? 12 : -12), y: p.y + (k % 3 ? 8 : -8) }));
      for (const drawn of [m.points, jitter]) {
        const r = checkStroke(m, drawn, 440);
        if (!r.ok) failed.push(`${glyph}#${i} ${(r as { reason?: string }).reason ?? ''}`);
      }
    });
  }
  expect(failed).toEqual([]);
});
