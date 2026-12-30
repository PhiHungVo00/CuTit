import { useState } from 'react';
import { DisplayNameSchema, HandleSchema } from '@vietlearning/contracts/api';
import type { SocialClient } from '../client/types';
import { errCode } from '../client/errors';
import { useT } from '../i18n';
import { ScreenFrame, card, input, primaryBtn } from '../ui';

const stripAt = (s: string) => s.trim().replace(/^@/, '');
export const normalizeHandle = (s: string) => stripAt(s).toLowerCase();
export const isValidHandle = (h: string) => HandleSchema.safeParse(h).success;

export function HandleSetup({ client, suggested, needsHandle, needsDisplayName, onDone, back }: {
  client: SocialClient;
  suggested: string | null;
  needsHandle: boolean;
  needsDisplayName: boolean;
  onDone: () => void;
  back: string;
}) {
  const t = useT();
  const [askName, setAskName] = useState(needsDisplayName);
  const [name, setName] = useState('');
  const [value, setValue] = useState(suggested ?? '');
  const [busy, setBusy] = useState(false);
  const [nameErr, setNameErr] = useState<'badName' | 'nameRequired' | 'other' | null>(null);
  const [handleErr, setHandleErr] = useState<'bad' | 'handle_taken' | 'handle_cooldown' | 'other' | null>(null);

  const save = async () => {
    if (busy) return;
    const displayName = askName ? DisplayNameSchema.safeParse(name) : null;
    const handle = needsHandle ? HandleSchema.safeParse(stripAt(value)) : null;
    setNameErr(displayName?.success === false ? 'badName' : null);
    setHandleErr(handle?.success === false ? 'bad' : null);
    if (displayName?.success === false || handle?.success === false) return;

    setBusy(true);
    let savingName = displayName !== null;
    try {
      if (displayName) {
        await client.rest.setDisplayName(displayName.data);
        setAskName(false);
        savingName = false;
      }
      if (handle) await client.rest.setHandle(handle.data);
      onDone();
    } catch (e) {
      const c = errCode(e);
      if (savingName) setNameErr('other');
      else if (c === 'display_name_required') {
        setAskName(true);
        setNameErr('nameRequired');
      } else setHandleErr(c === 'handle_taken' || c === 'handle_cooldown' ? c : 'other');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenFrame title={t('handle.title')} back={back}>
      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {askName && (
          <div className="stack">
            <label htmlFor="friend-display-name" className="lbl">{t('handle.displayName')}</label>
            <input id="friend-display-name" className={input} value={name} disabled={busy}
              aria-invalid={nameErr !== null} aria-describedby={nameErr ? 'friend-display-name-error' : undefined}
              onChange={(e) => { setName(e.target.value); setNameErr(null); }} />
            {nameErr && <p id="friend-display-name-error" role="alert" className="msg error">{t(`handle.err.${nameErr}`)}</p>}
          </div>
        )}
        {needsHandle && (
          <div className="stack">
            <label htmlFor="handle" className="lbl">{t('handle.label')}</label>
            <p className="note">{t('handle.intro')}</p>
            <input id="handle" className={input} value={value} disabled={busy} autoCapitalize="none" autoCorrect="off" spellCheck={false}
              aria-invalid={handleErr !== null} aria-describedby={handleErr ? 'handle-hint handle-error' : 'handle-hint'}
              onChange={(e) => { setValue(e.target.value); setHandleErr(null); }} />
            <p id="handle-hint" className="note">{t('handle.hint')}</p>
            {handleErr && <p id="handle-error" role="alert" className="msg error">{t(`handle.err.${handleErr}`)}</p>}
          </div>
        )}
        <button type="submit" className={primaryBtn} disabled={busy}>
          {t('handle.save')}
        </button>
      </form>
    </ScreenFrame>
  );
}
