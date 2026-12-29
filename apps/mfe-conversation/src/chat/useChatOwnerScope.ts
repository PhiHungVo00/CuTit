import { useEffect, useMemo } from 'react';
import type { RequestTokenProvider } from '@vietlearning/api-client';
import type { ChatOwnerLease, ChatOwnerScope } from './chatOwnerScope';

export type ChatOwnerBinding = Pick<ChatOwnerScope, 'snapshot' | 'subscribe' | 'start' | 'lease' | 'current' | 'check' | 'acquire' | 'token' | 'sessionId' | 'summarize'>;

/** Load the identity engine only when a chat session actually mounts. The
 * facade does not let history or an outbound request proceed before it resolves. */
class DeferredOwner implements ChatOwnerBinding {
  private inner?: ChatOwnerScope;
  private pending?: Promise<ChatOwnerScope>;
  private listeners = new Set<() => void>();
  private empty = { owner: null, revision: 0, ready: false };
  private emit = () => { for (const cb of this.listeners) cb(); };
  snapshot = () => this.inner?.snapshot() ?? this.empty;
  subscribe = (cb: () => void) => { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; };
  start() {
    let open = true;
    let stop: (() => void) | undefined;
    const pending = import('./chatOwnerScope').then(({ ChatOwnerScope }) => {
      if (!open) throw new DOMException('Aborted', 'AbortError');
      const inner = new ChatOwnerScope();
      this.inner = inner;
      const off = inner.subscribe(this.emit);
      const dispose = inner.start();
      stop = () => { off(); dispose(); };
      this.emit();
      return inner;
    });
    this.pending = pending;
    void pending.catch(() => { if (open) { this.empty = { ...this.empty, ready: true }; this.emit(); } });
    return () => {
      open = false;
      stop?.();
      this.inner = undefined;
      this.pending = undefined;
    };
  }
  lease() { return this.inner?.lease(); }
  current(lease: ChatOwnerLease) { return this.inner?.current(lease) ?? false; }
  async check(lease: ChatOwnerLease) { return this.inner?.check(lease) ?? false; }
  async acquire(revision: number) {
    const inner = this.inner ?? await this.pending;
    if (!inner || this.inner !== inner) throw new DOMException('Aborted', 'AbortError');
    return inner.acquire(revision);
  }
  sessionId() { return this.inner!.sessionId(); }
  summarize(...args: Parameters<ChatOwnerScope['summarize']>) { return this.inner!.summarize(...args); }
  token(lease: ChatOwnerLease, signal: AbortSignal): RequestTokenProvider {
    // Bind the already acquired engine, not a future replacement after cleanup.
    return this.inner!.token(lease, signal);
  }
}

export function useChatOwnerScope(provided?: ChatOwnerBinding): ChatOwnerBinding {
  const scope = useMemo(() => provided ?? new DeferredOwner(), [provided]);
  useEffect(() => provided ? undefined : scope.start(), [scope, provided]);
  return scope;
}
