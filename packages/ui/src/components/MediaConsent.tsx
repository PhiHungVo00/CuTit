import { forwardRef, type ReactNode } from 'react';
import { Button } from './Button.js';
import { Icon } from '../icons/Icon.js';

export interface MediaConsentProps {
  titleId: string;
  copy: { title: string; summary: string; details: string; cancel: string; agree: string };
  text: string;
  privacyLink: ReactNode;
  lockIcon?: boolean;
  onAgree: () => void;
  onCancel: () => void;
}

export const MediaConsent = forwardRef<HTMLDivElement, MediaConsentProps>(function MediaConsent(
  { titleId, copy, text, privacyLink, lockIcon, onAgree, onCancel }, ref
) {
  return (
    <div ref={ref} tabIndex={ref ? -1 : undefined} role="dialog" aria-labelledby={titleId} className="flex flex-col gap-2 rounded-xl border border-line-strong bg-surface-2 p-3">
      <p id={titleId} className="m-0 flex items-center gap-2 text-[15px] font-bold text-ink">
        {lockIcon && <Icon name="khoa" size={18} />}
        {copy.title}
      </p>
      <p className="m-0 text-sm text-ink-soft">{copy.summary}</p>
      <details className="text-sm text-ink-soft">
        <summary className="flex min-h-11 cursor-pointer items-center font-bold text-ink">{copy.details} <span aria-hidden="true">▾</span></summary>
        <p className="m-0 pb-2">{text}</p>
      </details>
      {privacyLink}
      <div className="sticky bottom-0 grid grid-cols-2 gap-2 bg-surface-2 pb-1 pt-2">
        <Button variant="secondary" onClick={onCancel}>{copy.cancel}</Button>
        <Button onClick={onAgree}>{copy.agree}</Button>
      </div>
    </div>
  );
});
