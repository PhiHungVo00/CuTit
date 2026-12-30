import { useState } from 'react';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { useI18n } from '../i18n.js';
import { errorText } from '../session.js';

type Url = { s: 'idle' } | { s: 'loading' } | { s: 'ready'; url: string } | { s: 'error'; message: string };

/** Ảnh đại diện: chỉ xin URL khi chủ app bấm Xem, vì mỗi lần xin ghi một dòng nhật ký. */
export function UserAvatar({ client, id, name }: { client: AdminClient; id: string; name: string }) {
  const { t } = useI18n();
  const [u, setU] = useState<Url>({ s: 'idle' });
  const open = async () => {
    setU({ s: 'loading' });
    try {
      setU({ s: 'ready', url: (await client.userAvatarUrl(id)).url });
    } catch (e) {
      setU({ s: 'error', message: errorText(t, e) });
    }
  };
  if (u.s === 'ready')
    return <img className="user-avatar" src={u.url} alt={t('userAvatarAlt', { name })} referrerPolicy="no-referrer" onError={() => setU({ s: 'error', message: t('errFile') })} />;
  if (u.s === 'loading') return <span role="status" className="muted">{t('fileLoading')}</span>;
  return (
    <>
      {u.s === 'error' ? <span role="alert" className="error">{u.message} </span> : null}
      <button type="button" className="linklike" onClick={() => void open()}>{t(u.s === 'error' ? 'fileReload' : 'userAvatarView')}</button>
    </>
  );
}
