import type { RequestTokenProvider } from '@vietlearning/api-client';
import { GatewayRequestError } from '@vietlearning/api-client';
import { gatewayStorage } from '@vietlearning/api-client/config';
import { AUTH_STORAGE_KEY, getAuthSession, type AuthSession, type UserChange } from '@vietlearning/api-client/session';
import { summarizeConversation } from './chatSummary';

export type ChatOwner = { userId: string; kind: 'guest' | 'account' };
export type ChatOwnerLease = ChatOwner & { revision: number; signal: AbortSignal };
type Snapshot = { owner: ChatOwner | null; revision: number; ready: boolean };
const equal = (a?: ChatOwner | null, b?: ChatOwner | null) => !!a && !!b && a.userId === b.userId && a.kind === b.kind;
const denied = () => new GatewayRequestError('unauthorized', 'Phiên chưa sẵn sàng', 401, 'signed_out');

/** One identity generation for local history, text requests and background summaries.
 * Reading history never creates a guest. The existing explicit first send may do so. */
export class ChatOwnerScope {
  private state: Snapshot = { owner: null, revision: 0, ready: false };
  private generation = new AbortController();
  private readonly listeners = new Set<() => void>();
  private cleanup: (() => void)[] = [];
  private started = false;
  private ending = false;
  private adopting?: { revision: number; guest?: string };
  constructor(private readonly auth: AuthSession = getAuthSession()) {}
  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(state: Snapshot) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
  start(): () => void {
    if (this.started) return () => undefined;
    this.started = true;
    this.ending = false;
    this.cleanup.push(
      this.auth.onUserChange((event: UserChange) => {
        // A genuinely new guest established by the explicit first send can
        // bind this empty generation, never an already-open older history.
        if (event.reason === 'guest' && this.adopting?.revision === this.state.revision && !this.state.owner) {
          this.adopting.guest = event.userId ?? undefined;
          return;
        }
        this.ending = false;
        this.invalidate(true);
      }),
      this.auth.onBeforeEnd(async () => {
        this.ending = true;
        this.invalidate(false);
      })
    );
    if (typeof window !== 'undefined') {
      const storage = (event: StorageEvent) => {
        if (gatewayStorage() || (event.key !== AUTH_STORAGE_KEY && event.key !== null)) return;
        try {
          const a = JSON.parse(event.oldValue ?? 'null');
          const b = JSON.parse(event.newValue ?? 'null');
          if (a?.userId === b?.userId && (a?.kind ?? 'guest') === (b?.kind ?? 'guest')) return;
        } catch { /* invalid storage also invalidates the generation */ }
        this.ending = false;
        this.invalidate(true);
      };
      window.addEventListener('storage', storage);
      this.cleanup.push(() => window.removeEventListener('storage', storage));
    }
    void this.identify();
    return () => {
      this.started = false;
      this.generation.abort();
      this.adopting = undefined;
      for (const off of this.cleanup.splice(0)) off();
      this.state = { owner: null, revision: this.state.revision + 1, ready: false };
      this.generation = new AbortController();
    };
  }
  private invalidate(refresh: boolean) {
    this.generation.abort();
    this.generation = new AbortController();
    this.adopting = undefined;
    this.publish({ owner: null, revision: this.state.revision + 1, ready: !refresh });
    if (refresh) void this.identify();
  }
  private async identify() {
    const revision = this.state.revision;
    try {
      const info = await this.auth.info();
      if (!this.started || this.ending || revision !== this.state.revision || this.adopting) return;
      const owner = info && !this.auth.blockedReason() ? { userId: info.userId, kind: info.kind } : null;
      this.publish({ owner, revision, ready: true });
    } catch {
      if (this.started && revision === this.state.revision && !this.adopting)
        this.publish({ owner: null, revision, ready: true });
    }
  }
  lease(): ChatOwnerLease | undefined {
    const { owner, revision } = this.state;
    return owner ? { ...owner, revision, signal: this.generation.signal } : undefined;
  }
  current(lease: ChatOwnerLease): boolean {
    if (!this.started || this.ending || lease.signal.aborted || this.auth.blockedReason() ||
      lease.revision !== this.state.revision || !equal(lease, this.state.owner)) return false;
    // The browser's storage event may not have arrived yet. Never use
    // an old UI scope with a newly persisted identity in another tab.
    if (typeof window !== 'undefined' && !gatewayStorage()) {
      try {
        const stored = JSON.parse(window.localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null');
        if (stored?.userId !== lease.userId || (stored?.kind ?? 'guest') !== lease.kind) return false;
      } catch { return false; }
    }
    return true;
  }
  async check(lease: ChatOwnerLease): Promise<boolean> {
    const stale = () => {
      if (this.started && !this.ending && lease.revision === this.state.revision && equal(lease, this.state.owner)) this.invalidate(true);
      return false;
    };
    if (!this.current(lease)) return stale();
    try {
      const actual = await this.auth.info();
      return this.current(lease) && equal(actual, lease) ? true : stale();
    } catch { return stale(); }
  }
  /** The only place in this scope allowed to create an actual new guest. */
  async acquire(revision: number): Promise<ChatOwnerLease> {
    if (!this.started || this.ending || revision !== this.state.revision || this.auth.blockedReason()) throw denied();
    const existing = this.lease();
    if (existing) {
      if (!await this.check(existing)) throw denied();
      return existing;
    }
    const actual = await this.auth.info();
    if (!this.started || this.ending || revision !== this.state.revision || this.auth.blockedReason()) throw denied();
    let owner = actual;
    if (!owner) {
      const pending = { revision, guest: undefined as string | undefined };
      this.adopting = pending;
      try {
        await this.auth.getToken();
        owner = await this.auth.info();
        if (this.adopting !== pending || !owner || owner.kind !== 'guest' || owner.userId !== pending.guest) throw denied();
      } finally {
        if (this.adopting === pending) this.adopting = undefined;
      }
    }
    if (!owner || !this.started || this.ending || revision !== this.state.revision || this.auth.blockedReason()) throw denied();
    // No previous owner was bound in this generation. Bind only what was
    // actually observed, never an old conversation or a replacement owner.
    const bound = { userId: owner.userId, kind: owner.kind };
    if (this.state.owner && !equal(this.state.owner, bound)) throw denied();
    this.publish({ owner: bound, revision, ready: true });
    const lease = this.lease()!;
    if (!await this.check(lease)) throw denied();
    return lease;
  }
  /** Generate per-conversation identity only after the real owner is bound. */
  sessionId(): string {
    const c: Partial<Crypto> & Pick<Crypto, 'getRandomValues'> = crypto;
    if (c.randomUUID) return c.randomUUID();
    const b = c.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    return [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
  }
  summarize(lease: ChatOwnerLease, body: Parameters<typeof summarizeConversation>[0], signal: AbortSignal) {
    return summarizeConversation(body, signal, this.token(lease, signal));
  }
  token(lease: ChatOwnerLease, signal: AbortSignal): RequestTokenProvider {
    return async rejected => {
      if (signal.aborted || !await this.check(lease)) throw denied();
      const value = await this.auth.getUserToken(lease, rejected);
      if (signal.aborted || !await this.check(lease)) throw denied();
      return value;
    };
  }
}
