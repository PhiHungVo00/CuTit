import { Fragment, useEffect, useState } from 'react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { AdminStats } from '@vietlearning/contracts/api/adminStats';
import { useI18n } from '../i18n.js';
import { errorText } from '../session.js';
import { statsText } from './statsMessages.js';

type StatsClient = Partial<Pick<AdminClient, 'stats'>>;
type Result = { data: AdminStats } | { error: unknown } | null;
type Row = [label: string, value: string];

function StatsBlock({ id, title, note, rows }: { id: string; title: string; note?: string; rows: Row[] }) {
  return (
    <section className="ops-block" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {note && <p className="muted small metrics-pad">{note}</p>}
      <dl className="ctx">
        {rows.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd className="metrics-num">{value}</dd>
          </Fragment>
        ))}
      </dl>
    </section>
  );
}

export function StatsSection({ client, refreshKey }: { client: StatsClient; refreshKey: number }) {
  const { lang, t } = useI18n();
  const [result, setResult] = useState<Result>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!client.stats) return;
    let current = true;
    void client.stats().then((data) => {
      if (current) setResult({ data });
    }, (error: unknown) => {
      if (!current) return;
      setResult(error instanceof AdminRequestError && error.status === 404 ? null : { error });
    });
    return () => { current = false; };
  }, [client, refreshKey, retry]);

  if (!client.stats || !result) return null;
  const copy = (key: Parameters<typeof statsText>[1], vars?: Record<string, string | number>) => statsText(lang, key, vars);
  if ('error' in result) return (
    <section className="ops-panel" aria-labelledby="admin-stats-heading">
      <header className="ops-panel-title"><h2 id="admin-stats-heading">{copy('title')}</h2></header>
      <p role="alert" className="error">
        {errorText(t, result.error)}{' '}
        <button type="button" className="linklike" onClick={() => setRetry((n) => n + 1)}>{t('retry')}</button>
      </p>
    </section>
  );

  const { placement, diligence, challenges, events, turn, storage, sessions, warnings } = result.data;
  const locale = lang === 'vi' ? 'vi-VN' : 'en-US';
  const fmt = (n: number, maximumFractionDigits = 0) => n.toLocaleString(locale, { maximumFractionDigits });
  const retained = copy('retained');
  const fmtBytes = (bytes: number) => bytes < 1024 ** 2 ? `${fmt(bytes)} B` : `${fmt(bytes / 1024 ** 2, 2)} MiB`;
  const fmtGb = (gb: number) => gb > 0 && gb < 0.001 ? `< ${fmt(0.001, 3)} GB` : `${fmt(gb, 3)} GB`;

  return (
    <section className="ops-panel" aria-labelledby="admin-stats-heading">
      <header className="ops-panel-title"><h2 id="admin-stats-heading">{copy('title')}</h2></header>
      <div className="metrics-grid">
        {warnings.length > 0 && <StatsBlock id="stats-warnings" title={copy('warnings')} rows={warnings.map((warning) => [
          copy(warning.metric),
          copy('warningValue', { used: fmt(warning.usedPct, 1), threshold: fmt(warning.thresholdPct, 2) })
        ])} />}
        <StatsBlock id="stats-placement" title={copy('placement')} note={retained} rows={[
          [copy('started'), fmt(placement.started)],
          [copy('completed'), fmt(placement.completed)],
          ...placement.levels.map((n, index): Row => [copy('level', { n: index + 1 }), fmt(n)]),
          [copy('unknownLevel'), fmt(placement.unknownLevel)]
        ]} />
        <StatsBlock id="stats-social" title={copy('social')} note={retained} rows={[
          [copy('pairInvited'), fmt(diligence.invited)],
          [copy('pairAccepted'), fmt(diligence.accepted)],
          [copy('completedRuns'), fmt(diligence.completedRuns)],
          [copy('challengeRounds'), fmt(challenges.rounds)],
          [copy('challengeCompleted'), fmt(challenges.completed)],
          [copy('challengeExpired'), fmt(challenges.expired)],
          [copy('eventRegistrations'), fmt(events.registrations)],
          [copy('eventCompleted'), fmt(events.completed)]
        ]} />
        <StatsBlock id="stats-turn" title={copy('turnTitle', { month: turn.month })} note={retained} rows={[
          [copy('relaySeconds'), fmt(turn.relaySeconds)],
          [copy('turnBudget'), `${fmtGb(turn.estimatedGb)} / ${fmtGb(turn.budgetGb)}`]
        ]} />
        <StatsBlock id="stats-storage" title={copy('storage')} rows={(['chat', 'feedback', 'content'] as const).map((key) => {
          const { usedBytes, limitBytes } = storage[key];
          return [copy(key), `${usedBytes === null ? copy('unavailable') : fmtBytes(usedBytes)} / ${fmtBytes(limitBytes)}`];
        })} />
        <StatsBlock id="stats-sessions" title={copy('sessions')} note={copy('sessionNote')} rows={[
          [copy('sessionTotal'), fmt(sessions.total)],
          ...(['unlinked', 'google', 'password', 'email'] as const).map((key): Row => [copy(key), fmt(sessions[key])])
        ]} />
      </div>
    </section>
  );
}
