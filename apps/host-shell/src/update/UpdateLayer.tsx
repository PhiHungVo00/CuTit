import { useSyncExternalStore } from 'react';
import { engine } from './start';
import { ForcedUpdate } from './ForcedUpdate';
import { ForcedOfflineBanner, UpdatePrompt } from './UpdatePrompt';

function deferAnd(close: () => void) {
  return () => {
    // Don't fall back to another prompt for this version when leaving an intermediate state.
    engine.snooze();
    close();
  };
}

/**
 * Lớp giao diện cập nhật (chunk lười, chỉ bản production). Route được DeferredUpdateLayer báo cho engine
 * ngay cả khi chunk này chưa tải xong.
 */
export default function UpdateLayer() {
  const view = useSyncExternalStore(engine.subscribe, engine.getView);

  if (view.forced) return <ForcedUpdate onUpdate={() => void engine.runForced()} errorKey={view.error} percent={view.progress} applying={view.applying} card={view.card} />;
  return (
    <>
      {view.forcedOffline && <ForcedOfflineBanner />}
      {view.card ? (
        <UpdatePrompt kind="apk" card={view.card} onLater={view.card.kind === 'ready' ? engine.snooze : deferAnd(engine.dismissCard)} />
      ) : view.ready ? (
        <UpdatePrompt kind="ready" onPrimary={() => void view.ready?.()} />
      ) : view.progress !== null ? (
        <UpdatePrompt kind="downloading" percent={view.progress} />
      ) : view.applying ? (
        <UpdatePrompt kind="applying" />
      ) : view.error ? (
        <UpdatePrompt
          kind="error"
          errorKey={view.error}
          onPrimary={view.error === 'webNotReady' ? () => void engine.runSoft() : undefined}
          onLater={deferAnd(engine.dismissError)}
        />
      ) : view.webReload ? (
        <UpdatePrompt kind="webReload" onPrimary={() => void engine.runSoft()} onLater={deferAnd(engine.dismissWebRefresh)} />
      ) : view.soft ? (
        <UpdatePrompt
          kind="soft"
          version={view.soft.latestVersion}
          notes={view.soft.notes}
          onPrimary={() => void engine.runSoft()}
          onLater={engine.snooze}
        />
      ) : null}
    </>
  );
}
