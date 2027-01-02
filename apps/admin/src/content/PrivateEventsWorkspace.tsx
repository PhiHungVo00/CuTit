import { useMemo, useRef, useState } from 'react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { useI18n } from '../i18n.js';
import { errorText } from '../session.js';
import { PrivateEventsPage } from './PrivateEventsPage.js';
import { PrivateEventControls } from './PrivateEventControls.js';
import { privateEventControlsMessages } from './privateEventControlsMessages.js';
import { useContentRequest } from './useContentRequest.js';

export function PrivateEventsWorkspace({ client, canReview, isOwner = false }: { client: AdminClient; canReview: boolean; isOwner?: boolean }) {
  const { lang, t } = useI18n();
  const [scheduleVersion, setScheduleVersion] = useState(0);
  const [managementVersion, setManagementVersion] = useState(0);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const writing = useRef(false);
  const feed = useContentRequest(client.managedPrivateEvents, [client, managementVersion]);
  const scheduleClient = useMemo(() => ({
    privateEvents: client.privateEvents,
    async createPrivateEvent(...args: Parameters<AdminClient['createPrivateEvent']>) {
      const event = await client.createPrivateEvent(...args);
      setManagementVersion((n) => n + 1);
      return event;
    },
    async reviewPrivateEvent(...args: Parameters<AdminClient['reviewPrivateEvent']>) {
      const event = await client.reviewPrivateEvent(...args);
      setManagementVersion((n) => n + 1);
      return event;
    }
  }), [client]);

  async function run(change: () => Promise<unknown>) {
    if (writing.current) return;
    writing.current = true;
    setWorking(true);
    setError('');
    try {
      await change();
      setScheduleVersion((n) => n + 1);
      feed.retry();
    } catch (err) {
      setError(errorText(t, err));
      if (err instanceof AdminRequestError && [403, 404, 409].includes(err.status ?? 0)) feed.retry();
    } finally {
      writing.current = false;
      setWorking(false);
    }
  }

  const copy = privateEventControlsMessages[lang];
  const managed = feed.data?.events.filter((event) =>
    ((event.mine || isOwner) && event.state === 'draft') || (canReview && !event.mine && event.state === 'pending') ||
    ['scheduled', 'live', 'finalized', 'cancelled'].includes(event.state)
  );
  const unavailable = feed.error instanceof AdminRequestError && feed.error.status === 404;
  return <>
    <PrivateEventsPage key={scheduleVersion} client={scheduleClient} canReview={canReview} />
    {!unavailable && (Boolean(managed?.length) || Boolean(feed.error) || error) && (
      <section className="ops-panel private-event-management" aria-labelledby="private-event-management">
        <div className="ops-panel-title"><h2 id="private-event-management">{copy.management}</h2></div>
        {error && <p role="alert">{error}</p>}
        {Boolean(feed.error) && <p role="alert">
          {errorText(t, feed.error)}{' '}
          <button className="linklike" type="button" onClick={feed.retry}>{t('retry')}</button>
        </p>}
        {managed?.map((event) => (
          <article key={event.id} className="private-event-managed-item">
            <h3>{event.title}</h3>
            <PrivateEventControls event={event} canReview={canReview} isOwner={isOwner} client={client} working={working} run={run} />
          </article>
        ))}
      </section>
    )}
  </>;
}
