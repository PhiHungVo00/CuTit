import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { loaderOf } from '../routes';

/** navigate() có chuyển cảnh (tải chunk đích trước). Dùng cho thanh tab và các lối vào chính. */
export function useTransitionNavigate(): (to: string, signal?: AbortSignal) => void {
  const navigate = useNavigate();
  return useCallback((to: string, signal?: AbortSignal) => {
    void import('./viewTransition').then(
      ({ navigateWithTransition }) => navigateWithTransition(navigate, to, loaderOf(to), undefined, signal),
      () => { if (!signal?.aborted) navigate(to); }
    );
  }, [navigate]);
}
