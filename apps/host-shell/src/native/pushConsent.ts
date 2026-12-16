import type { pushConsent, PushPermission } from '@vietlearning/native/push';
import type { createPushSync } from './pushSync';

type View = 'off' | 'connecting' | 'on' | 'denied' | 'unavailable' | 'pending';
interface Deps {
  enabled: boolean;
  owner(): Promise<string | null>;
  native: typeof pushConsent;
  permission(): Promise<PushPermission | 'prompt'>;
  capability(): Promise<unknown>;
  revoke(id: string): Promise<unknown>;
  transport: Pick<ReturnType<typeof createPushSync>, 'enable' | 'disable' | 'onUserChange' | 'registering'>;
}

/** Một lần đồng ý = một mã mới cho đúng tài khoản và bản cài. Quyền OS (có thể chỉ dành cho nhắc học) không phải quyết định. */
export function createPushConsent(d: Deps) {
  let state: View = 'off';
  let current: { owner: string; id: string } | undefined;
  let generation = 0;
  let actions: AbortController | undefined;
  let acknowledged: string | undefined;
  let ongoing: Promise<void> | undefined;
  const subscribers = new Set<() => void>();
  const update = (view: View) => {
    state = view;
    for (const f of subscribers) f();
  };

  // Android ghi danh sách cần xóa TRƯỚC khi chạm mạng. Chỉ phiên của chủ mã mới được xác nhận kết quả.
  async function clean(owner: string) {
    const { pending } = await d.native.read(owner);
    for (const id of pending) {
      if (owner !== await d.owner()) return;
      await d.revoke(id);
      if (owner === await d.owner() && !d.transport.registering(id)) await d.native.confirm(owner, id);
    }
  }

  async function disable(to: View = 'off') {
    const mine = ++generation;
    current = undefined;
    actions?.abort();
    actions = undefined;
    acknowledged = undefined;
    ongoing = undefined;
    update(to);
    // Chặn hiển thị và hủy notification cục bộ ngay cả khi REST/FCM không truy cập được.
    const local = d.native.revoke();
    const stop = d.transport.disable();
    try {
      await local;
      await stop;
      const owner = await d.owner();
      if (owner && mine === generation) await clean(owner);
    } catch {
      if (mine === generation) update('pending');
    }
  }

  async function reconcile(explicit: boolean) {
    const mine = generation;
    const owner = await d.owner();
    if (mine !== generation) return;
    const saved = await d.native.read(owner ?? '');
    if (mine !== generation) return;
    if (owner && saved.pending.length) {
      void clean(owner).then(() => {
        if (mine === generation && !current && state === 'pending') update('off');
      }).catch(() => {
        if (mine === generation && !current) update('pending');
      });
    }
    if (!owner || !d.enabled || (!saved.consentId && saved.hasRecord)) {
      if (saved.hasRecord || current) await disable();
      return;
    }
    if (!explicit && !saved.consentId) return;
    if (!await d.native.configured()) {
      if (mine === generation) await disable('unavailable');
      return;
    }
    let permission = await d.permission();
    if (mine !== generation) return;
    if (!explicit && permission !== 'granted') return disable('denied');
    const connected = current?.owner === owner && current.id === saved.consentId && acknowledged === current.id;
    if (!connected) update('connecting');
    try {
      await d.capability();
    } catch (e) {
      if (mine !== generation) return;
      // Không ghi quyết định mới khi không liên hệ được máy chủ. Vẫn cho Tắt khi đã có quyết định.
      const error = e as { status?: number; code?: string };
      if (saved.consentId && ([403, 404, 503].includes(error.status ?? 0) || error.code === 'provider_unavailable' || error.code === 'chat_disabled')) {
        await disable('unavailable');
      } else {
        if (saved.consentId) current = { owner, id: saved.consentId };
        update('unavailable');
      }
      return;
    }
    if (mine !== generation || owner !== await d.owner() || mine !== generation) return;
    if (connected) return update('on');
    if (explicit && permission === 'prompt') permission = await d.native.request() ? 'granted' : 'denied';
    if (mine !== generation) return;
    if (permission !== 'granted') return disable(permission === 'denied' ? 'denied' : 'unavailable');
    const id = saved.consentId || (explicit ? await d.native.grant(owner) : '');
    if (mine !== generation) return;
    if (!id || owner !== await d.owner()) return disable('denied');
    if (mine !== generation) return;
    current = { owner, id };
    const result = await d.transport.enable(id);
    if (result !== 'granted' && mine === generation) await disable(result === 'denied' ? 'denied' : 'unavailable');
  }

  function refresh(explicit = false): Promise<void> {
    if (ongoing) return ongoing;
    const mine = generation;
    const work = reconcile(explicit).catch(() => {
      if (mine === generation) return disable('unavailable');
    }).finally(() => {
      if (ongoing === work) ongoing = undefined;
    });
    ongoing = work;
    return work;
  }

  return {
    subscribe(fn: () => void) { subscribers.add(fn); return () => void subscribers.delete(fn); },
    state: () => state,
    active: () => Boolean(current),
    enable: () => refresh(true),
    disable: () => disable(),
    refresh: () => refresh(),
    registered(id: string) { if (current?.id === id) { acknowledged = id; update('on'); } },
    // Sự kiện Android có thể đến sau khi Activity và phiên đăng nhập đã đổi.
    // Không lấy chủ mới cho nút cũ; hủy cả lần từ chối đang chờ gửi.
    callGrant(id: string) {
      if (!id || current?.id !== id) return;
      const owner = current.owner;
      const { signal } = actions ??= new AbortController();
      const valid = async () => {
        if (signal.aborted || current?.id !== id || owner !== await d.owner()) return false;
        const local = await d.native.read(owner);
        return local.consentId === id && owner === await d.owner() && !signal.aborted
          && current?.id === id && current.owner === owner;
      };
      return { owner, signal, valid };
    },
    async canSend(id: string) {
      const grant = current;
      if (!grant || grant.id !== id || grant.owner !== await d.owner()) return false;
      return (await d.native.read(grant.owner)).consentId === id && grant === current;
    },
    async onUserChange(reason: string) {
      if (reason === 'password-changed' && current && (await d.owner()) === current?.owner) {
        await d.transport.onUserChange(reason);
      } else {
        await disable();
      }
    }
  };
}
