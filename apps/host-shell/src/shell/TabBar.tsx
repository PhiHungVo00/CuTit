import { useLayoutEffect, useRef, useState } from 'react';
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
export function TabBar() {
  const t = useT();
  const location = useLocation();
  const { pathname } = location;
  const active = tabOf(pathname);
  const go = useTransitionNavigate();
  const intent = useRef<AbortController>();
  const [pending, setPending] = useState<TabId>();
  // Back, liên kết trong bài và điều hướng từ thông báo cũng thay thế lần chạm cũ.
  useLayoutEffect(() => {
    setPending(undefined);
    return () => intent.current?.abort();
  }, [location]);
  return (
    <div className="cu tabs-host">
    <aside className="rail">
    <div className="brand">
      <span className="emblem">
        <CuIcon id="logo" />
      </span>
      Cu Tít
    </div>
    <span className="rail-sub">{t('railSub')}</span>
    <nav className="tabbar" aria-label={t('mainNav')}>
      {TAB_IDS.map((id) => (
        <Link
          key={id}
          to={TAB_HOME[id]}
          className="nav-btn"
          aria-current={active === id ? 'page' : undefined}
          aria-busy={pending === id || undefined}
          onPointerDown={() => prefetchPath(TAB_HOME[id])}
          onFocus={() => prefetchPath(TAB_HOME[id])}
          onClick={(e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            intent.current?.abort();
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
    </div>
  );
}
