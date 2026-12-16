import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { useT } from '../i18n';
import { ScreenFrame, card, input, linkBtn, Notice, primaryBtn } from '../ui';

/** Luật handle (bản rút gọn của HandleSchema ở contracts; Gateway kiểm lại): 3–24, a-z 0-9 . _, không đầu/cuối '.', không '..' */
export const normalizeHandle = (s: string) => s.trim().replace(/^@/, '').toLowerCase();
export const isValidHandle = (h: string) => /^[a-z0-9._]{3,24}$/.test(h) && !h.startsWith('.') && !h.endsWith('.') && !h.includes('..');

export function HandleSetup({ client, suggested, onDone, back = '/ho-so' }: { client: SocialClient; suggested: string | null; onDone: () => void; back?: string }) {
  const t = useT();
  const [value, setValue] = useState(suggested ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<'bad' | 'display_name_required' | 'handle_taken' | 'handle_cooldown' | 'other' | null>(null);

  const save = async () => {
    const h = normalizeHandle(value);
    if (!isValidHandle(h)) return setErr('bad');
    setBusy(true);
    setErr(null);
    try {
      await client.rest.setHandle(h);
      onDone();
    } catch (e) {
      setBusy(false);
      const c = errCode(e);
      setErr(c === 'display_name_required' || c === 'handle_taken' || c === 'handle_cooldown' ? c : 'other');
    }
  };

  return (
    <ScreenFrame title={t('handle.title')} back={back}>
      <p className="m-0 text-[15px] text-ink-soft">{t('handle.intro')}</p>
      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label htmlFor="handle" className="lbl">
          {t('handle.label')}
        </label>
        <input id="handle" className={input} value={value} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby="handle-hint" onChange={(e) => setValue(e.target.value)} />
        <p id="handle-hint" className="note">
          {t('handle.hint')}
        </p>
        {err && <Notice tone="error">{t(`handle.err.${err}`)}</Notice>}
        {err === 'display_name_required' && (
          <Link to="/ho-so/ten-hien-thi" state={{ returnTo: back === '/ban-be' ? '/tin-nhan' : '/ho-so' }} className={linkBtn}>{t('handle.openProfile')}</Link>
        )}
        <button type="submit" className={primaryBtn} disabled={busy || !value.trim()}>
          {t('handle.save')}
        </button>
      </form>
    </ScreenFrame>
  );
}
