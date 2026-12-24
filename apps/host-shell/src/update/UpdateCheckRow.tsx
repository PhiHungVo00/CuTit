import { useEffect, useRef, useState } from 'react';
import { defineMessages } from '@vietlearning/state';
import { CuIcon } from '@vietlearning/ui/cu';
import type { CheckResult } from './scheduler';

const messages = defineMessages(
  {
    label: 'Kiểm tra cập nhật',
    version: 'Phiên bản {version}',
    checking: 'Đang kiểm tra…',
    latest: 'Bạn đang dùng bản mới nhất',
    available: 'Có bản mới {version}',
    availableNoVersion: 'Có bản mới',
    failed: 'Không kiểm tra được, hãy thử lại khi có mạng'
  },
  {
    label: 'Check for updates',
    version: 'Version {version}',
    checking: 'Checking…',
    latest: 'You have the latest version',
    available: 'New version {version} available',
    availableNoVersion: 'A new version is available',
    failed: "Couldn't check. Try again when you're online"
  }
);

type CheckState = CheckResult | { kind: 'checking' } | null;

/**
 * Hàng "Kiểm tra cập nhật" ở mục lục Cài đặt. Engine nạp lười qua `import('./start')`
 * để mô-đun cập nhật không kéo vào gói đầu; kết quả của chính lần bấm này hiện ở dòng phụ.
 */
export default function UpdateCheckRow() {
  const t = messages.useT();
  const [state, setState] = useState<CheckState>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const busy = state?.kind === 'checking';
  const version = import.meta.env.VITE_APP_VERSION || '0.0.0';

  let hint = t('version', { version });
  if (state?.kind === 'checking') hint = t('checking');
  else if (state?.kind === 'latest') hint = t('latest');
  else if (state?.kind === 'failed') hint = t('failed');
  else if (state?.kind === 'available') hint = state.version ? t('available', { version: state.version }) : t('availableNoVersion');

  async function check() {
    setState({ kind: 'checking' });
    let result: CheckResult;
    try {
      const { engine } = await import('./start');
      result = await engine.checkNow();
    } catch {
      result = { kind: 'failed' };
    }
    if (mounted.current) setState(result);
  }

  return (
    <button
      type="button"
      className="checkpref link-row"
      onClick={() => void check()}
      disabled={busy}
      aria-busy={busy}
      style={{
        width: '100%',
        background: 'transparent',
        borderTop: 'none',
        borderLeft: 'none',
        borderRight: 'none',
        font: 'inherit',
        textAlign: 'left',
        cursor: busy ? 'default' : 'pointer'
      }}
    >
      <CuIcon id="repeat" />
      <span>
        <b>{t('label')}</b>
        <small role="status">{hint}</small>
      </span>
    </button>
  );
}
