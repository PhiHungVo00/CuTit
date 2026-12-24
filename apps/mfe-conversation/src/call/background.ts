export type SubscribeBackground = (onBackground: () => void) => () => void;

export function onCallBackground(onBackground: () => void, subscribeNative?: SubscribeBackground) {
  const visibility = () => { if (document.hidden) onBackground(); };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', onBackground);
  const removeNative = subscribeNative?.(onBackground);
  return () => {
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', onBackground);
    removeNative?.();
  };
}
