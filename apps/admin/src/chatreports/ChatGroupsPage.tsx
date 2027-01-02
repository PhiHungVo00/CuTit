import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { CHAT_LIMITS } from '@vietlearning/contracts/api';
import { Button } from '@vietlearning/ui';
import { useI18n } from '../i18n.js';
import { CaseDialog } from '../ops.js';
import { errorText } from '../session.js';

type Group = Awaited<ReturnType<AdminClient['chatGroups']>>['items'][number];
type GroupAction = { kind: 'rename' | 'delete'; group: Group };

export function ChatGroupsPage({ client }: { client: AdminClient }) {
  const { t } = useI18n();
  const [groups, setGroups] = useState<Group[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [action, setAction] = useState<GroupAction | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const request = useRef(0);

  const load = useCallback(async (cursor?: string) => {
    const version = ++request.current;
    setLoading(true);
    setError(undefined);
    try {
      const page = await client.chatGroups({ cursor });
      if (request.current !== version) return;
      setGroups((current) => cursor ? [...current, ...page.items] : page.items);
      setNextCursor(page.nextCursor);
    } catch (e) {
      if (request.current === version) setError(e);
    } finally {
      if (request.current === version) setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
    return () => { request.current++; };
  }, [load]);

  function onChanged(id: string, name: string | null) {
    setGroups((current) => name === null ? current.filter((group) => group.id !== id)
      : current.map((group) => group.id === id ? { ...group, title: name } : group));
    setAction(null);
  }

  return (
    <section className="card" aria-labelledby="chat-groups-title">
      <h2 id="chat-groups-title">{t('navTabChatGroups')}</h2>
      {loading ? <p role="status" className="muted">{t('loading')}</p> : null}
      {error ? <p role="alert" className="error">{errorText(t, error)}</p> : null}
      {!groups.length && !loading && !error && !nextCursor ? (
        <div className="content-empty">
          <p><strong>{t('chatGroupsEmpty')}</strong></p>
          <p className="muted">{t('chatGroupsEmptyHint')}</p>
          <Button variant="secondary" onClick={() => void load()}>{t('refreshList')}</Button>
        </div>
      ) : null}
      <ul className="timeline">
        {groups.map((group) => (
          <li key={group.id} className="row between">
            <div>
              <strong>{group.title ?? t('chatGroupNoTitle')}</strong>
              <p className="muted small">{t('chatGroupMembers', { n: group.memberCount })}</p>
            </div>
            <div className="row gap">
              <Button variant="secondary" onClick={() => setAction({ kind: 'rename', group })}>{t('chatGroupRename')}</Button>
              <Button variant="secondary" onClick={() => setAction({ kind: 'delete', group })}>{t('chatGroupDelete')}</Button>
            </div>
          </li>
        ))}
      </ul>
      {!loading && (nextCursor || error) ? (
        <Button variant="secondary" onClick={() => void load(nextCursor ?? undefined)}>{t(error ? 'retry' : 'loadMore')}</Button>
      ) : null}
      {action ? <GroupActionDialog client={client} action={action} close={() => setAction(null)} onChanged={onChanged} /> : null}
    </section>
  );
}

function GroupActionDialog({ client, action, close, onChanged }: {
  client: AdminClient;
  action: GroupAction;
  close(): void;
  onChanged(id: string, name: string | null): void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const [name, setName] = useState(action.group.title ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const deleting = action.kind === 'delete';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      if (deleting) await client.chatDeleteGroup(action.group.id);
      else await client.chatRenameGroup(action.group.id, { title: name.trim() });
      onChanged(action.group.id, deleting ? null : name.trim());
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }

  return (
    <CaseDialog open labelledBy={titleId} onClose={close} closeDisabled={busy} className="release-confirm">
      <h2 id={titleId}>{t(deleting ? 'chatGroupDeleteTitle' : 'chatGroupRename')}</h2>
      <form onSubmit={(event) => void submit(event)}>
        {deleting ? <p>{t('chatGroupDeleteBody', { title: action.group.title ?? t('chatGroupNoTitle') })}</p> : (
          <label>
            {t('chatGroupName')}
            <input value={name} maxLength={CHAT_LIMITS.groupTitleMax} required disabled={busy} onChange={(event) => setName(event.target.value)} />
          </label>
        )}
        {error ? <p role="alert" className="error">{errorText(t, error)}</p> : null}
        <div className="row gap content-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>{t('chatModerationCancel')}</Button>
          <Button type="submit" variant={deleting ? 'danger' : undefined} busy={busy} disabled={!deleting && !name.trim()}>
            {t(deleting ? 'chatGroupDelete' : 'chatGroupSave')}
          </Button>
        </div>
      </form>
    </CaseDialog>
  );
}
