import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-settings.css';
import { checkStatus, type Status } from './statusCheck';
import { useT } from './pagesI18n';

const GOOD = 'bg-accent-soft text-accent';
const BAD = 'bg-danger-soft text-danger-ink';
const NEUTRAL = 'bg-sunken text-ink';

/** /tinh-trang: kiểm một lần khi mở và khi bấm "Kiểm lại", không tự hỏi lại. */
export default function StatusPage() {
  const t = useT();
  const [result, setResult] = useState<{ status: Status | null; at: Date } | null>(null);

  const check = useCallback(async () => {
    setResult(null);
    // Máy mất mạng: không đổ lỗi cho máy chủ
    const status = navigator.onLine === false ? null : await checkStatus(gatewayBaseUrl());
    setResult({ status, at: new Date() });
  }, []);
  useEffect(() => void check(), [check]);

  const rows = [
    ['statusWeb', result ? 'up' : null],
    ['statusServer', result ? (result.status?.server ?? 'unknown') : null],
    ['statusData', result ? (result.status?.db ?? 'unknown') : null]
  ] as const;
  const states = rows.map(([, s]) => s);
  const overall = !result ? 'checking' : states.includes('down') ? 'someDown' : states.every((s) => s === 'up') ? 'allUp' : 'partial';
  const tone = { checking: NEUTRAL, partial: NEUTRAL, allUp: GOOD, someDown: BAD }[overall];

  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('statusTitle')}
      back={<Link className="quiet detail-back inline-flex items-center gap-2" to="/tro-giup"><CuIcon id="back" />{t('back')}</Link>}>
      <div className="flex flex-col gap-3" role="status">
        <div className={`flex items-center gap-3 rounded-2xl p-4 ${tone}`}>
          <span aria-hidden="true" className="grid h-12 w-12 flex-none place-items-center rounded-full bg-surface text-2xl font-extrabold">
            {overall === 'allUp' ? '✓' : overall === 'someDown' ? '!' : '…'}
          </span>
          <p className="m-0 text-xl font-extrabold">{t(overall)}</p>
        </div>
        <div className="card stack flex flex-col gap-3 p-4">
          <dl className="m-0 flex flex-col gap-3">
            {rows.map(([name, state]) => (
              <div key={name} className="flex items-center justify-between gap-3">
                <dt className="font-bold">{t(name)}</dt>
                <dd className={`m-0 rounded-full px-3 py-1 font-bold ${state === 'up' ? GOOD : state === 'down' ? BAD : NEUTRAL}`}>{t(state ?? 'checking')}</dd>
              </div>
            ))}
          </dl>
          {result && !result.status && <p className="note">{t('offline')}</p>}
          {result?.status && <p className="note">{t('checkedAt', { time: result.at.toLocaleTimeString() })}</p>}
        </div>
      </div>
      <button type="button" className="quiet mt-3" disabled={!result} onClick={() => void check()}>
        {t('recheck')}
      </button>
    </CuFrame>
  );
}
