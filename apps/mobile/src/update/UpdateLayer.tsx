import { useSyncExternalStore, type ReactNode } from 'react';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ForcedUpdate } from './ForcedUpdate';
import { engine } from './start';
import { UpdateModalOpen } from './updateModal';
import { ForcedOfflineBanner, UpdatePrompt } from './UpdatePrompt';

function deferAnd(close: () => void) {
  return () => {
    engine.snooze();
    close();
  };
}

export function UpdateLayer({ children }: { children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const view = useSyncExternalStore(engine.subscribe, engine.getView);

  const modal = view.forced ? (
    <ForcedUpdate
      onUpdate={() => void engine.runForced()}
      errorKey={view.error}
      percent={view.progress}
      applying={view.applying}
      card={view.card}
    />
  ) : view.card ? (
    <UpdatePrompt
      kind="apk"
      card={view.card}
      onLater={view.card.kind === 'ready' ? engine.snooze : deferAnd(engine.dismissCard)}
    />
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
  ) : view.soft ? (
    <UpdatePrompt
      kind="soft"
      version={view.soft.latestVersion}
      notes={view.soft.notes}
      onPrimary={() => void engine.runSoft()}
      onLater={engine.snooze}
    />
  ) : null;

  const showOfflineBanner = !view.forced && view.forcedOffline;

  return (
    <SafeAreaInsetsContext.Provider value={showOfflineBanner ? { ...insets, top: 0 } : insets}>
      {showOfflineBanner ? <ForcedOfflineBanner topInset={insets.top} /> : null}
      <UpdateModalOpen.Provider value={modal !== null}>{children}</UpdateModalOpen.Provider>
      {modal}
    </SafeAreaInsetsContext.Provider>
  );
}

export default UpdateLayer;
