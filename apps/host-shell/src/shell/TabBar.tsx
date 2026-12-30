import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CuIcon } from '@vietlearning/ui/cu-icon';
import { playSfx } from '../audio/lazyAudio';
import { useT } from '../i18n';
import { isNativeApp } from '../native/platform';
import { prefetchPath } from '../routes';
import { TAB_HOME, TAB_IDS, tabOf, type TabId } from './navMap';
import { useTransitionNavigate } from './useTransitionNavigate';

// Icon nhiều màu nằm sẵn trong index.html (symbol cu-*): không vào gói JS đầu
const ICON: Record<TabId, string> = { hoc: 'book', 'luyen-tap': 'repeat', 'cu-tit': 'chat', 'ban-be': 'people', 'ho-so': 'user' };
const LABEL = { hoc: 'learn', 'luyen-tap': 'tabPractice', 'cu-tit': 'tabCuTit', 'ban-be': 'tabFriends', 'ho-so': 'tabProfile' } as const;

/** Thanh 5 tab: Học · Luyện tập · Cu Tít · Bạn bè · Hồ sơ. Tab sáng theo bản đồ route (tabOf), không theo đường dẫn khớp tuyệt đối. */
export function TabBar({ online = true }: { online?: boolean }) {
  const t = useT();
  const location = useLocation();
  const { pathname } = location;
  const active = tabOf(pathname);
  const go = useTransitionNavigate();
  const intent = useRef<AbortController>();
  const [pending, setPending] = useState<TabId>();
  const [delay, setDelay] = useState<'loading' | 'connectionSlow'>();
  // Back, liên kết trong bài và điều hướng từ thông báo cũng thay thế lần chạm cũ.
  useLayoutEffect(() => {
    setPending(undefined);
    return () => intent.current?.abort();
  }, [location]);
  useEffect(() => {
    setDelay(undefined);
    if (!pending || !online) return;
    // Đợi đủ lâu mới báo; chỉ dùng ước lượng cục bộ của trình duyệt, không gọi thử mạng.
    const timer = window.setTimeout(() => {
      if (!navigator.onLine) return;
      const net = (navigator as Navigator & { connection?: { effectiveType?: string; rtt?: number } }).connection;
      const slow = net?.effectiveType === 'slow-2g' || net?.effectiveType === '2g' || (net?.rtt ?? 0) >= 1000;
      setDelay(slow ? 'connectionSlow' : 'loading');
    }, 800);
    return () => window.clearTimeout(timer);
  }, [pending, online]);
  return (
    <div className="cu tabs-host">
    <aside className="rail">
    <div className="brand">
      <img className="emblem" src="/icons/emblem-114.webp" alt="" width={38} height={38} loading="lazy" />
      Cu Tít
    </div>
    <span className="rail-sub">{t('railSub')}</span>
    <nav className="tabbar" aria-label={t('mainNav')}>
      {TAB_IDS.map((id) => (
        <Link
          key={id}
          to={TAB_HOME[id]}
          data-tour={`tab-${id}`}
          className="nav-btn"
          aria-current={active === id ? 'page' : undefined}
          aria-busy={pending === id || undefined}
          onPointerDown={() => prefetchPath(TAB_HOME[id])}
          onFocus={() => prefetchPath(TAB_HOME[id])}
          onClick={(e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            intent.current?.abort();
            if (pending !== id || pathname === TAB_HOME[id]) setDelay(undefined);
            if (pathname === TAB_HOME[id]) return setPending(undefined);
            if (active !== id) playSfx('chuyen-tab');
            if (!isNativeApp) {
              intent.current = new AbortController();
              setPending(id);
            }
            go(TAB_HOME[id], intent.current?.signal);
          }}
        >
          <span className="tab-icon">
            <CuIcon id={ICON[id]} />
          </span>
          <span>{t(LABEL[id])}</span>
        </Link>
      ))}
    </nav>
    </aside>
    <div aria-live="polite" aria-atomic="true" className="nav-delay">
      {online && pending && delay && <span>{t(delay)}</span>}
    </div>
    </div>
  );
}
