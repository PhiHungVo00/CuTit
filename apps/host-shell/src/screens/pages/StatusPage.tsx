import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { gatewayBaseUrl } from '@vietlearning/api-client';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-settings.css';
import { checkStatus, type ServiceState, type Status } from './statusCheck';
import { useT } from './pagesI18n';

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

  const label = (s: ServiceState | undefined) => (result ? t(s ?? 'unknown') : t('checking'));
  const rows = [
    ['statusWeb', 'up'],
    ['statusServer', result?.status?.server],
    ['statusData', result?.status?.db]
  ] as const;

  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('statusTitle')}
      back={<Link className="quiet detail-back inline-flex items-center gap-2" to="/tro-giup"><CuIcon id="back" />{t('back')}</Link>}>
      <div className="card stack flex flex-col gap-3 p-4" role="status">
        <dl className="m-0 flex flex-col gap-2">
          {rows.map(([name, state]) => (
            <div key={name} className="flex items-center justify-between gap-3">
              <dt className="font-bold">{t(name)}</dt>
              <dd className={`m-0 font-bold ${state === 'down' ? 'text-danger-ink' : 'text-ink-muted'}`}>{name === 'statusWeb' ? t('up') : label(state)}</dd>
            </div>
          ))}
        </dl>
        {result && !result.status && <p className="note">{t('offline')}</p>}
        {result?.status && <p className="note">{t('checkedAt', { time: result.at.toLocaleTimeString() })}</p>}
      </div>
      <button type="button" className="quiet mt-3" disabled={!result} onClick={() => void check()}>
        {t('recheck')}
      </button>
    </CuFrame>
  );
}
