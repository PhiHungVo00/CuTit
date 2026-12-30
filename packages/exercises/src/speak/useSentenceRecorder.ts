import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { AudioCaptureBridge } from '@vietlearning/audio-dsp';
import { learnerStore } from '@vietlearning/state';
import type { AssessResponse } from '@vietlearning/contracts/api';
import type { AssessFn, SentenceRecording, SpeakError, SpeakStatus } from './sentenceRecording';
export type { AssessFn, SpeakError, SpeakStatus } from './sentenceRecording';

/** The display and mic-action hard limit use one value; the engine receives it on start. */
export const MAX_SENTENCE_MS = 8000;
export async function assessOnGateway(...args: Parameters<typeof import('./sentenceRecording').assessOnGateway>) {
  return (await import('./sentenceRecording')).assessOnGateway(...args);
}

type Pending = {
  abort: AbortController;
  engine?: SentenceRecording;
  result?: AssessResponse;
  claimed?: boolean;
  offConsent?: () => void;
  offOwner?: () => void;
};

function dispose(op: Pending) {
  op.abort.abort();
  op.engine?.cancel();
  op.offConsent?.();
  op.offOwner?.();
  op.offOwner = undefined;
}

/** The exercise can render, listen or skip without loading recording/auth handling.
 * Capture code loads on the explicit mic action, and remains abortable while it loads. */
export function useSentenceRecorder(
  expectedText: string, assess?: AssessFn,
  createBridge?: () => Promise<AudioCaptureBridge>, questionKey = expectedText
) {
  const [status, setStatus] = useState<SpeakStatus>('idle');
  const [error, setError] = useState<SpeakError | null>(null);
  const [result, setResult] = useState<AssessResponse | null>(null);
  const [level, setLevel] = useState(0);
  const active = useRef<Pending | null>(null);
  const live = useCallback((op: Pending) => active.current === op && !op.abort.signal.aborted, []);
  const end = useCallback((op: Pending, why: SpeakError | null = null) => {
    if (active.current !== op) return;
    active.current = null;
    dispose(op);
    setLevel(0); setResult(null); setError(why); setStatus('idle');
  }, []);

  const start = useCallback(async () => {
    if (active.current || learnerStore.getState().consents.voice !== true) return;
    const op: Pending = { abort: new AbortController() };
    active.current = op;
    op.offConsent = learnerStore.subscribe(s => { if (s.consents.voice !== true) end(op); });
    setError(null); setResult(null); setStatus('starting');
    try {
      // Start the mic-only download together with session identity; cancel a stale tap
      // even if the larger recording chunk has not finished loading yet.
      const downloading = import('./sentenceRecording');
      void downloading.catch(() => undefined);
      const { getAuthSession, AUTH_STORAGE_KEY } = await import('@vietlearning/api-client/session');
      if (!live(op)) return;
      const auth = getAuthSession();
      let owner: { userId: string; kind: 'guest' | 'account' } | null | undefined;
      const changed = () => end(op);
      const offUser = auth.onUserChange(changed);
      const offEnd = auth.onBeforeEnd(async () => changed());
      const storage = (e: StorageEvent) => {
        if (e.key !== AUTH_STORAGE_KEY && e.key !== null) return;
        if (owner === undefined) { changed(); return; }
        void auth.info().then(info => {
          if (live(op) && (info?.userId !== owner?.userId || info?.kind !== owner?.kind)) changed();
        }).catch(changed);
      };
      window.addEventListener('storage', storage);
      op.offOwner = () => { offUser(); offEnd(); window.removeEventListener('storage', storage); };
      const info = await auth.info();
      if (!live(op)) return;
      owner = info ? { userId: info.userId, kind: info.kind } : null;
      const { createSentenceRecording } = await downloading;
      if (!live(op)) return;
      const engine = op.engine = createSentenceRecording({
        text: expectedText, maxMs: MAX_SENTENCE_MS, assess, createBridge, signal: op.abort.signal,
        auth, authStorageKey: AUTH_STORAGE_KEY, owner,
        onStatus: s => { if (live(op)) setStatus(s); },
        onLevel: v => { if (live(op)) setLevel(v); },
        onResult: r => { if (live(op)) { op.result = r; setResult(r); } },
        onIdle: why => end(op, why)
      });
      // start() installs the engine owner guard synchronously before its first await.
      const starting = engine.start();
      op.offOwner?.();
      op.offOwner = undefined;
      await starting;
    } catch {
      if (live(op)) end(op, 'failed');
    }
  }, [assess, createBridge, end, expectedText, live]);

  const stop = useCallback(async () => { await active.current?.engine?.stop(); }, []);

  // Manual Next and the brief success timer share an exact result/owner one-shot.
  const advanceResult = useCallback(async (scored: AssessResponse, consume: () => void) => {
    const op = active.current;
    if (!op?.engine || !live(op) || op.result !== scored || op.claimed) return false;
    op.claimed = true;
    let accepted = false;
    try {
      if (!await op.engine.confirmResult() || !live(op) || op.result !== scored || learnerStore.getState().consents.voice !== true) return false;
      accepted = true;
      consume(); // same turn as the final live-attempt check
      return true;
    } finally {
      if (!accepted && live(op)) op.claimed = false;
    }
  }, [live]);

  // Dispose the old question before displaying the next, including another item with identical text.
  useLayoutEffect(() => {
    setResult(null); setError(null); setStatus('idle'); setLevel(0);
    return () => {
      const op = active.current;
      active.current = null;
      if (op) dispose(op);
    };
  }, [expectedText, questionKey]);

  const reset = () => {
    if (active.current) end(active.current);
    else { setResult(null); setError(null); setStatus('idle'); }
  };
  return { status, error, result, level, start, stop, reset, advanceResult };
}
