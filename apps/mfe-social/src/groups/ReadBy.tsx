import { useState } from 'react';
import type { SocialClient } from '../client/types';
import { useT } from '../i18n';

type Readers = { count: number; readers: { id: string; displayName: string }[] };

/** "Đã xem bởi N" tải LƯỜI: chỉ gọi Gateway khi người dùng bấm (nhóm lớn không theo dõi từng người). */
export function ReadBy({ client, cid, seq }: { client: SocialClient; cid: string; seq: number }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'loading' | 'error' | Readers>('idle');
  const load = () => {
    setState('loading');
    client.rest.listGroupReaders(cid, seq, undefined).then(
      (r) => setState({ count: r.count, readers: r.readers }),
      () => setState('error')
    );
  };
  if (typeof state === 'object')
    return (
      <div className="flex flex-col items-end gap-1 px-1 text-sm text-ink-muted">
        <span role="status">{t('group.readByN', { n: state.count })}</span>
        {state.readers.length > 0 && (
          <ul className="m-0 flex max-h-32 list-none flex-wrap justify-end gap-x-2 overflow-y-auto p-0">
            {state.readers.map((r) => (
              <li key={r.id}>{r.displayName}</li>
            ))}
          </ul>
        )}
      </div>
    );
  return (
    <button type="button" className="min-h-11 self-end rounded-xl px-2 text-sm font-bold text-accent-text" onClick={load} disabled={state === 'loading'}>
      {state === 'loading' ? t('group.readLoading') : state === 'error' ? t('retry') : t('group.readBy')}
    </button>
  );
}
