import { useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { useI18n } from '../i18n.js';
import { AccessFrame } from '../ops.js';
import { errorText } from '../session.js';
import { TotpPage } from './TotpPage.js';
import { EnrollPage } from './EnrollPage.js';

type Step = { t: 'creds' } | { t: 'totp'; ticket: string } | { t: 'enroll'; ticket: string };

/**
 * Luồng đăng nhập: mật khẩu → (đã có mã 6 số) màn mã 6 số | (lần đầu) màn mã mời → QR → mã dự phòng.
 * Access token do client giữ trong bộ nhớ; ở đây KHÔNG lưu gì xuống trình duyệt.
 */
export function LoginPage({ client, notice, onDone, embedded = false, titleId = 'login-h' }: {
  client: AdminClient; notice?: string; onDone: () => void; embedded?: boolean; titleId?: string;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState<Step>({ t: 'creds' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  if (step.t === 'totp') {
    const content = <TotpPage client={client} ticket={step.ticket} onDone={onDone} onRestart={(msg) => (setError(msg), setStep({ t: 'creds' }))} />;
    return embedded ? content : <AccessFrame step={1}>{content}</AccessFrame>;
  }
  if (step.t === 'enroll') {
    const content = <EnrollPage client={client} ticket={step.ticket} onDone={onDone} onRestart={(msg) => (setError(msg), setStep({ t: 'creds' }))} />;
    return embedded ? content : <AccessFrame step={2}>{content}</AccessFrame>;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await client.login(username.trim(), password);
      setPassword('');
      setStep({ t: r.next, ticket: r.ticket });
    } catch (err) {
      setError(errorText(t, err, 'login'));
    } finally {
      setBusy(false);
    }
  }

  const card = (
    <section className="ops-access-card" aria-labelledby={titleId}>
      <h2 id={titleId}>{t('loginTitle')}</h2>
      {notice && !error ? <p role="status" className="notice">{notice}</p> : null}
      <form onSubmit={submit} noValidate>
        <label>
          {t('username')}
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required />
        </label>
        <label>
          {t('password')}
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {error ? <p role="alert" className="error">{error}</p> : null}
        <Button type="submit" size="lg" busy={busy} disabled={!username.trim() || !password}>
          {t('loginBtn')}
        </Button>
      </form>
    </section>
  );
  return embedded ? card : <AccessFrame step={0}>{card}</AccessFrame>;
}
