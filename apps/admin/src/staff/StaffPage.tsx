import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminStaffClient } from '@vietlearning/api-client/admin-staff';
import { PASSWORD_MAX, StaffRoleSchema, USERNAME_MAX } from '@vietlearning/contracts/api';
import {
  ADMIN_STAFF_PASSWORD_MIN, AdminStaffCreateSchema, AdminStaffDeleteSchema, AdminStaffUpdateSchema,
  type AdminStaffAccount, type AdminStaffUpdate
} from '@vietlearning/contracts/api/admin-staff';
import { useI18n } from '../i18n.js';
import { CaseDialog } from '../ops.js';
import { staffCopy, staffError } from './copy.js';
import './staff.css';

type Mode = { kind: 'create' } | { kind: 'manage'; account: AdminStaffAccount };
type Credentials = { temporaryPassword?: string; inviteCode: string };
type Action = AdminStaffUpdate['action'];

function actionsFor(account: AdminStaffAccount): Action[] {
  const actions: Action[] = [];
  const otherOwner = !account.isSelf && account.roles.includes('owner');
  if (account.roles.length < StaffRoleSchema.options.length) actions.push('grant');
  if (account.roles.some((role) => !account.isSelf || role !== 'owner')) actions.push('revoke');
  if (account.disabled) actions.push('enable');
  else if (!account.isSelf) actions.push('disable');
  actions.push('unlock');
  if (!otherOwner) actions.push('set-password');
  if (!account.isSelf && !otherOwner) actions.push('reset-totp');
  return actions;
}

export function StaffPage({ client }: { client: AdminStaffClient }) {
  const { lang } = useI18n();
  const copy = staffCopy(lang);
  const formTitleId = useId();
  const codeHintId = useId();
  const deleteTitleId = useId();
  const deleteCodeHintId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const sequence = useRef(0);
  const writing = useRef(false);
  const [items, setItems] = useState<AdminStaffAccount[]>();
  const [loadFailure, setLoadFailure] = useState<{ error: unknown }>();
  const [mode, setMode] = useState<Mode>();
  const [action, setAction] = useState<Action | ''>('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [deleteTarget, setDeleteTarget] = useState<AdminStaffAccount>();
  const [deleteFailure, setDeleteFailure] = useState<{ error: unknown }>();
  const [notice, setNotice] = useState<'success' | 'noChange' | 'deleted'>();
  const [credentials, setCredentials] = useState<Credentials>();

  const load = useCallback(async () => {
    const request = ++sequence.current;
    setLoadFailure(undefined);
    try {
      const result = await client.list();
      if (request === sequence.current) setItems(result.items);
    } catch (error) {
      if (request === sequence.current) setLoadFailure({ error });
    }
  }, [client]);

  useEffect(() => {
    void load();
    return () => { sequence.current += 1; };
  }, [load]);
  useEffect(() => { heading.current?.focus(); }, [mode, credentials]);

  function open(next: Mode) {
    setAction('');
    setFailure(undefined);
    setNotice(undefined);
    setMode(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mode || writing.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const code = data.get('code');
    const password = data.get('password');
    for (const name of ['code', 'password']) {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLInputElement) field.value = '';
    }
    setFailure(undefined);
    writing.current = true;
    setBusy(true);
    try {
      if (mode.kind === 'create') {
        const request = AdminStaffCreateSchema.safeParse({
          username: data.get('staffLogin'), email: data.get('email') || undefined, role: data.get('role'), code
        });
        if (!request.success) throw { code: 'invalid_request' };
        const { temporaryPassword, inviteCode } = await client.create(request.data);
        setCredentials({ temporaryPassword, inviteCode });
      } else {
        const values = action === 'grant' || action === 'revoke' ? { role: data.get('role') }
          : action === 'set-password' ? { password } : {};
        const request = AdminStaffUpdateSchema.safeParse({ action, code, ...values });
        if (!request.success) throw { code: 'invalid_request' };
        const { inviteCode, changed } = await client.update(mode.account.id, request.data);
        if (inviteCode) setCredentials({ inviteCode });
        else setNotice(changed ? 'success' : 'noChange');
      }
      setMode(undefined);
      // Nạp lại sau khi đã hiện mã mời để lỗi tải danh sách không làm mất thông tin vừa tạo.
      void load();
    } catch (error) {
      // Chỉ giữ mã lỗi để render. Không giữ đối tượng lỗi có thể kèm dữ liệu request.
      setFailure({ error: typeof error === 'object' && error && 'code' in error ? { code: error.code } : null });
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  async function submitDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deleteTarget || !client.remove || writing.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const code = data.get('deleteCode');
    const field = form.elements.namedItem('deleteCode');
    if (field instanceof HTMLInputElement) field.value = '';
    setDeleteFailure(undefined);
    writing.current = true;
    setBusy(true);
    try {
      const request = AdminStaffDeleteSchema.safeParse({ code });
      if (!request.success) throw { code: 'invalid_request' };
      await client.remove(deleteTarget.id, request.data);
      setDeleteTarget(undefined);
      setNotice('deleted');
      void load();
    } catch (error) {
      setDeleteFailure({ error: typeof error === 'object' && error && 'code' in error ? { code: error.code } : null });
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  if (credentials) {
    return (
      <section className="card staff-panel" aria-labelledby={formTitleId}>
        <h2 ref={heading} id={formTitleId} tabIndex={-1}>{copy.credentials}</h2>
        <p>{copy.once}</p>
        <dl className="staff-secrets">
          {credentials.temporaryPassword && <><dt>{copy.temporaryPassword}</dt><dd><code>{credentials.temporaryPassword}</code></dd></>}
          <dt>{copy.invite}</dt><dd><code>{credentials.inviteCode}</code></dd>
        </dl>
        <Button type="button" onClick={() => { setCredentials(undefined); setNotice('success'); }}>{copy.closeSecrets}</Button>
      </section>
    );
  }

  if (mode) {
    const account = mode.kind === 'manage' ? mode.account : undefined;
    const roles = !account ? StaffRoleSchema.options : StaffRoleSchema.options.filter((role) =>
      action === 'grant' ? !account.roles.includes(role) : account.roles.includes(role) && (!account.isSelf || role !== 'owner')
    );
    return (
      <section className="card staff-panel" aria-labelledby={formTitleId}>
        <h2 ref={heading} id={formTitleId} tabIndex={-1}>{account?.username ?? copy.add}</h2>
        <form onSubmit={(event) => void submit(event)} autoComplete="off">
          <fieldset disabled={busy} className="staff-fields">
            {!account ? (
              <>
                <label>{copy.username}<input name="staffLogin" autoComplete="off" maxLength={USERNAME_MAX} required /></label>
                <label>{copy.email}<input name="email" type="email" maxLength={254} /></label>
              </>
            ) : (
              <label>{copy.action}
                <select name="action" value={action} onChange={(event) => setAction(event.target.value as Action | '')} required>
                  <option value="" disabled>{copy.choose}</option>
                  {actionsFor(account).map((value) => <option key={value} value={value}>{copy[value]}</option>)}
                </select>
              </label>
            )}
            {(!account || action === 'grant' || action === 'revoke') && (
              <label key={action}>{copy.role}
                <select name="role" defaultValue={account ? roles[0] : 'support'} required>
                  {roles.map((role) => <option key={role} value={role}>{copy[role]}</option>)}
                </select>
              </label>
            )}
            {action === 'set-password' && (
              <label>{copy.password}
                <input name="password" type="password" autoComplete="new-password" minLength={ADMIN_STAFF_PASSWORD_MIN} maxLength={PASSWORD_MAX} required />
                <span className="muted small">{copy.passwordHint}</span>
              </label>
            )}
            <label>{copy.code}
              {/* The add form must be recognizable as a one-time code prompt, not a login form. */}
              <input
                name="code"
                type={account ? 'password' : 'text'}
                autoComplete={account ? undefined : 'one-time-code'}
                className={account ? undefined : 'staff-one-time-code'}
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                aria-describedby={codeHintId}
                required
              />
              <span className="muted small" id={codeHintId}>{copy.codeHint}</span>
            </label>
            {failure && <p role="alert" className="error">{staffError(copy, failure.error, 'saveError')}</p>}
            <div className="row gap">
              <Button type="submit" disabled={Boolean(account && !action)}>{busy ? copy.saving : copy.save}</Button>
              <Button type="button" variant="secondary" onClick={() => setMode(undefined)}>{copy.cancel}</Button>
            </div>
          </fieldset>
        </form>
      </section>
    );
  }

  return (
    <section aria-label={copy.nav} className="card staff-panel">
      <div className="row between">
        {notice && <p role="status">{copy[notice]}</p>}
        <Button type="button" data-admin-guide="staff-add" onClick={() => open({ kind: 'create' })}>{copy.add}</Button>
      </div>
      {loadFailure ? (
        <div>
          <p role="alert" className="error">{staffError(copy, loadFailure.error, 'loadError')}</p>
          <Button type="button" variant="secondary" onClick={() => void load()}>{copy.retry}</Button>
        </div>
      ) : !items ? <p role="status">{copy.loading}</p> : items.length === 0 ? <p>{copy.noStaff}</p> : null}
      {items && items.length > 0 && (
        <ul className="staff-list">
          {items.map((account) => {
            const canDelete = Boolean(client.remove) && !account.isSelf && !account.roles.includes('owner');
            return (
              <li className="row between staff-member" key={account.id}>
                <div>
                  <strong>{account.username}</strong>{account.isSelf && <span className="muted"> · {copy.self}</span>}
                  {account.email && <div>{account.email}</div>}
                  <div>{account.roles.map((role) => copy[role]).join(', ') || copy.noRoles}</div>
                  <div className="muted small">{copy[account.disabled ? 'disabled' : 'active']} · {copy[account.totpConfirmed ? 'totpOn' : 'totpOff']}</div>
                </div>
                <div className="row gap">
                  <Button type="button" variant="secondary" aria-label={`${copy.manage} ${account.username}`} onClick={() => open({ kind: 'manage', account })}>
                    {copy.manage}
                  </Button>
                  {canDelete && (
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={`${copy.delete} ${account.username}`}
                      onClick={() => { setDeleteFailure(undefined); setDeleteTarget(account); }}
                    >
                      {copy.delete}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <CaseDialog open={Boolean(deleteTarget)} labelledBy={deleteTitleId} closeLabel={copy.cancel} closeDisabled={busy} onClose={() => setDeleteTarget(undefined)} className="release-confirm">
        {deleteTarget && (
          <form onSubmit={(event) => void submitDelete(event)} autoComplete="off">
            <fieldset disabled={busy} className="staff-fields">
              <h3 id={deleteTitleId}>{copy.deleteTitle}</h3>
              <p><strong>{deleteTarget.username}</strong></p>
              <p className="muted">{copy.deleteHint}</p>
              <label>{copy.code}
                <input
                  name="deleteCode"
                  type="text"
                  autoComplete="one-time-code"
                  className="staff-one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  aria-describedby={deleteCodeHintId}
                  required
                />
                <span className="muted small" id={deleteCodeHintId}>{copy.codeHint}</span>
              </label>
              {deleteFailure && <p role="alert" className="error">{staffError(copy, deleteFailure.error, 'saveError')}</p>}
              <div className="row gap">
                <Button type="button" variant="secondary" onClick={() => setDeleteTarget(undefined)}>{copy.cancel}</Button>
                <Button type="submit" variant="danger" busy={busy}>{copy.deleteConfirm}</Button>
              </div>
            </fieldset>
          </form>
        )}
      </CaseDialog>
    </section>
  );
}
