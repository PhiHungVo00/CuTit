import {
  BUNDLED, contentRevision, setContentSource, setLessonMinBuilds, setTestOutMinBuilds,
} from '../../../../packages/content/src/source';
import bundledRelease from '../../../../packages/content/src/data/release.json';
import type { Release } from './release';

const listeners = new Set<() => void>();
let version = bundledRelease.version;

export const bundledVersion = bundledRelease.version;
export const getContentVersion = () => version;
export { contentRevision };

export function subscribeContent(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function applyContent(release: Release | null) {
  if ((release?.manifest.version ?? bundledVersion) === version) return;
  setContentSource(release?.bundle ?? BUNDLED);
  if (release) {
    const units = Object.entries(release.manifest.units);
    setLessonMinBuilds(Object.fromEntries(units.flatMap(([, unit]) => Object.entries(unit.lessons))));
    setTestOutMinBuilds(Object.fromEntries(units.map(([id, unit]) => [id, unit.testOut])));
  } else {
    setLessonMinBuilds(bundledRelease.lessonMinBuilds);
    setTestOutMinBuilds(bundledRelease.testOutMinBuilds);
  }
  version = release?.manifest.version ?? bundledVersion;
  for (const listener of listeners) listener();
}

export function createIdleContentApply(isBusy: () => boolean) {
  let pending: Release | null | undefined;
  function flush() {
    if (pending === undefined || isBusy()) return;
    const next = pending;
    pending = undefined;
    applyContent(next);
  }
  return {
    flush,
    offer(release: Release | null) {
      pending = release;
      flush();
    },
  };
}
