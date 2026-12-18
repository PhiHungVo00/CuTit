import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { useT as useLearnerT } from '../i18n';
import type { Sync } from './usePrefs';

/** Biểu tượng hàng cài đặt: chỉ dùng bộ icon nhiều màu của prototype (cu-*) */
export type PrefIcon = 'sun' | 'chat' | 'book' | 'repeat' | 'lock' | 'user' | 'mic' | 'camera' | 'sparkle' | 'flag' | 'gear';

/** Chỉ mục lục có tiêu đề phụ. Trang nhóm dùng lại tên từ h1 của PassportFrame. */
export function SettingPaper({ eyebrow, title, flat, children }: { eyebrow?: string; title?: string; flat?: boolean; children: ReactNode }) {
  return (
    <section className={flat ? 'card setting-paper flat' : 'card setting-paper'} aria-labelledby={title ? 'setting-paper-title' : 'view-title'}>
      {title && (
        <header className="inset-head">
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h2 id="setting-paper-title">{title}</h2>
          </div>
          <span className="prop mini-detail" aria-hidden="true">
            <CuIcon id="dial-control-prop" viewBox="0 0 100 82" />
          </span>
        </header>
      )}
      {children}
    </section>
  );
}

/** Danh sách hàng cài đặt (đường kẻ giữa các hàng) */
export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div role="group" aria-label={label} className="setting-list">
      {children}
    </div>
  );
}

/** Hàng có công tắc: `input[role=switch]` thật (bấm cả hàng), nhãn rõ cho trình đọc màn hình */
export function SwitchRow({ icon, label, hint, checked, disabled, onChange }: { icon: PrefIcon; label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="checkpref">
      {icon === 'camera' ? <Icon name="camera" /> : <CuIcon id={icon} />}
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" aria-label={label} aria-checked={checked} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Hàng dẫn tới trang con (mục lục Cài đặt) */
export function LinkRow({ icon, label, hint, to, children }: { icon: PrefIcon; label: string; hint?: string; to: string; children?: ReactNode }) {
  return (
    <Link to={to} className="checkpref link-row">
      <CuIcon id={icon} />
      <span>
        <b>{label}{children}</b>
        {hint && <small>{hint}</small>}
      </span>
      <i className="chev" aria-hidden="true">
        ›
      </i>
    </Link>
  );
}

/** Một nhóm lựa chọn một-trong-nhiều (radio thật, chạm cả nhãn) — kiểu thẻ lựa chọn của prototype */
export function PrefChoice<T extends string>({ name, legend, value, options, onChange }: { name: string; legend: string; value: T | null; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="pref-choice">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className={value === o.value ? 'on' : undefined}>
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>
            <b>{o.label}</b>
            {o.hint && <small>{o.hint}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Khối con trong tờ giấy (tiêu đề nhỏ + nội dung) */
export function SettingBlock({ title, id, children }: { title?: string; id?: string; children: ReactNode }) {
  return (
    <section className="setting-block" aria-labelledby={title ? id : undefined}>
      {title && <h3 id={id}>{title}</h3>}
      {children}
    </section>
  );
}

export function SyncLine({ sync }: { sync: Sync }) {
  const t = useLearnerT();
  return (
    <p role="status" className="note sync-line">
      {sync === 'saving' && t('saving')}
      {sync === 'synced' && t('synced')}
      {sync === 'local' && t('localOnly')}
    </p>
  );
}
