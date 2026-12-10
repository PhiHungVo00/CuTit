import { memo, useId, type KeyboardEvent, type ReactNode } from 'react';

export interface Choice<T extends string | number> {
  id: T;
  label: ReactNode;
}

interface ChoiceGroupProps<T extends string | number> {
  label: string;
  value: T;
  options: readonly Choice<T>[];
  onChange: (value: T) => void;
  /** Số cột của lưới (mặc định = số lựa chọn) */
  columns?: number;
  hint?: ReactNode;
  /** 'start': căn trái (nhãn dài có icon), mặc định căn giữa */
  align?: 'center' | 'start';
}

/**
 * Nhóm lựa chọn một-trong-nhiều (radiogroup):
 * - Mỗi nút cao tối thiểu 44px (chuẩn chạm iOS/Android)
 * - Trình đọc màn hình đọc được nhãn nhóm + trạng thái đã chọn
 * - Phím mũi tên chuyển lựa chọn (roving tabindex)
 */
function ChoiceGroupInner<T extends string | number>({
  label,
  value,
  options,
  onChange,
  columns,
  hint,
  align = 'center'
}: ChoiceGroupProps<T>) {
  const labelId = useId();
  const index = options.findIndex((o) => o.id === value);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = options[(index + delta + options.length) % options.length];
    onChange(next.id);
    const btn = e.currentTarget.querySelector<HTMLButtonElement>(`[data-choice="${String(next.id)}"]`);
    btn?.focus();
  };

  return (
    <div>
      <span id={labelId} className="field-label">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
        className="replies"
        style={{ display: 'grid', gap: 7, gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
      >
        {options.map((o) => {
          const active = o.id === value;
          return (
            <button
              key={String(o.id)}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              data-choice={String(o.id)}
              onClick={() => onChange(o.id)}
              className="quiet"
              style={align === 'start' ? { minHeight: 44, justifyContent: 'flex-start', textAlign: 'left' } : { minHeight: 44 }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export const ChoiceGroup = memo(ChoiceGroupInner) as typeof ChoiceGroupInner;
