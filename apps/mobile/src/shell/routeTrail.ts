/**
 * Ghi tối đa 5 đường dẫn gần nhất và lỗi màn hình gần nhất để đính kèm khi mở
 * `/gop-y?loai=loi` — tương đương `apps/host-shell/src/shell/routeTrail.ts`.
 */
const MAX_TRAIL = 5;
const trail: string[] = [];

export interface FeedbackErrorInfo {
  name: string;
  firstFrame: string;
}

let pendingError: FeedbackErrorInfo | undefined;

export function recordRoute(route: string): void {
  const path = route.split('?')[0] || '/';
  if (trail[trail.length - 1] === path) return;
  trail.push(path);
  if (trail.length > MAX_TRAIL) trail.shift();
}

export function recentRoutes(fallback: string): string[] {
  if (trail.length === 0) return [fallback];
  return [...trail];
}

export function captureScreenError(error: unknown): void {
  const name = error instanceof Error && error.name ? error.name : 'Error';
  const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : '';
  const firstFrame =
    stack
      .split('\n')
      .map(line => line.trim())
      .find(line => line.startsWith('at ') || line.includes('@'))
      ?.slice(0, 200) ?? '';
  pendingError = {
    name: name.slice(0, 80),
    firstFrame,
  };
}

export function getPendingScreenError(): FeedbackErrorInfo | undefined {
  return pendingError;
}

export function consumePendingScreenError(): FeedbackErrorInfo | undefined {
  const current = pendingError;
  pendingError = undefined;
  return current;
}
