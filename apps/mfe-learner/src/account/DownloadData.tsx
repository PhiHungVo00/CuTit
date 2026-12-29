import { useState } from 'react';
import { isNativePlatform } from '@vietlearning/native';
import { BusyLabel, card, secondaryBtn } from '../common/ui';
import { useT } from './dataI18n';
import { defaultDeps, type AuthDeps } from './deps';
import { Alert } from './parts';

/** Lưu chữ thành tệp qua trình duyệt (WebView của bản Android không làm được việc này). */
function saveFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  // Thu hồi ngay trong cùng nhịp có trình duyệt hủy luôn lượt tải
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** S4.1 — người học tải dữ liệu của chính mình. */
export function DownloadData({ deps = defaultDeps, native = isNativePlatform(), save = saveFile }: { deps?: AuthDeps; native?: boolean; save?: (name: string, text: string) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      // Gửi nốt phần chưa đồng bộ để tệp có dữ liệu mới nhất; không gửi được (bị khóa, mạng chập chờn) thì vẫn tải
      await deps.engine().then((e) => e?.flush()).catch(() => undefined);
      const session = await deps.session();
      // Máy chưa có phiên: không tạo tài khoản khách chỉ để tải một tệp rỗng
      if (!(await session.info())) return setMsg({ kind: 'ok', text: t('dataNone') });
      const text = await session.exportData();
      save(`becutit-du-lieu-${new Date().toISOString().slice(0, 10)}.json`, text);
      setMsg({ kind: 'ok', text: t('dataDone') });
    } catch (err) {
      const kind = (err as { kind?: string } | null)?.kind;
      setMsg({ kind: 'error', text: t(kind === 'offline' ? 'errOffline' : kind === 'quota' ? 'errQuota' : 'errData') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={card} aria-labelledby="ct-data">
      <h2 id="ct-data" className="m-0 text-lg font-extrabold text-ink">
        {t('dataTitle')}
      </h2>
      <p className="m-0 text-sm text-ink-muted">{native ? t('dataNative') : t('dataHint')}</p>
      {!native && (
        <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void run()}>
          <BusyLabel busy={busy} label={t('dataButton')} busyLabel={t('dataBusy')} />
        </button>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
    </section>
  );
}
