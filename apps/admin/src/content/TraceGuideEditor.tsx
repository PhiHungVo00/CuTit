import { useId, useRef, useState, type PointerEvent } from 'react';
import { TraceGuideSchema, type TraceGuide } from '@vietlearning/contracts/course';
import { Button } from '@vietlearning/ui';
import { useI18n } from '../i18n';

const HEIGHT = 800;
const WIDTH = 440;
type Point = { x: number; y: number };

const copy = {
  vi: {
    title: 'Nét mẫu chữ in', hint: 'Vẽ từng nét theo thứ tự đặt bút. Đường xanh là chân chữ. Tô chữ sẽ dùng đúng thứ tự này.',
    undo: 'Bỏ nét cuối', clear: 'Xóa nét mẫu', grid: 'Lưới vẽ nét mẫu', paths: 'Đường nét (mỗi dòng một nét M, L hoặc C)',
  },
  en: {
    title: 'Print letter strokes', hint: 'Draw one stroke at a time in writing order. The blue line marks the baseline.',
    undo: 'Undo last stroke', clear: 'Clear guide', grid: 'Stroke drawing grid', paths: 'Paths (one M, L or C stroke per line)',
  },
};

function toPath(points: Point[]) {
  const step = Math.max(1, Math.ceil((points.length - 1) / 80));
  const sampled = points.filter((_, index) => index % step === 0 || index === points.length - 1);
  if (sampled.length === 1) {
    const { x, y } = sampled[0];
    sampled.push({ x, y: y < HEIGHT - 4 ? y + 4 : y - 4 });
  }
  return sampled.map(({ x, y }, index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ');
}

export function TraceGuideEditor({ value, error, onChange }: {
  value?: TraceGuide; error?: string; onChange(guide?: TraceGuide): void;
}) {
  const { lang } = useI18n();
  const labels = copy[lang];
  const id = useId();
  const width = value?.width ?? WIDTH;
  const strokes = value?.strokes ?? [];
  const pointer = useRef<number>();
  const points = useRef<Point[]>([]);
  const [preview, setPreview] = useState('');

  function sample(event: PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget;
    const transform = svg.getScreenCTM();
    if (!transform) return;
    const position = svg.createSVGPoint();
    position.x = event.clientX;
    position.y = event.clientY;
    const mapped = position.matrixTransform(transform.inverse());
    const x = Math.round(Math.max(0, Math.min(width, mapped.x)));
    const y = Math.round(Math.max(0, Math.min(HEIGHT, mapped.y)));
    const last = points.current.at(-1);
    if (points.current.length < 1000 && (!last || Math.hypot(x - last.x, y - last.y) >= 4)) points.current.push({ x, y });
    if (points.current.length > 0) setPreview(toPath(points.current));
  }

  const finish = (event: PointerEvent<SVGSVGElement>, keep: boolean) => {
    if (event.pointerId !== pointer.current) return;
    if (keep) {
      sample(event);
      if (points.current.length) onChange({ width, strokes: [...strokes, toPath(points.current)] });
    }
    pointer.current = undefined;
    points.current = [];
    setPreview('');
  };
  const apply = (next: string[]) => onChange(next.length ? { width, strokes: next } : undefined);
  const valid = value && TraceGuideSchema.safeParse(value).success;

  return <fieldset className="content-group">
    <legend>{labels.title}</legend>
    <p className="small muted" id={id}>{labels.hint}</p>
    <svg aria-label={labels.grid} aria-describedby={id} role="img" viewBox={`0 0 ${width} ${HEIGHT}`}
      style={{ display: 'block', width: 'min(100%, 17rem)', touchAction: 'none', background: '#fffef8' }}
      onPointerDown={(event) => {
        if (event.button !== 0 || pointer.current !== undefined || strokes.length >= 12) return;
        pointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        sample(event);
      }}
      onPointerMove={(event) => { if (event.pointerId === pointer.current) sample(event); }}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}>
      {Array.from({ length: 9 }, (_, i) => <line key={i} x2={width} y1={i * 100} y2={i * 100} stroke={i === 5 ? '#22618a' : '#ccc8b9'} strokeWidth={3} />)}
      {Array.from({ length: Math.floor(width / 100) + 1 }, (_, i) => <line key={i} x1={i * 100} x2={i * 100} y2={HEIGHT} stroke="#ccc8b9" strokeWidth={3} />)}
      {[...(valid ? strokes : []), ...(preview ? [preview] : [])].map((path, i) => <path key={i} d={path} fill="none" stroke="#253749" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" />)}
    </svg>
    <div className="row gap content-actions">
      <Button type="button" variant="secondary" disabled={!strokes.length} onClick={() => apply(strokes.slice(0, -1))}>{labels.undo}</Button>
      <Button type="button" variant="secondary" disabled={!strokes.length} onClick={() => apply([])}>{labels.clear}</Button>
    </div>
    <label>{labels.paths}<textarea rows={3} value={strokes.join('\n')} maxLength={24_000} aria-invalid={Boolean(error)}
      onChange={(event) => apply(event.target.value ? event.target.value.split('\n') : [])} /></label>
    {error && <p className="content-field-error">{error}</p>}
  </fieldset>;
}
