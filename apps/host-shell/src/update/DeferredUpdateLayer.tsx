import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isAudioBusy, onAudioBusyChange } from '@vietlearning/shared/audio/focus';
import { useDeferredWidget } from '../components/useDeferredWidget';
import { useUiLanguage } from '@vietlearning/state';
import { useT } from '../i18n';
import { isBusy } from './busy';
import { detectChannel } from './channel';
import { readUpdateLoader, subscribeUpdateLoader, updateBuild } from './loadUpdates';
import { activeMaintenanceOf, hasSavedRequirement, nextMaintenanceDelayMs, readSavedServiceStatus } from './storage';

const loadLayer = () => import('./UpdateLayer');
const loadServiceBanner = () => import('../notice/ServiceBanner');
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
  const lang = useUiLanguage();
  const english = lang === 'en';
  const [nowTick, setNowTick] = useState(() => Date.now());
  useLayoutEffect(() => engine?.setPath(pathname), [engine, pathname]);

  // Sau khi engine đã tải, nó quyết định theo kết quả kiểm, mạng, route và âm thanh.
  // Trong lúc chờ engine, giữ yêu cầu 426 hoặc kết quả kiểm đã lưu từ lần trước.
  const channel = detectChannel();
  const knownRequired = !engine && (pending !== null || hasSavedRequirement(updateBuild, channel));
  const idle = !audioBusy && !isBusy(pathname);
  const forced = view?.forced ?? (knownRequired && online && idle);
  const forcedOffline = view?.forcedOffline ?? (knownRequired && !online);

  const service = view?.response
    ? { maintenance: view.response.maintenance ?? null, aiPaused: view.response.aiPaused === true }
    : readSavedServiceStatus(channel);
  const startsAt = service.maintenance?.startsAt ?? null;
  const endsAt = service.maintenance?.endsAt ?? null;
  const activeMaintenance = activeMaintenanceOf(service.maintenance, nowTick);
  const maintenanceText = activeMaintenance ? activeMaintenance.message[english ? 'en' : 'vi'] : null;
  const showServiceBanner = !forced && (Boolean(maintenanceText) || service.aiPaused);

  useEffect(() => {
    const bump = () => setNowTick(Date.now());
    const onVisible = () => {
      if (document.visibilityState === 'visible') bump();
    };
    document.addEventListener('visibilitychange', onVisible);
    const delay = nextMaintenanceDelayMs(startsAt, endsAt, Date.now());
    const timer = delay === null ? undefined : window.setTimeout(bump, delay);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [startsAt, endsAt, nowTick]);

  const { Component: UpdateLayer, failed: layerFailed } = useDeferredWidget(loadLayer, ready || forced, online);
  const { Component: ServiceBanner } = useDeferredWidget(loadServiceBanner, showServiceBanner, true);
  const serviceNode = showServiceBanner && ServiceBanner ? (
    <ServiceBanner maintenanceText={maintenanceText} aiPaused={service.aiPaused} padTop={online && !forcedOffline} />
  ) : null;

  if (engine && UpdateLayer) {
    if (!serviceNode) return <UpdateLayer />;
    return forcedOffline ? (
      <div>
        <UpdateLayer />
        {serviceNode}
      </div>
    ) : (
      <>
        {serviceNode}
        <UpdateLayer />
      </>
    );
  }
  if (forced && online && idle) return <UpdateRecovery failed={engineFailed || layerFailed} english={english} />;
  if (forcedOffline) {
    const offlineNode = (
      <div className="offline-banner" role="status">
        {english ? "Update needed when you're online · Downloaded lessons still work" : 'Cần cập nhật khi có mạng · Bài đã tải vẫn học được'}
      </div>
    );
    return serviceNode ? <div>{offlineNode}{serviceNode}</div> : offlineNode;
  }
  return serviceNode;
}

export default DeferredUpdateLayer;
