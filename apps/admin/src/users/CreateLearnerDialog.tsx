import { useRef, useState, type FormEvent } from 'react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { PASSWORD_MAX, PASSWORD_MIN, USERNAME_MAX, USERNAME_MIN } from '@vietlearning/contracts/api';
import { Button } from '@vietlearning/ui';
import { useI18n } from '../i18n.js';
import { CaseDialog } from '../ops.js';
import { errorText } from '../session.js';

export function CreateLearnerDialog({ client, onClose, onCreated }: {
  client: AdminClient;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [backupCode, setBackupCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await client.createUser(username, password);
      setPassword('');
      setBackupCode(result.backupCode);
      onCreated();
    } catch (err) {
      const code = err instanceof AdminRequestError ? err.code : undefined;
      setError(code === 'username_taken' ? t('userUsernameTaken') : code === 'weak_password' ? t('userWeakPassword') : errorText(t, err));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <CaseDialog open closeDisabled={busy} labelledBy="learner-create-h" onClose={onClose}>
      <h2 id="learner-create-h">{t('userCreate')}</h2>
      {backupCode ? (
        <div role="status">
          <p>{t('userCreated')}</p>
          <p>{t('userNewBackup')} <code>{backupCode}</code></p>
          <p>{t('userBackupHint')}</p>
        </div>
      ) : (
        <form className="users-confirm" onSubmit={(event) => void submit(event)}>
          <label>
            {t('userFieldUsername')}
            <input autoComplete="off" required minLength={USERNAME_MIN} maxLength={USERNAME_MAX}
              value={username} disabled={busy} onChange={(event) => setUsername(event.target.value)} />
          </label>
          <label>
            {t('userNewPassword')}
            <input type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX}
              value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error ? <p role="alert" className="error">{error}</p> : null}
          <p className="row gap">
            <Button type="submit" disabled={busy}>{t('userCreate')}</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>{t('userCancelBtn')}</Button>
          </p>
        </form>
      )}
    </CaseDialog>
  );
}
