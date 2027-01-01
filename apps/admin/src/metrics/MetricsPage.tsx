import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { AdminFeatureKey, AdminMetrics } from '@vietlearning/contracts/api';
import { useI18n, type T } from '../i18n.js';
import { OpsGlyph } from '../ops.js';
import { errorText } from '../session.js';
import { AppClientsSection } from './AppClientsSection.js';
import { StatsSection } from './StatsSection.js';
import { statsText } from './statsMessages.js';

type Health = 'healthy' | 'db_unavailable' | 'unsupported' | 'unavailable' | 'checking';

async function checkHealth(client: AdminClient): Promise<[Health, Health]> {
  try {
    const report = await client.healthProbe();
    return [report.gateway, report.database];
  } catch (error) {
    const status = error instanceof AdminRequestError && error.status === 404 ? 'unsupported' : 'unavailable';
    return [status, status];
  }
}

type I18nKey = Parameters<T>[0];

const CAP_KEYS: Record<string, I18nKey> = {
  llm: 'cap_llm',
  stt: 'cap_stt',
  tts: 'cap_tts',
  vision: 'cap_vision',
  turn: 'cap_turn',
  live: 'cap_live',
  live_session: 'cap_live_session',
  mail: 'cap_mail'
};

const FEATURE_KEYS: Record<AdminFeatureKey, I18nKey> = {
  chat: 'feat_chat',
  liveCall: 'feat_liveCall',
  privateEvents: 'feat_privateEvents',
  friendChallenges: 'feat_friendChallenges',
  diligence: 'feat_diligence',
  push: 'feat_push',
  tutor: 'feat_tutor',
  stt: 'feat_stt',
  tts: 'feat_tts',
  vision: 'feat_vision',
  aiImport: 'feat_aiImport',
  privateEventSharing: 'feat_privateEventSharing',
  tutorCards: 'feat_tutorCards',
  tutorQuiz: 'feat_tutorQuiz',
  tutorQuickReplies: 'feat_tutorQuickReplies',
  messagePush: 'feat_messagePush',
  callPush: 'feat_callPush',
  broadcastPush: 'feat_broadcastPush',
  friendCalls: 'feat_friendCalls',
  chatImages: 'feat_chatImages',
  chatVoice: 'feat_chatVoice',
  googleSignIn: 'feat_googleSignIn',
  liveVideo: 'feat_liveVideo',
  friendVoiceCalls: 'feat_friendVoiceCalls',
  friendVideoCalls: 'feat_friendVideoCalls',
  visionCamera: 'feat_visionCamera',
  visionChatImage: 'feat_visionChatImage',
  friendSuggestions: 'feat_friendSuggestions',
  friendSearch: 'feat_friendSearch',
  passwordRegistration: 'feat_passwordRegistration'
};

const capLabel = (t: T, capability: string) =>
  Object.prototype.hasOwnProperty.call(CAP_KEYS, capability) ? t(CAP_KEYS[capability]!) : capability;

const featureLabel = (t: T, key: string) =>
  Object.prototype.hasOwnProperty.call(FEATURE_KEYS, key) ? t(FEATURE_KEYS[key as AdminFeatureKey]) : key;

/** Số liệu vận hành (chỉ owner): chỉ số đếm gộp toàn ứng dụng, không có định danh hay nội dung riêng của người học. */
export function MetricsPage({ client }: { client: AdminClient }) {
  const { lang, t } = useI18n();
  const [data, setData] = useState<AdminMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<[Health, Health]>(['checking', 'checking']);
  const seq = useRef(0);
  // Đổi ngôn ngữ không gọi lại API
  const tRef = useRef(t);
  tRef.current = t;
  const langRef = useRef(lang);
  langRef.current = lang;

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    setError(null);
    if (typeof client.healthProbe === 'function') {
      setHealth(['checking', 'checking']);
      void checkHealth(client).then((probes) => {
        if (mine === seq.current) setHealth(probes);
      });
    }
    try {
      const r = await client.metrics();
      if (mine === seq.current) setData(r);
    } catch (e) {
      if (mine === seq.current) {
        setError(e instanceof AdminRequestError && e.status === 404 ? statsText(langRef.current, 'unsupported') : errorText(tRef.current, e));
      }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const fmt = (n: number) => n.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');
  const copy = (key: Parameters<typeof statsText>[1]) => statsText(lang, key);
  const fmtPct = (n: number) => n.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 });
  const fmtBytes = (bytes: number) => {
    if (bytes < 1024) return `${fmt(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 })} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 1 })} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { maximumFractionDigits: 2 })} GB`;
  };
  const row = (label: string, value: string) => (
    <>
      <dt>{label}</dt>
      <dd className="metrics-num">{value}</dd>
    </>
  );

  const kpis = data
    ? ([
        { kind: 'all', icon: 'users', label: t('metricsKpiUsers'), n: fmt(data.users.total) },
        { kind: 'done', icon: 'flame', label: t('metricsKpiActiveToday'), n: fmt(data.users.activeToday) },
        { kind: 'pending', icon: 'inbox', label: t('metricsKpiOpenFeedback'), n: fmt(data.openFeedback) }
      ] as const)
    : null;

  return (
    <>
      {kpis ? (
        <div className="ops-kpis">
          {kpis.map((k) => (
            <div className="ops-kpi" data-kind={k.kind} key={k.kind}>
              <span className="ops-kpi-icon"><OpsGlyph name={k.icon} /></span>
              <div><b>{k.n}</b><span>{k.label}</span></div>
            </div>
          ))}
        </div>
      ) : null}

      <section aria-labelledby="metrics-h" className="ops-panel">
        <header className="ops-panel-title">
          <div>
            <p className="eyebrow">{t('panelMetricsEyebrow')}</p>
            <h2 id="metrics-h">{t('metricsTitle')}</h2>
            {data ? (
              <p className="muted small">
                {t('metricsUpdatedAt', { time: new Date(data.generatedAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US') })}
              </p>
            ) : null}
          </div>
          <Button variant="secondary" disabled={loading} onClick={() => void load()}>{t('metricsRefresh')}</Button>
        </header>

        {error ? (
          <div role="alert" className="error">
            {error} <button type="button" className="linklike" onClick={() => void load()}>{t('retry')}</button>
          </div>
        ) : null}

        {loading ? <p role="status" className="muted">{t('loading')}</p> : null}

        {!loading && !error && !data ? <p className="muted">{t('metricsEmpty')}</p> : null}

        {typeof client.healthProbe === 'function' && (
          <section className="ops-block" aria-labelledby="metrics-health-h">
            <h3 id="metrics-health-h">{copy('health')}</h3>
            <dl className="ctx" aria-live="polite">
              {row(copy('appServer'), copy(health[0]))}
              {row(copy('database'), copy(health[1]))}
            </dl>
          </section>
        )}

        {data ? (
          <div className="metrics-grid">
            <section className="ops-block" aria-labelledby="metrics-users-h">
              <h3 id="metrics-users-h"><OpsGlyph name="users" />{t('metricsSectionUsers')}</h3>
              <dl className="ctx">
                {row(t('metricsUsersTotal'), fmt(data.users.total))}
                {row(t('metricsUsersGuests'), fmt(data.users.guests))}
                {row(t('metricsUsersNew7d'), fmt(data.users.new7d))}
                {row(t('metricsUsersActiveToday'), fmt(data.users.activeToday))}
                {row(t('metricsUsersActive7d'), fmt(data.users.active7d))}
                {row(t('metricsUsersLocked'), fmt(data.users.locked))}
                {row(t('metricsUsersPendingDeletion'), fmt(data.users.pendingDeletion))}
              </dl>
            </section>

            <section className="ops-block" aria-labelledby="metrics-social-h">
              <h3 id="metrics-social-h"><OpsGlyph name="chat" />{t('metricsSectionSocial')}</h3>
              <dl className="ctx">
                {row(t('metricsFriendships'), fmt(data.social.friendships))}
                {data.social.activeChatGroups !== undefined && row(t('metricsActiveChatGroups'), fmt(data.social.activeChatGroups))}
                {data.social.chatBlocks !== undefined && row(t('metricsChatBlocks'), fmt(data.social.chatBlocks))}
                {row(t('metricsMessages7d'), fmt(data.social.messages7d))}
                {data.messagesByKind7d && row(copy('directMessages'), fmt(data.messagesByKind7d.dm))}
                {data.messagesByKind7d && row(copy('groupMessages'), fmt(data.messagesByKind7d.group))}
                {row(t('metricsOpenChatReports'), fmt(data.social.openChatReports))}
                {row(t('metricsActiveRestrictions'), fmt(data.social.activeRestrictions))}
              </dl>
            </section>

            <section className="ops-block" aria-labelledby="metrics-calls-h">
              <h3 id="metrics-calls-h"><OpsGlyph name="history" />{t('metricsSectionCalls')}</h3>
              <dl className="ctx">
                {row(t('metricsCalls7d'), fmt(data.social.calls7d))}
                {row(t('metricsRelaySeconds7d'), t('metricsSeconds', { n: fmt(data.social.relaySeconds7d) }))}
              </dl>
            </section>

            <section className="ops-block" aria-labelledby="metrics-ops-h">
              <h3 id="metrics-ops-h"><OpsGlyph name="inbox" />{t('metricsSectionOps')}</h3>
              <dl className="ctx">
                {row(t('metricsOpenFeedback'), fmt(data.openFeedback))}
                {data.feedbackHandled && row(copy('feedbackLast7d'), fmt(data.feedbackHandled.last7d))}
                {data.feedbackHandled && row(copy('feedbackLast30d'), fmt(data.feedbackHandled.last30d))}
                {row(t('metricsPushDevices'), fmt(data.pushDevices))}
              </dl>
            </section>

            <section className="ops-block" aria-labelledby="metrics-storage-h">
              <h3 id="metrics-storage-h"><OpsGlyph name="book" />{t('metricsSectionStorage')}</h3>
              <dl className="ctx">
                {row(
                  t('metricsStorageFeedback'),
                  t('metricsStorageFilesBytes', { files: fmt(data.storage.feedbackFiles), size: fmtBytes(data.storage.feedbackBytes) })
                )}
                {row(
                  t('metricsStorageChat'),
                  t('metricsStorageFilesBytes', { files: fmt(data.storage.chatFiles), size: fmtBytes(data.storage.chatBytes) })
                )}
                {row(t('metricsStorageAudioAssets'), fmt(data.storage.audioAssets))}
                {row(t('metricsStoragePendingDeletes'), fmt(data.storage.pendingBlobDeletions))}
              </dl>
            </section>

            {data.appClients30d ? <AppClientsSection rows={data.appClients30d} /> : null}

            <section className="ops-block metrics-wide" aria-labelledby="metrics-ai-h">
              <h3 id="metrics-ai-h"><OpsGlyph name="chart" />{t('metricsSectionAi')}</h3>
              {data.ttsQuota && <dl className="ctx">
                {row(copy('ttsAccount'), `${fmt(data.ttsQuota.highestAccountUse)} / ${fmt(data.ttsQuota.accountLimit)}`)}
                {row(copy('ttsGuest'), `${fmt(data.ttsQuota.highestGuestUse)} / ${fmt(data.ttsQuota.guestLimit)}`)}
              </dl>}
              {data.ai.length === 0 ? (
                <p className="muted small metrics-pad">{t('metricsAiEmpty')}</p>
              ) : (
                <div className="scroll-x">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{t('metricsAiCapability')}</th>
                        <th scope="col" className="metrics-num">{t('metricsAiToday')}</th>
                        <th scope="col" className="metrics-num">{t('metricsAiDailyLimit')}</th>
                        <th scope="col" className="metrics-num">{t('metricsAiPct')}</th>
                        <th scope="col" className="metrics-num">{t('metricsAiLast7d')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.ai.map((item) => {
                        const pct = item.todayPct ?? null;
                        const pctClass = pct !== null && pct >= 100 ? 'chip st-warn' : pct !== null && pct >= 80 ? 'chip st-in_progress' : '';
                        return (
                          <tr key={item.capability}>
                            <td>{capLabel(t, item.capability)}</td>
                            <td className="metrics-num">{fmt(item.today)}</td>
                            <td className="metrics-num">{item.dailyLimit != null ? fmt(item.dailyLimit) : t('metricsDash')}</td>
                            <td className="metrics-num">
                              {pct !== null ? (
                                pctClass ? <span className={pctClass}>{`${fmtPct(pct)}%`}</span> : `${fmtPct(pct)}%`
                              ) : (
                                t('metricsDash')
                              )}
                            </td>
                            <td className="metrics-num">{fmt(item.last7d)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="ops-block metrics-wide" aria-labelledby="metrics-content-h">
              <h3 id="metrics-content-h"><OpsGlyph name="stamp" />{t('metricsSectionContent')}</h3>
              <dl className="ctx">
                {row(
                  t('metricsContentLatestRelease'),
                  data.content.latestReleaseVersion !== null
                    ? t('metricsContentReleaseValue', { n: fmt(data.content.latestReleaseVersion) })
                    : t('metricsContentNone')
                )}
              </dl>
              <div className="scroll-x">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('metricsContentGroup')}</th>
                      <th scope="col" className="metrics-num">{t('metricsContentStatus_draft')}</th>
                      <th scope="col" className="metrics-num">{t('metricsContentStatus_in_review')}</th>
                      <th scope="col" className="metrics-num">{t('metricsContentStatus_approved')}</th>
                      <th scope="col" className="metrics-num">{t('metricsContentStatus_rejected')}</th>
                      <th scope="col" className="metrics-num">{t('metricsContentStatus_superseded')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{t('metricsContentEntries')}</td>
                      <td className="metrics-num">{fmt(data.content.entries.draft)}</td>
                      <td className="metrics-num">{fmt(data.content.entries.in_review)}</td>
                      <td className="metrics-num">{fmt(data.content.entries.approved)}</td>
                      <td className="metrics-num">{fmt(data.content.entries.rejected)}</td>
                      <td className="metrics-num">{fmt(data.content.entries.superseded)}</td>
                    </tr>
                    <tr>
                      <td>{t('metricsContentAudio')}</td>
                      <td className="metrics-num">{fmt(data.content.audio.draft)}</td>
                      <td className="metrics-num">{fmt(data.content.audio.in_review)}</td>
                      <td className="metrics-num">{fmt(data.content.audio.approved)}</td>
                      <td className="metrics-num">{fmt(data.content.audio.rejected)}</td>
                      <td className="metrics-num">{fmt(data.content.audio.superseded)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <dl className="ctx">
                {row(t('metricsContentDeprecated'), fmt(data.content.entries.deprecated))}
                {row(t('metricsContentNeedsHuman'), fmt(data.content.audio.needsHuman))}
                {row(
                  t('metricsContentJobs'),
                  `${t('jobStatus_queued')}: ${fmt(data.content.jobs.queued)} · ${t('jobStatus_running')}: ${fmt(data.content.jobs.running)} · ${t('jobStatus_ready')}: ${fmt(data.content.jobs.ready)} · ${t('jobStatus_failed')}: ${fmt(data.content.jobs.failed)} · ${t('jobStatus_accepted')}: ${fmt(data.content.jobs.accepted)}`
                )}
              </dl>
            </section>

            <section className="ops-block metrics-wide" aria-labelledby="metrics-features-h">
              <h3 id="metrics-features-h"><OpsGlyph name="check" />{t('metricsSectionFeatures')}</h3>
              {data.features.length === 0 ? (
                <p className="muted small metrics-pad">{t('metricsFeaturesEmpty')}</p>
              ) : (
                <dl className="ctx">
                  {data.features.map((f) => (
                    <div key={f.key} style={{ display: 'contents' }}>
                      <dt>{featureLabel(t, f.key)}</dt>
                      <dd className="metrics-num">
                        <span className={f.on ? 'chip st-done' : 'chip'}>
                          {t(f.on ? 'metricsFeatureOn' : 'metricsFeatureOff')}
                        </span>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          </div>
        ) : null}
      </section>
      {data && <StatsSection client={client} refreshKey={seq.current} />}
    </>
  );
}
