import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { onAccountLocked, session } from '../auth/session';
import { addStudySeconds, dayKey } from './learningStore';

const IDLE_MS = 120_000;

// Màn có đồng hồ phiên riêng (Drill) giữ quyền đếm trong thời gian nó mở.
// Không đếm hai lần vào cùng studySecondsByDay. Lease lồng nhau và nhả nhiều lần an toàn.
let dedicatedTimers = 0;
const holdListeners = new Set<(held: boolean) => void>();
function holdGeneralTimer() {
  if (++dedicatedTimers === 1) holdListeners.forEach(fn => fn(true));
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--dedicatedTimers === 0) holdListeners.forEach(fn => fn(false));
  };
}

export function useStudyTimer() {
  const timing = useRef({ active: AppState.currentState === 'active', since: 0, lastInput: 0, held: dedicatedTimers > 0 });
  const touch = useCallback(() => {
    const value = timing.current;
    if (dedicatedTimers > 0) return;
    const now = Date.now();
    if (now - value.lastInput >= IDLE_MS) value.since = now;
    value.lastInput = now;
  }, []);

  useEffect(() => {
    const value = timing.current;
    const flush = () => {
      const now = Date.now();
      const duration = Math.min(now, value.lastInput + IDLE_MS) - value.since;
      if (!value.held && value.active && value.since && duration > 0) addStudySeconds(duration / 1000, dayKey(new Date(value.since)));
      value.since = now;
    };
    const onHold = (held: boolean) => {
      // Lưu chính xác phần trước khi màn Drill mở, KHÔNG tính phần do Drill chịu trách nhiệm.
      if (held && !value.held) flush();
      value.held = held;
      value.since = 0;
      value.lastInput = 0;
    };
    value.held = dedicatedTimers > 0;
    holdListeners.add(onHold);
    const timer = setInterval(flush, 15_000);
    let owner:string|null|undefined;
    let boundarySeen=false,listening=true;
    void session.info().then(info=>{if(listening&&!boundarySeen)owner=info?.userId??null;}).catch(()=>undefined);
    const off = session.onUserChange(event => {
      boundarySeen=true;
      if(event.reason==='deletion-confirmed'){
        if(event.deletedOwnerId&&event.deletedOwnerId===owner){value.since=0;value.lastInput=0;owner=null;}
        return;
      }
      owner=event.userId??null;
      if (event.reason === 'deleted' || event.reason === 'remote-deleted') {
        value.since = 0;
        value.lastInput = 0;
      }
    });
    const subscription = AppState.addEventListener('change', current => {
      flush();
      value.active = current === 'active';
      value.lastInput = 0;
    });
    return () => {
      listening=false;
      flush();
      clearInterval(timer);
      holdListeners.delete(onHold);
      subscription.remove();
      off();
    };
  }, []);

  return touch;
}

interface CompletedSessionClock {
  mounted: boolean;
  started: boolean;
  active: boolean;
  completed: boolean;
  invalidated: boolean;
  since: number | null;
  lastInput: number;
  elapsedMs: number;
}

function accrue(value: CompletedSessionClock, now: number) {
  if (value.since !== null) {
    value.elapsedMs += Math.max(0, Math.min(now, value.lastInput + IDLE_MS) - value.since);
    value.since = null;
  }
}

/** Đồng hồ phiên thật: giờ foreground (tối đa 120s không thao tác), chỉ lưu khi hoàn thành.
 * Dùng performance.now để đổi giờ hệ thống không làm cộng phút giả; ngày lưu là ngày hoàn tất.
 */
export function useCompletedSessionStudyTimer(ready: boolean) {
  const timing = useRef<CompletedSessionClock>({
    mounted: false, started: false, active: false, completed: false, invalidated: false,
    since: null, lastInput: 0, elapsedMs: 0,
  });

  const restart = useCallback(() => {
    const value = timing.current;
    if (!value.mounted || value.invalidated) return;
    const now = performance.now();
    value.started = true;
    value.completed = false;
    value.elapsedMs = 0;
    value.since = value.active ? now : null;
    value.lastInput = now;
  }, []);

  const canAnswer = useCallback(() => {
    const value = timing.current;
    return value.mounted && value.started && value.active && !value.completed && !value.invalidated;
  }, []);

  const touch = useCallback(() => {
    if (!canAnswer()) return;
    const value = timing.current;
    const now = performance.now();
    accrue(value, now);
    value.since = now;
    value.lastInput = now;
  }, [canAnswer]);

  const complete = useCallback(() => {
    if (!canAnswer()) return;
    const value = timing.current;
    accrue(value, performance.now());
    value.completed = true;
    if (value.elapsedMs > 0) addStudySeconds(value.elapsedMs / 1000, dayKey(new Date()));
  }, [canAnswer]);

  useEffect(() => {
    const release = holdGeneralTimer();
    const value = timing.current;
    value.mounted = true;
    value.active = AppState.currentState === 'active';
    const subscription = AppState.addEventListener('change', state => {
      const now = performance.now();
      accrue(value, now);
      value.active = state === 'active';
      if (value.active && value.started && !value.completed) {
        value.since = now;
        value.lastInput = now;
      }
    });
    // Read only the device-local owner ID (no token retrieval, no network/guest creation).
    // While unavailable, an uninterrupted local-only drill is valid; any uncertain owner change is not.
    let owner: string | null | undefined;
    let listening = true;
    let boundarySeen = false;
    const invalidate = () => {
      value.invalidated = true;
      value.started = false;
      value.since = null;
      value.elapsedMs = 0;
    };
    const off = session.onUserChange(event => {
      boundarySeen = true;
      if(event.reason==='deletion-confirmed'){
        if(event.deletedOwnerId&&event.deletedOwnerId===owner)invalidate();
        return;
      }
      const alwaysEnd = event.reason === 'deleted' || event.reason === 'remote-deleted' ||
        event.reason === 'signed-out' || event.reason === 'merged-elsewhere' ||
        event.reason === 'pending-deletion' || event.reason === 'merged';
      // Password/token changes and upgrading the same known guest retain the same owner.
      // Unknown, null, or other user IDs must not inherit this already-running drill.
      if (alwaysEnd || !owner || event.userId !== owner) invalidate();
    });
    const offBeforeEnd = session.onBeforeEnd(async () => { invalidate(); });
    const offLocked = onAccountLocked(invalidate);
    void session.info().then(info => {
      if (listening && !boundarySeen) owner = info?.userId ?? null;
    }).catch(() => undefined);
    return () => {
      listening = false;
      value.mounted = false;
      value.started = false;
      value.since = null;
      value.elapsedMs = 0;
      subscription.remove();
      off();
      offBeforeEnd();
      offLocked();
      release();
    };
  }, []);

  useEffect(() => {
    if (ready) restart();
  }, [ready, restart]);

  return { restart, canAnswer, touch, complete };
}
