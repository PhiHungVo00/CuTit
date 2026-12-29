import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button, CuTit } from '@vietlearning/ui';
import { updateMessages } from './updateI18n';

import '../shell/welcome.css';

const pane = { margin: 'auto', padding: 24, overscrollBehavior: 'contain' };

export const updateTap = { minHeight: 44, minWidth: 44 };

export function InstallPermission() {
  const t = updateMessages.useT();
  return <ol className="mt-2 text-ink-soft" style={{ listStyle: 'decimal', paddingInlineStart: 24, textAlign: 'start' }}><li>{t('apkAllowEnable')}</li><li>{t('apkAllowReturn')}</li></ol>;
}

export function UpdateProgress({ percent, label }: { percent: number; label: string }) {
  return <progress className="mt-2 w-full" role="progressbar" value={percent} max={100} aria-label={label} style={{ accentColor: 'var(--ct-accent)' }} />;
}

export function UpdateBusy({ label }: { label: string }) {
  return <div className="mt-2 h-2 w-full animate-pulse rounded-full bg-accent motion-reduce:animate-none" role="progressbar" aria-label={label} />;
}

export function UpdateAction({ label, run, secondary, disabled }: {
  label: string; run: () => unknown; secondary?: boolean; disabled?: boolean;
}) {
  return <Button variant={secondary ? 'ghost' : 'primary'} style={updateTap} disabled={disabled} onClick={() => void run()}>{label}</Button>;
}

export function UpdateDialog({ required = false, mood, stage, title, description, children, actions, dismiss }: {
  required?: boolean;
  /** Hộp báo tin xấu (tài khoản bị khóa) đổi tư thế Cu Tít */
  mood?: 'buon';
  stage: string;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  dismiss?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = required ? 'update-forced' : 'update-prompt';

  useLayoutEffect(() => {
    const dialog = ref.current!;
    const body = document.body.style;
    const overflow = body.overflow;
    dialog.showModal();
    body.overflow = 'hidden';
    if (document.documentElement.dataset.reducedMotion !== 'true' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      dialog.animate?.({ opacity: [0, 1], transform: ['scale(.97)', 'none'] }, 160);
    }
    return () => {
      body.overflow = overflow;
      dialog.close();
    };
  }, []);

  // Cùng một hộp đi qua tải/cài/xin quyền. Nêu tiêu đề mới nếu nút đang focus đã đổi.
  useLayoutEffect(() => {
    heading.current?.focus();
  }, [stage]);

  return (
    <dialog
      ref={ref}
      className="welcome-sheet update-dialog border border-line bg-canvas text-ink text-center"
      style={pane}
      role={required ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-body` : undefined}
      onCancel={(event) => {
        event.preventDefault(); // Esc và app:back qua integrations.ts đều dùng cùng đường cancel.
        dismiss?.();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled');
        const target = event.shiftKey ? buttons[buttons.length - 1] : buttons[0];
        const boundary = event.shiftKey ? buttons[0] : buttons[buttons.length - 1];
        if (!target || event.target === heading.current || event.target === boundary) {
          event.preventDefault();
          (target ?? heading.current)?.focus();
        }
      }}
    >
      <CuTit mood={mood ?? (required ? 'dong-vien' : 'chao')} size={56} animate={false} alt="" />
      <h2 id={`${id}-title`} ref={heading} tabIndex={-1} style={{ outline: 0 }}>{title}</h2>
      {description && <div id={`${id}-body`} className="mt-2 text-ink-soft">{description}</div>}
      {children}
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </dialog>
  );
}
