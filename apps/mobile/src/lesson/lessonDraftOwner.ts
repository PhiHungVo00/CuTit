/** Scope for one lesson mount. Never re-label a draft after an account/content transition. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { onAccountLocked, session } from '../auth/session';
import { assertOwnerNotDeleted, isConfirmedOwnerBlocked } from '../auth/ownerDeletionMarker';
import { contentRevision, getContentVersion, subscribeContent } from '../content/source';

export const validDraftOwnerId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export interface LessonDraftOwner {
  readonly ownerId: string | null;
  readonly kind: 'account' | 'guest' | null;
  readonly contentVersion: number;
  readonly signal: AbortSignal;
  current(): boolean;
}

/** A mounted runner is terminally invalidated; Home can observe a fresh owner. */
export function observeLessonDraftOwner(
  publish: (scope: LessonDraftOwner | undefined) => void,
  refreshOnChange: boolean,
  onInvalidated?: () => void,
): () => void {
  let alive = true, generation = 0, terminal = false;
  let controller = new AbortController();
  const invalidate = (refresh = false) => {
    if (!alive || terminal) return;
    generation++;
    controller.abort();
    publish(undefined);
    if (!refreshOnChange) {
      terminal = true;
      onInvalidated?.();
    } else if (refresh) {
      void refreshScope();
    }
  };
  async function refreshScope() {
    if (!alive || terminal) return;
    controller.abort();
    const token = controller = new AbortController();
    const epoch = ++generation;
    const version = getContentVersion(), content = contentRevision();
    const current = () => alive && !terminal && generation === epoch && !token.signal.aborted &&
      getContentVersion() === version && contentRevision() === content && !session.blockedReason();
    try {
      const auth = await session.info();
      if (!current()) return;
      if (!auth) {
        // A local lesson may still be studied; no durable draft/proof is attributed to an unknown person.
        publish({ownerId:null,kind:null,contentVersion:version,signal:token.signal,current});
        return;
      }
      if (!validDraftOwnerId(auth.userId) || (auth.kind !== 'guest' && auth.kind !== 'account')) throw Error('draft-owner-unverified');
      await assertOwnerNotDeleted(AsyncStorage, auth.userId);
      const again = await session.info();
      if (!current()) return;
      if (again?.userId !== auth.userId || again.kind !== auth.kind) throw Error('draft-owner-changed');
      let deleted = false;
      publish({ownerId:auth.userId,kind:auth.kind,contentVersion:version,signal:token.signal,current:() => {
        if (isConfirmedOwnerBlocked(auth.userId)) deleted = true;
        return current() && !deleted;
      }});
    } catch {
      // A failed secure read is not evidence of an anonymous or another owner.
      if (alive && generation === epoch) invalidate();
    }
  }
  const off = session.onUserChange(() => invalidate(true));
  const before = session.onBeforeEnd(async () => invalidate());
  const locked = onAccountLocked(() => invalidate());
  const content = subscribeContent(() => invalidate(true));
  void refreshScope();
  return () => {
    alive = false;
    generation++;
    controller.abort();
    off(); before(); locked(); content();
  };
}

export function useLessonDraftOwner(refreshOnChange = false, onInvalidated?: () => void) {
  const [scope, setScope] = useState<LessonDraftOwner>();
  const invalidated = useRef(onInvalidated);
  invalidated.current = onInvalidated;
  useEffect(() => observeLessonDraftOwner(setScope, refreshOnChange, () => invalidated.current?.()), [refreshOnChange]);
  return scope?.current() ? scope : undefined;
}
