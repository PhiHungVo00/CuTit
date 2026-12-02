import { useEffect, useState } from 'react';
import type { SocialClient } from '../client/types';
import { useT } from '../i18n';
import { useGT } from './i18n';
import { Notice, secondaryBtn } from '../ui';

/**
 * Danh sách bạn có ô chọn. `selected` giữ id QUAN HỆ bạn bè (Gateway /v1/friends không đưa id người dùng, đúng chủ ý riêng tư);
 * `resolveUserIds` đổi sang id người dùng ngay lúc gửi (qua `createDm`: tạo/lấy cuộc 1-1, trả `peer.id`).
 */
export function FriendPicker({ client, selected, onChange }: { client: SocialClient; selected: ReadonlySet<string>; onChange: (s: Set<string>) => void }) {
  const t = useT();
  const g = useGT();
  const [list, setList] = useState<{ id: string; displayName: string }[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    client.rest.listFriends().then(
      (r) => alive && setList(r.friends),
      () => alive && setFailed(true)
    );
    return () => {
      alive = false;
    };
  }, [client, n]);

  if (failed)
    return (
      <div className="flex flex-col gap-2">
        <Notice tone="error">{t('failed')}</Notice>
        <button type="button" className={secondaryBtn} onClick={() => setN((x) => x + 1)}>
          {t('retry')}
        </button>
      </div>
    );
  if (!list) return <Notice>{t('loading')}</Notice>;
  if (list.length === 0) return <Notice>{g('group.noFriends')}</Notice>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 overflow-y-auto p-0">
      {list.map((f) => (
        <li key={f.id}>
          <label className="flex min-h-12 items-center gap-3 rounded-xl border border-line px-3">
            <input
              type="checkbox"
             
              checked={selected.has(f.id)}
              onChange={() => {
                const s = new Set(selected);
                if (s.has(f.id)) s.delete(f.id);
                else s.add(f.id);
                onChange(s);
              }}
            />
            <span className="min-w-0 flex-1 truncate font-bold">{f.displayName}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

export async function resolveUserIds(client: SocialClient, friendshipIds: Iterable<string>): Promise<string[]> {
  const out: string[] = [];
  for (const id of friendshipIds) {
    const c = await client.rest.createDm(id);
    if (!c.peer) throw new Error('Không rõ người bạn này');
    out.push(c.peer.id);
  }
  return [...new Set(out)];
}
