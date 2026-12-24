import { useLayoutEffect, useRef, useState } from 'react';
import type { GoogleCredential } from '@vietlearning/api-client/session';
import type { GoogleButtonOptions } from '@vietlearning/native';
import { useUiLanguage } from '@vietlearning/state';
import type { AuthDeps } from './deps';
import { useT } from './i18n';
import { Alert, authError } from './parts';

type Result = Parameters<GoogleButtonOptions['onCredential']>[0];
type Status = { kind: 'loading' | 'ready' } | { kind: 'error'; error: unknown };
type Nonce = { nonce: string; refreshAt: number; expiresAt: number };
const RETRY_MS = 5_000;

export function GoogleButton({ deps, busy, error, onCredential }: {
  deps: AuthDeps;
  busy: boolean;
  error: string | null;
  onCredential(result: GoogleCredential): Promise<boolean>;
}) {
  const t = useT();
  const locale = useUiLanguage();
  const frame = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const latest = useRef({ locale, busy, onCredential });
  const controls = useRef<{ redraw(): void; retry(): void; deliver(): void } | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [tokenError, setTokenError] = useState(false);

  useLayoutEffect(() => {
    latest.current = { locale, busy, onCredential };
    frame.current?.toggleAttribute('inert', busy);
    controls.current?.redraw();
    controls.current?.deliver();
  }, [locale, busy, onCredential]);

  useLayoutEffect(() => {
    const box = frame.current!;
    const el = target.current!;
    let stopped = false;
    let refreshing = false;
    let refreshAgain = false;
    let using = false;
    let queued: Result | undefined;
    let current: Nonce | undefined;
    let painted: { width: number; locale: GoogleButtonOptions['locale'] } | undefined;
    let paint: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let refreshError: unknown;

    function showError(error: unknown) {
      current = undefined;
      paint?.abort();
      el.replaceChildren();
      setStatus({ kind: 'error', error });
    }

    function schedule(at: number) {
      clearTimeout(retry);
      retry = setTimeout(() => void refresh(), Math.max(0, at - Date.now()));
    }

    async function draw(nonce: string) {
      const opts = { width: Math.max(1, Math.min(400, box.clientWidth)), locale: latest.current.locale };
      paint?.abort();
      const controller = new AbortController();
      paint = controller;
      try {
        await deps.renderGoogleButton(el, { ...opts, nonce, signal: controller.signal, onCredential: receive });
        if (!controller.signal.aborted) painted = opts;
      } finally {
        if (paint === controller) paint = undefined;
      }
    }

    async function refresh() {
      if (stopped || refreshing) return;
      refreshing = true;
      clearTimeout(retry);
      if (!current) setStatus({ kind: 'loading' });
      try {
        const session = await deps.session();
        if (stopped) return;
        const started = Date.now();
        const { nonce, expiresIn } = await session.googleNonce();
        if (stopped || refreshAgain) return;
        const next = { nonce, refreshAt: started + expiresIn * 500, expiresAt: started + expiresIn * 1000 };
        await draw(nonce);
        if (stopped || refreshAgain) return;
        current = next;
        refreshError = undefined;
        clearTimeout(expiry);
        expiry = setTimeout(() => showError(refreshError), Math.max(0, next.expiresAt - Date.now()));
        setStatus({ kind: 'ready' });
        schedule(next.refreshAt);
      } catch (err) {
        if (stopped || refreshAgain) return;
        refreshError = err;
        if (current && Date.now() < current.expiresAt) {
          schedule(Math.min(current.expiresAt, Date.now() + RETRY_MS));
        } else {
          clearTimeout(expiry);
          showError(err);
        }
      } finally {
        refreshing = false;
        if (!stopped && refreshAgain) {
          refreshAgain = false;
          void refresh();
        } else {
          redraw();
        }
      }
    }

    function redraw() {
      if (stopped || refreshing || paint || !current) return;
      const width = Math.max(1, Math.min(400, box.clientWidth));
      if (painted?.width === width && painted.locale === latest.current.locale) return;
      void draw(current.nonce).then(redraw, (err: unknown) => {
        if (!stopped) showError(err);
      });
    }

    function receive(result: Result) {
      if (stopped || using) return;
      queued = result;
      void deliver();
    }

    async function deliver() {
      if (stopped || using || latest.current.busy || !queued) return;
      const result = queued;
      queued = undefined;
      using = true;
      setTokenError('code' in result);
      try {
        if (!('code' in result) && !(await latest.current.onCredential(result))) return;
        if (stopped) return;
        // Token vừa dùng có thể đã tiêu nonce; lấy cái mới dù đăng nhập thất bại.
        current = undefined;
        clearTimeout(expiry);
        paint?.abort();
        el.replaceChildren();
        if (refreshing) refreshAgain = true;
        else void refresh();
      } finally {
        using = false;
      }
    }

    function visible() {
      if (document.visibilityState === 'visible' && current && Date.now() >= current.refreshAt) void refresh();
    }

    controls.current = { redraw, retry: () => { setTokenError(false); void refresh(); }, deliver: () => void deliver() };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(redraw);
    observer?.observe(box);
    if (!observer) window.addEventListener('resize', redraw);
    document.addEventListener('visibilitychange', visible);
    // StrictMode có thể dựng rồi dọn effect ngay trong cùng lượt.
    void Promise.resolve().then(refresh);
    return () => {
      stopped = true;
      paint?.abort();
      clearTimeout(retry);
      clearTimeout(expiry);
      observer?.disconnect();
      window.removeEventListener('resize', redraw);
      document.removeEventListener('visibilitychange', visible);
      el.replaceChildren();
      controls.current = null;
    };
  }, [deps]);

  const setupError = status.kind === 'error' ? authError(status.error, t, 'google') : null;
  const message = setupError ?? (tokenError ? t('errGoogleFailed') : error);
  return (
    <>
      <div ref={frame} className="google-web" style={{ minHeight: 48, width: '100%', display: 'grid', justifyItems: 'center', alignContent: 'center' }}>
        <div ref={target} />
        {status.kind === 'loading' && !busy && <span role="status">{t('googleLoading')}</span>}
      </div>
      {message && <Alert>{message}</Alert>}
      {setupError && <button type="button" className="quiet" disabled={busy} onClick={() => controls.current?.retry()}>{t('googleRetry')}</button>}
    </>
  );
}

