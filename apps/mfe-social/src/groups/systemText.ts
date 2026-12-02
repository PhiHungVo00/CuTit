import type { SystemEvent } from '@vietlearning/contracts/api';
import type { tMsg } from '../i18n';

type T = typeof tMsg;

/**
 * Tin hệ thống: Gateway chỉ lưu `system_event` (không có chữ), client dựng câu theo ngôn ngữ hiện tại.
 * `names` = id người dùng → tên hiển thị; thiếu tên (người đã rời, tải chưa tới) thì dùng "Một thành viên".
 */
export function systemText(ev: SystemEvent, names: ReadonlyMap<string, string>, t: T): string {
  const who = (id: string) => names.get(id) ?? t('group.sys.someone');
  switch (ev.type) {
    case 'group_created':
      return t('group.sys.created', { by: who(ev.byUserId) });
    case 'member_added':
      return t('group.sys.added', { by: who(ev.byUserId), who: who(ev.userId) });
    case 'member_removed':
      return t('group.sys.removed', { by: who(ev.byUserId), who: who(ev.userId) });
    case 'member_left':
      return t('group.sys.left', { who: who(ev.userId) });
    case 'title_changed':
      return t('group.sys.title', { by: who(ev.byUserId), title: ev.title });
    default:
      // cuộc gọi nhỡ / đã gọi: chữ riêng do Task 15 thêm cùng khóa call.* (ngân sách chunk chat)
      return t('list.system');
  }
}
