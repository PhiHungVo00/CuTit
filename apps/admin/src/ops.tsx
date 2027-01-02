/** Hình và icon của Bàn điều hành (nét tròn, tô nhẹ) theo prototype CuTit-Sang-Toi-Dong-Bo. Không tải thêm tệp ảnh: SVG nội tuyến. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from './i18n.js';

const STROKE = '#67565e';
const Svg = ({ children, box = '0 0 24 24' }: { children: ReactNode; box?: string }) => (
  <svg viewBox={box} aria-hidden="true" focusable="false" fill="none" stroke={STROKE} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export type OpsIcon = 'home' | 'book' | 'chat' | 'stamp' | 'flame' | 'check' | 'bird' | 'lock' | 'inbox' | 'units' | 'import' | 'history' | 'calendar' | 'users' | 'chart' | 'sliders' | 'jobs' | 'megaphone' | 'audio';

export function OpsGlyph({ name }: { name: OpsIcon }) {
  switch (name) {
    case 'home':
      return (
        <Svg>
          <path d="M4.5 11.2 12 4.5l7.5 6.7v7.3a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2Z" fill="#bfdecd" />
          <path d="M9.5 20.5v-5.8h5v5.8" fill="#f6dfaa" />
        </Svg>
      );
    case 'book':
      return (
        <Svg>
          <path d="M12 7c-2-2-5-2-8-2l-.8 13c3-.7 6-.4 8.8 1.5 2.8-1.9 5.8-2.2 8.8-1.5L20 5c-3 0-6 0-8 2Z" fill="#bfdecd" />
          <path d="M12 7v11m-5-7 2 .2m6 0 2-.2m-10 3.5 2 .2" />
          <circle cx="19" cy="5" r="2" fill="#ffdb72" stroke="none" />
        </Svg>
      );
    case 'inbox':
      return (
        <Svg>
          <rect x="4" y="5.5" width="16" height="13" rx="3" fill="#f6dfaa" />
          <path d="m5.4 8 5.2 4.3a2 2 0 0 0 2.8 0L18.6 8M5.7 16l3.2-3m9.4 3-3.2-3" />
        </Svg>
      );
    case 'megaphone':
      return (
        <Svg>
          <path d="M5 10.5v3a1.5 1.5 0 0 0 1.5 1.5H9l7 4V5l-7 4H6.5A1.5 1.5 0 0 0 5 10.5Z" fill="#f6dfaa" />
          <path d="M18.8 9.2a4.5 4.5 0 0 1 0 5.6M8.5 15l1.2 4" />
        </Svg>
      );
    case 'users':
      return (
        <Svg>
          <circle cx="9.5" cy="8.5" r="3.2" fill="#f6dfaa" />
          <path d="M3.8 19.2c.6-3.1 2.8-4.7 5.7-4.7s5.1 1.6 5.7 4.7Z" fill="#bfdecd" />
          <circle cx="16.4" cy="9.6" r="2.3" fill="#ded8ef" />
          <path d="M16.5 14.7c2 .3 3.4 1.5 3.8 3.8" />
        </Svg>
      );
    case 'units':
      return (
        <Svg>
          <path d="M12 8v3m-6 3v-3h12v3" />
          <rect x="8.8" y="3" width="6.4" height="5.6" rx="1.4" fill="#ded8ef" />
          <rect x="2.8" y="14" width="6.4" height="6" rx="1.4" fill="#bfdecd" />
          <rect x="14.8" y="14" width="6.4" height="6" rx="1.4" fill="#bfdecd" />
        </Svg>
      );
    case 'import':
      return (
        <Svg>
          <path d="M4 13.5v4.3A2.2 2.2 0 0 0 6.2 20h11.6a2.2 2.2 0 0 0 2.2-2.2v-4.3" fill="#bfdecd" />
          <path d="M4 13.5h4.3l1.2 2h5l1.2-2H20M12 3.8v7.8m-3-3.1 3 3.1 3-3.1" />
        </Svg>
      );
    case 'history':
      return (
        <Svg>
          <path d="M5.5 3.6h8.2l3.7 3.8v11.7a1.7 1.7 0 0 1-1.7 1.7H5.5a1.7 1.7 0 0 1-1.7-1.7V5.3a1.7 1.7 0 0 1 1.7-1.7Z" fill="#ded8ef" />
          <path d="M13.7 3.8v3.8h3.5M7.3 9h3.6m-3.6 4h2.1m-2.1 4h2.1" />
          <circle cx="16.7" cy="16.5" r="4.3" fill="#f6dfaa" />
          <path d="M16.7 14.3v2.2l1.4 1.2" />
        </Svg>
      );
    case 'chat':
      return (
        <Svg>
          <path d="M5 16c-1.7-1.2-2-3.1-2-5.1C3 6.7 6.7 4 12 4s9 2.7 9 6.9c0 4.2-3.5 7.1-9 7.1H8l-4 2z" fill="#f6dfaa" />
          <circle cx="8.3" cy="11.2" r="1" fill="#705050" stroke="none" />
          <circle cx="15.7" cy="11.2" r="1" fill="#705050" stroke="none" />
          <path d="M10.4 13q1.6 2 3.2 0" />
        </Svg>
      );
    case 'calendar':
      return (
        <Svg>
          <rect x="3" y="5" width="18" height="16" rx="3" fill="#d1eaea" />
          <path d="M3 10h18M8 3v4m8-4v4" />
          <path d="m12 11.7 1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4Z" fill="#ffdb72" strokeWidth="1.1" />
        </Svg>
      );
    case 'stamp':
      return (
        <Svg>
          <rect x="3.5" y="7.5" width="17" height="13" rx="3" fill="#f5dea8" />
          <path d="M12 8c-7 0-7-6-3.6-5.3C10.2 3 12 7.9 12 8Zm0 0c7 0 7-6 3.6-5.3C13.8 3 12 7.9 12 8Z" fill="#e3b9c7" />
          <path d="M12 8v12M5 12h14" />
        </Svg>
      );
    case 'flame':
      return (
        <Svg>
          <path d="M12 3c2 4 6 4 6 9 0 3-2 6-6 6s-6-2-6-5c0-3 2-5 4-7l.5 4c1.2-2 2-3.5 1.5-7Z" fill="#efb19c" />
          <path d="M11 19c-3-2-1-5 1-6 2 2 3 5 0 6" fill="#ffe189" stroke="none" />
          <path d="M5 21h14" />
        </Svg>
      );
    case 'check':
      return (
        <Svg>
          <path d="m12 3 2.4 2.3 3.6-.1.8 3.4 2.3 2.8-1.9 3 .1 3.6-3.6.7-2.5 2.4-2.9-1.9-3.4.2-1.1-3.3L3 13l1.8-3.1.1-3.6 3.5-.8z" fill="#c7e0c6" />
          <path d="m8.7 12.2 2.1 2.2 4.6-5" />
        </Svg>
      );
    case 'lock':
      return (
        <Svg>
          <path d="M7.5 11V8a4.5 4.5 0 1 1 9 0v3" strokeWidth="2.2" />
          <rect x="5" y="10" width="14" height="11" rx="4" fill="#ded8ef" />
          <path d="M12 14.5v2" strokeWidth="2.1" />
        </Svg>
      );
    case 'bird':
      return (
        <Svg>
          <path d="M3 13q4-2 7-8 2-3 4 0 3 6 7 8 2 3-2 4H5q-4-1-2-4z" fill="#f4d9a2" />
          <path d="M4 14q8 3 16 0m-8-8-5 7m5-7 5 7" stroke="#a38266" />
          <path d="M8 17q1 4 4 4 3 0 4-4" fill="#badbcc" />
        </Svg>
      );
    case 'chart':
      return (
        <Svg>
          <path d="M4 19.5h16" />
          <rect x="5.5" y="12.5" width="3.2" height="7" rx="1" fill="#ded8ef" />
          <rect x="10.4" y="8" width="3.2" height="11.5" rx="1" fill="#bfdecd" />
          <rect x="15.3" y="4.5" width="3.2" height="15" rx="1" fill="#f6dfaa" />
        </Svg>
      );
    case 'sliders':
      return (
        <Svg>
          <path d="M4 7.5h16M4 12h16M4 16.5h16" />
          <circle cx="9" cy="7.5" r="2.2" fill="#bfdecd" />
          <circle cx="15" cy="12" r="2.2" fill="#f6dfaa" />
          <circle cx="10.5" cy="16.5" r="2.2" fill="#ded8ef" />
        </Svg>
      );
    case 'jobs':
      return (
        <Svg>
          <rect x="4" y="4.5" width="16" height="6" rx="2" fill="#d1eaea" />
          <rect x="4" y="13.5" width="16" height="6" rx="2" fill="#f6dfaa" />
          <circle cx="8" cy="7.5" r="1.2" fill="#245e48" stroke="none" />
          <circle cx="8" cy="16.5" r="1.2" fill="#805014" stroke="none" />
          <path d="M11.5 7.5h5M11.5 16.5h5" />
        </Svg>
      );
    case 'audio':
      return (
        <Svg>
          <path d="M4.5 9.5h3l4.5-3.8v12.6L7.5 14.5h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" fill="#d1eaea" />
          <path d="M15.6 9.3a4 4 0 0 1 0 5.4M18.3 6.8a7.4 7.4 0 0 1 0 10.4" />
        </Svg>
      );
  }
}

/** Sổ hồ sơ ở khung đầu trang (trang trí). */
export function CardBookProp() {
  return (
    <svg viewBox="0 0 100 82" aria-hidden="true" focusable="false" fill="none" stroke="#68545f">
      <path d="M20 14h58q6 0 6 6v45q0 6-6 6H20q-5 0-5-6V20q0-6 5-6z" fill="#dfd4eb" strokeWidth="2.5" />
      <path d="M25 16v53M36 56h33M36 60h23" stroke="#9a87a9" strokeWidth="2" />
      <path d="M42 31H69v16H42z" fill="#fff6db" strokeWidth="2" />
      <path d="M15 25h8m-8 10h8m-8 10h8m-8 10h8" strokeWidth="2.5" />
    </svg>
  );
}

/**
 * Hộp thoại chi tiết phiếu (như `#ops-case` trong prototype): showModal ⇒ nền mờ, Esc đóng, trả focus về nút đã mở.
 * Đóng bằng nút × hoặc Esc ⇒ `onClose`. Môi trường không có showModal (jsdom) dùng thuộc tính `open`.
 */
export function CaseDialog({ open, onClose, children, closeLabel, labelledBy, className, closeDisabled = false }: {
  open: boolean; onClose: () => void; children: ReactNode; closeLabel?: string; labelledBy?: string; className?: string; closeDisabled?: boolean;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
    }
  }, [open]);
  // Như Esc: để trình duyệt trả focus trước khi onClose gỡ hộp thoại xem trước.
  function dismiss() {
    if (closeDisabled) return;
    const dialog = ref.current;
    if (typeof dialog?.close === 'function') dialog.close();
    else onClose();
  }
  return (
    <dialog
      ref={ref}
      className={className ? `ops-case ${className}` : 'ops-case'}
      aria-label={labelledBy ? undefined : t('closeCase')}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onCancel={(event) => {
        if (closeDisabled) event.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      {open ? (
        <div className="ops-case-inner">
          <button type="button" className="ops-close" aria-label={closeLabel ?? t('closeCase')} disabled={closeDisabled} onClick={dismiss}>
            ×
          </button>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}

/** Khung "Đăng nhập & xác thực" cho các màn chưa đăng nhập: rail + hero + thanh bước (như prototype). `step` 0..2. */
export function AccessFrame({ step, children }: { step: 0 | 1 | 2; children: ReactNode }) {
  const { t, toggle } = useI18n();
  const steps = [t('stepLogin'), t('stepTotp'), t('stepEnroll')];
  return (
    <div className="ops-wrap ops-access" data-enroll={step === 2 || undefined}>
      <aside className="ops-rail">
        <div className="ops-brand">
          <span aria-hidden="true"><img src="/cutit-logo.png" width={44} height={44} alt="" /></span>
          <div><b>Cu Tít</b><small>{t('railBrandSub')}</small></div>
        </div>
        <p className="ops-rail-caption">{t('railCaption')}</p>
        <div id="ops-nav">
          <p className="ops-nav-static" aria-hidden="true"><OpsGlyph name="lock" /><span>{t('accessTitle')}</span></p>
        </div>
        <div className="ops-rail-note">
          <button type="button" className="rail-btn" onClick={toggle} lang={t('langSwitch') === 'English' ? 'en' : 'vi'}>
            {t('langSwitch')}
          </button>
        </div>
      </aside>
      <main className="ops-main">
        <div className="ops-hero">
          <div className="ops-hero-copy">
            <p className="eyebrow"><span className="ops-lamp" aria-hidden="true" />{t('heroEyebrow')}</p>
            <h1>{t('accessTitle')}</h1>
            <p className="ops-description">{t('accessDesc')}</p>
          </div>
          <div className="ops-hero-illustration" aria-hidden="true"><CardBookProp /></div>
        </div>
        <section className="ops-panel ops-swap">
          <ol className="ops-steps" aria-label={t('accessSteps')}>
            {steps.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined}>{label}</li>
            ))}
          </ol>
          {children}
        </section>
      </main>
    </div>
  );
}

/** Nút "Sao chép" cho khóa thiết lập / mã dự phòng: clipboard API, nếu bị chặn thì báo để chép tay (văn bản vẫn chọn được). */
export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('ok');
    } catch {
      setState('fail');
    }
  };
  return (
    <span className="copy-wrap">
      <button type="button" className="copy-btn" onClick={() => void copy()} aria-label={label}>
        {t('copyBtn')}
      </button>
      <span role="status" className="small">{state === 'ok' ? t('copied') : state === 'fail' ? t('copyFailed') : ''}</span>
    </span>
  );
}
