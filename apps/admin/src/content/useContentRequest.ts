import { useEffect, useMemo, useState, type DependencyList } from 'react';

export function useContentRequest<T>(load: () => Promise<T> | undefined, deps: DependencyList, delay = 0) {
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => ({ load }), [...deps, attempt]);
  const [result, setResult] = useState<{ request: typeof request; data?: T; error?: unknown }>();
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void request.load()?.then(
        (data) => { if (active) setResult({ request, data }); },
        (error: unknown) => { if (active) setResult({ request, error }); },
      );
    }, delay);
    return () => { active = false; clearTimeout(timer); };
  }, [request, delay]);
  return { ...(result?.request === request ? result : undefined), retry: () => setAttempt((n) => n + 1) };
}
