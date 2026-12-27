import { useState, type FormEvent } from 'react';
import {
  EventCancelSchema, EventDraftUpdateSchema, EventRejectSchema, type AdminEvent, type AdminEventCancelResult, type AdminManagedEvent,
  type EventCancel, type EventDraftUpdate, type EventReject
} from '@vietlearning/contracts/api/private-event';
import { Button } from '@vietlearning/ui';
import { useI18n } from '../i18n';
import { privateEventControlsMessages } from './privateEventControlsMessages';

export interface PrivateEventControlsClient {
  updatePrivateEventDraft(id: string, body: EventDraftUpdate): Promise<AdminEvent>;
  rejectPrivateEvent(id: string, body: EventReject): Promise<AdminEvent>;
  cancelPrivateEvent(id: string, body: EventCancel): Promise<AdminEventCancelResult>;
}

const DAY = 86_400_000;

function localInput(iso: string) {
  const date = new Date(iso);
  return new Date(+date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function readLocalDate(data: FormData, name: string, original: string) {
  const value = String(data.get(name));
  return new Date(value === localInput(original) ? original : value);
}

export function PrivateEventControls({ event, canReview, client, working, run }: {
  event: AdminManagedEvent;
  canReview: boolean;
  client: PrivateEventControlsClient;
  working: boolean;
  run: (change: () => Promise<unknown>) => Promise<void>;
}) {
  const { lang } = useI18n();
  const c = privateEventControlsMessages[lang];
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const canEdit = event.mine && event.state === 'draft';
  const canReject = !event.mine && canReview && event.state === 'pending';
  const canCancel = canReview && (event.state === 'scheduled' || event.state === 'live');

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (working) return;
    setError('');
    const data = new FormData(e.currentTarget);
    if (canEdit) {
      const start = readLocalDate(data, 'starts', event.startsAt);
      const end = readLocalDate(data, 'ends', event.endsAt);
      const now = Date.now();
      if (!(+start > now && end > start && +end - +start <= DAY && +end - now <= 7 * DAY)) {
        setError(c.invalidDraft);
        return;
      }
      const body = EventDraftUpdateSchema.safeParse({
        title: data.get('title'), startsAt: start.toISOString(), endsAt: end.toISOString()
      });
      if (!body.success) {
        setError(c.invalidDraft);
        return;
      }
      void run(async () => {
        await client.updatePrivateEventDraft(event.id, body.data);
        setOpen(false);
      });
    } else if (canReject) {
      const body = EventRejectSchema.safeParse({ reason: data.get('reason') });
      if (!body.success) {
        setError(c.invalidReason);
        return;
      }
      void run(async () => {
        await client.rejectPrivateEvent(event.id, body.data);
        setOpen(false);
      });
    } else if (canCancel) {
      const body = EventCancelSchema.safeParse({ reason: data.get('reason') });
      if (!body.success) {
        setError(c.invalidCancelReason);
        return;
      }
      void run(async () => {
        await client.cancelPrivateEvent(event.id, body.data);
        setOpen(false);
      });
    }
  }

  const { registered, completed } = event.participation;
  return <>
    {['scheduled', 'live', 'finalized', 'cancelled'].includes(event.state) &&
      <p className="muted">{c.registered} {registered.toLocaleString(lang)} · {c.completed} {completed.toLocaleString(lang)}</p>}
    {event.state === 'cancelled' && (
      <p className="muted">
        <strong>{c.cancelledNotice}</strong>
        {event.cancelledReason ? ` · ${event.cancelledReason}` : ''}
      </p>
    )}
    {event.rejectionReason && <p className="muted"><strong>{c.rejectionReason}</strong> · {event.rejectionReason}</p>}
    {(canEdit || canReject || canCancel) && (open ? <form onSubmit={submit}>
      <fieldset disabled={working} className="content-fieldset">
        <div className="content-fields">
          {canEdit ? <>
            <label>{c.title}<input name="title" defaultValue={event.title} required maxLength={60} /></label>
            <label>{c.starts}<input type="datetime-local" name="starts" defaultValue={localInput(event.startsAt)} required /></label>
            <label>{c.ends}<input type="datetime-local" name="ends" defaultValue={localInput(event.endsAt)} required /></label>
          </> : <label>{canCancel ? c.cancelReason : c.reason}<textarea name="reason" required maxLength={500} /></label>}
        </div>
        {canEdit && <p className="muted">{c.schedule}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="row gap content-actions">
          <Button type="submit" variant="secondary">{canEdit ? c.save : canCancel ? c.confirmCancelEvent : c.confirmReject}</Button>
          <Button type="button" variant="secondary" onClick={() => { setOpen(false); setError(''); }}>{c.cancel}</Button>
        </div>
      </fieldset>
    </form> : <div className="row gap content-actions">
      <Button type="button" variant="secondary" disabled={working} onClick={() => setOpen(true)}>
        {canEdit ? c.edit : canCancel ? c.cancelEvent : c.reject}
      </Button>
    </div>)}
  </>;
}
