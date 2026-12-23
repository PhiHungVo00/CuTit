import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { isAudioBusy, onAudioBusyChange } from '@vietlearning/shared/audio/focus';
import { useDeferredWidget } from '../components/useDeferredWidget';
import { useUiLanguage } from '@vietlearning/state';
import { useT } from '../i18n';
import { isBusy } from './busy';
import { detectChannel } from './channel';
import { readUpdateLoader, subscribeUpdateLoader, updateBuild } from './loadUpdates';
import { hasSavedRequirement } from './storage';

const loadLayer = () => import('./UpdateLayer');
const noView = () => null;
const noSubscription = () => () => undefined;
const reload = () => window.location.reload();

function UpdateRecovery({ failed, english }: { failed: boolean; english: boolean }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby="update-recovery-title"
      className="update-recovery"
      onCancel={(event) => event.preventDefault()}
      style={{ color: 'var(--ct-ink)', background: 'var(--ct-canvas)', border: '1px solid var(--ct-line)', borderRadius: 16, padding: 24 }}
    >
      <h1 id="update-recovery-title">{english ? 'Update required' : 'Cần tải bản cập nhật'}</h1>
      {failed ? (
        <>
          <p>{t('chunkFailed')}</p>
          <button className="btn" onClick={reload}>{english ? 'Reload app' : 'Tải lại ứng dụng'}</button>
        </>
      ) : (
        <p role="status">{t('loading')}</p>
      )}
    </dialog>
  );
}

export function DeferredUpdateLayer({ ready, online, pathname }: { ready: boolean; online: boolean; pathname: string }) {
  const { engine, pending, failed: engineFailed } = useSyncExternalStore(subscribeUpdateLoader, readUpdateLoader);
  const view = useSyncExternalStore(engine?.subscribe ?? noSubscription, engine?.getView ?? noView);
  const audioBusy = useSyncExternalStore(onAudioBusyChange, isAudioBusy);
  const english = useUiLanguage() === 'en';
  useLayoutEffect(() => engine?.setPath(pathname), [engine, pathname]);

  // Sau khi engine đã tải, nó quyết định theo kết quả kiểm, mạng, route và âm thanh.
  // Trong lúc chờ engine, giữ yêu cầu 426 hoặc kết quả kiểm đã lưu từ lần trước.
  const knownRequired = !engine && (pending !== null || hasSavedRequirement(updateBuild, detectChannel()));
  const idle = !audioBusy && !isBusy(pathname);
  const forced = view?.forced ?? (knownRequired && online && idle);
  const forcedOffline = view?.forcedOffline ?? (knownRequired && !online);
  const { Component: UpdateLayer, failed: layerFailed } = useDeferredWidget(loadLayer, ready || forced, online);

  if (engine && UpdateLayer) return <UpdateLayer />;
  if (forced && online && idle) return <UpdateRecovery failed={engineFailed || layerFailed} english={english} />;
  if (forcedOffline) {
    return <div className="offline-banner" role="status">
      {english ? "Update needed when you're online · Downloaded lessons still work" : 'Cần cập nhật khi có mạng · Bài đã tải vẫn học được'}
    </div>;
  }
  return null;
}

export default DeferredUpdateLayer;
