import type { AdminMetrics } from '@vietlearning/contracts/api';
import { appChannelLabel, versionOfBuild } from '../appClients.js';
import { useI18n } from '../i18n.js';
import { OpsGlyph } from '../ops.js';

/** Người học đang dùng app nào, bản nào: căn cứ để đặt bản tối thiểu ở trang Cài đặt, gồm cả lúc chuyển sang app React Native. */
export function AppClientsSection({ rows }: { rows: NonNullable<AdminMetrics['appClients30d']> }) {
  const { lang, t } = useI18n();
  const fmt = (n: number) => n.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US');
  return (
    <section className="ops-block metrics-wide" aria-labelledby="metrics-apps-h">
      <h3 id="metrics-apps-h"><OpsGlyph name="stamp" />{t('appClientsTitle')}</h3>
      {rows.length === 0 ? <p className="muted small metrics-pad">{t('appClientsEmpty')}</p> : (
        <>
          <p className="muted small metrics-pad">{t('appClientsHint')}</p>
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('appClientsChannel')}</th>
                  <th scope="col">{t('appClientsVersion')}</th>
                  <th scope="col" className="metrics-num">{t('appClientsBuild')}</th>
                  <th scope="col" className="metrics-num">{t('appClientsSessions')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.channel}:${r.build}`}>
                    <td>{appChannelLabel(t, r.channel)}</td>
                    <td>{versionOfBuild(r.build) ?? t('metricsDash')}</td>
                    <td className="metrics-num">{r.build ?? t('metricsDash')}</td>
                    <td className="metrics-num">{fmt(r.sessions)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.some((r) => r.channel === 'unknown') ? <p className="muted small metrics-pad">{t('appClientsUnknownHint')}</p> : null}
        </>
      )}
    </section>
  );
}
