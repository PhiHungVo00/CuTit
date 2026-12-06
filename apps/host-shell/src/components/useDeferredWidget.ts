import { useEffect, useState, type ComponentType } from 'react';

export function useDeferredWidget<Props>(
  load: (() => Promise<{ default: ComponentType<Props> }>) | null,
  enabled: boolean,
  online: boolean
) {
  const [Component, setComponent] = useState<ComponentType<Props> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!load || !enabled || Component) return;
    let active = true;
    setFailed(false);
    void load().then(
      ({ default: Loaded }) => { if (active) setComponent(() => Loaded); },
      () => { if (active) setFailed(true); }
    );
    return () => { active = false; };
  }, [load, enabled, online, Component]);

  return { Component, failed };
}
