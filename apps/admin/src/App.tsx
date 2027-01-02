import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminSessionInfo, StaffRoleValue } from '@vietlearning/contracts/api';
import { useI18n } from './i18n.js';
import { can, errorText, type SessionHandle } from './session.js';
import { UnsavedChangesProvider, useUnsaved } from './unsaved.js';
import { LoginPage } from './auth/LoginPage.js';
import { QueuePage } from './queue/QueuePage.js';
import { AuditPage } from './audit/AuditPage.js';
import { ChatReportPage } from './chatreports/ChatReportPage.js';
import { roleLabel } from './friendly.js';
import { OpsGlyph } from './ops.js';
import { contentApi, releaseApi } from './content/api.js';
import { canReviewContent } from './content/permissions.js';
import { AdminGuide, guideScope, type AdminGuideEntry, type AdminGuideTopic } from './AdminGuide.js';
import {
  buildNavTree,
  findRouteNodes,
  formatHash,
  parseHash,
  resolveRoute,
  routeEquals,
  routeKey,
  type AdminRoute,
  type NavSection,
  type SectionId,
  type TabId,
} from './navigation.js';
import { OverviewPage } from './overview/OverviewPage.js';
import { badgeCounts, useWorkSummary } from './overview/useWorkSummary.js';

const PrivateEventsPage = import.meta.env.VITE_PRIVATE_EVENTS_ENABLED === 'true'
  ? lazy(() => import('./content/PrivateEventsWorkspace.js').then((m) => ({ default: m.PrivateEventsWorkspace }))) : null;
const StaffPage = lazy(() => import('./staff/StaffPage.js').then((m) => ({ default: m.StaffPage })));
const BroadcastsPage = lazy(() => import('./broadcasts/BroadcastsPage.js').then((m) => ({ default: m.BroadcastsPage })));
const ContentListPage = lazy(() => import('./content/ContentListPage.js').then((module) => ({ default: module.ContentListPage })));
const MetricsPage = lazy(() => import('./metrics/MetricsPage.js').then((module) => ({ default: module.MetricsPage })));
const SettingsPage = lazy(() => import('./settings/SettingsPage.js').then((module) => ({ default: module.SettingsPage })));
const UnitLessonPage = lazy(() => import('./content/UnitLessonPage.js').then((module) => ({ default: module.UnitLessonPage })));
const UsersPage = lazy(() => import('./users/UsersPage.js').then((module) => ({ default: module.UsersPage })));
const ChatGroupsPage = lazy(() => import('./chatreports/ChatGroupsPage.js').then((module) => ({ default: module.ChatGroupsPage })));
const JobsPage = lazy(() => import('./jobs/JobsPage.js').then((module) => ({ default: module.JobsPage })));
const PublishPage = lazy(() => import('./content/PublishPage.js').then((module) => ({ default: module.PublishPage })));
const ImportPage = lazy(() => import('./content/import/ImportPage.js').then((module) => ({ default: module.ImportPage })));
const AudioPage = lazy(() => import('./content/audio/AudioPage.js').then((module) => ({ default: module.AudioPage })));

type Phase =
  | { t: 'boot' }
  | { t: 'bootError'; message: string }
  | { t: 'login'; notice?: 'expired' | 'loggedOut' }
  | { t: 'main'; info: AdminSessionInfo };

const EMPTY_ROLES: readonly StaffRoleValue[] = [];

function topicForRoute(route: AdminRoute): AdminGuideTopic {
  switch (route.tab) {
    case 'viec-can-lam': return 'overview';
    case 'so-lieu': return 'metrics';
    case 'soan':
      if (route.sub === 'kho-hoc-lieu') return 'content';
      if (route.sub === 'tieng-con-thieu') return 'audio-coverage';
      if (route.sub === 'nhap-xuat') return 'import';
      return 'units';
    case 'duyet':
      return route.sub === 'tieng-cho-nghe' ? 'audio-queue' : 'content-review';
    case 'phat-hanh': return 'release';
    case 'gop-y': return 'queue';
    case 'bao-cao': return 'chat';
    case 'nhom-chat': return 'chat';
    case 'tai-khoan': return 'users';
    case 'thong-bao': return 'broadcasts';
    case 'su-kien': return 'events';
    case 'tinh-nang': return 'settings-features';
    case 'bao-tri': return 'settings-maintenance';
    case 'nhan-vien': return 'staff';
    case 'lich-su':
      return route.sub === 'viec-nen' ? 'jobs' : 'audit';
  }
}

function sectionDefaultTopic(section: SectionId): AdminGuideTopic {
  switch (section) {
    case 'tong-quan': return 'overview';
    case 'bai-hoc': return 'units';
    case 'can-xu-ly': return 'queue';
    case 'nguoi-hoc': return 'users';
    case 'he-thong': return 'settings-features';
  }
}

function tabDefaultTopic(tab: TabId): AdminGuideTopic {
  switch (tab) {
    case 'viec-can-lam': return 'overview';
    case 'so-lieu': return 'metrics';
    case 'soan': return 'units';
    case 'duyet': return 'content-review';
    case 'phat-hanh': return 'release';
    case 'gop-y': return 'queue';
    case 'bao-cao': return 'chat';
    case 'nhom-chat': return 'chat';
    case 'tai-khoan': return 'users';
    case 'thong-bao': return 'broadcasts';
    case 'su-kien': return 'events';
    case 'tinh-nang': return 'settings-features';
    case 'bao-tri': return 'settings-maintenance';
    case 'nhan-vien': return 'staff';
    case 'lich-su': return 'audit';
  }
}

function clearLocationHash() {
  try {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  } catch {
    /* ignore */
  }
}

function writeHash(hash: string, replace: boolean) {
  try {
    if (replace) window.history.replaceState(null, '', hash);
    else window.history.pushState(null, '', hash);
  } catch {
    window.location.hash = hash;
  }
}

/**
 * Khung trang quản trị. Khởi động: thử khôi phục phiên từ cookie refresh (tải lại trang không hỏi lại mã).
 * Phiên chấm dứt giữa chừng (refresh hỏng) ⇒ `handle.onExpired` ⇒ về màn đăng nhập kèm thông báo.
 */
export function App({ handle }: { handle: SessionHandle }) {
  return (
    <UnsavedChangesProvider>
      <AppInner handle={handle} />
    </UnsavedChangesProvider>
  );
}

/** Hộp thoại modal thật (lớp trên cùng), Esc không đóng được. */
function ReauthDialog({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }, []);
  return <dialog ref={ref} className="ops-reauth-backdrop" aria-label={label} onCancel={(event) => event.preventDefault()}
    onClose={(event) => { if (event.currentTarget.isConnected) event.currentTarget.showModal?.(); }}>{children}</dialog>;
}

function Badge({ badge, label }: { badge: { count: number; plus: boolean }; label: string }) {
  const text = badge.count > 99 ? '99+' : `${badge.count}${badge.plus ? '+' : ''}`;
  return (
    <span className="ops-nav-badge" aria-label={label}>
      {text}
    </span>
  );
}

function AppInner({ handle }: { handle: SessionHandle }) {
  const { t, toggle } = useI18n();
  const unsaved = useUnsaved();
  const { client } = handle;
  const content = useMemo(() => contentApi(client), [client]);
  const releases = useMemo(() => releaseApi(client), [client]);
  const [phase, setPhase] = useState<Phase>({ t: 'boot' });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthError, setReauthError] = useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [route, setRoute] = useState<AdminRoute | null>(null);
  const [releaseTarget, setReleaseTarget] = useState<string>();
  const [reviewRequest, setReviewRequest] = useState(0);
  const lastHashRef = useRef('');
  const treeRef = useRef<NavSection[]>([]);
  const curRef = useRef<AdminRoute | null>(null);

  const hasPrivateEvents = Boolean(PrivateEventsPage);
  const roles = phase.t === 'main' ? phase.info.roles : EMPTY_ROLES;
  const tree = useMemo(
    () => (phase.t === 'main' ? buildNavTree(phase.info.roles, hasPrivateEvents, t) : []),
    [phase, hasPrivateEvents, t]
  );
  treeRef.current = tree;

  const summary = useWorkSummary(client, roles, phase.t === 'main' && tree.length > 0);
  const badges = useMemo(() => badgeCounts(summary.cards), [summary.cards]);

  const applyRoute = useCallback((next: AdminRoute, options?: { replace?: boolean; keepTarget?: boolean; reviewBump?: boolean }) => {
    const nextHash = formatHash(next);
    lastHashRef.current = nextHash;
    writeHash(nextHash, Boolean(options?.replace));
    setMenuOpen(false);
    if (!options?.keepTarget) setReleaseTarget(undefined);
    if (options?.reviewBump) setReviewRequest((request) => request + 1);
    else if (next.tab !== 'duyet' || next.sub !== 'noi-dung') setReviewRequest(0);
    setRoute(next);
  }, []);

  const navigate = useCallback((target: AdminRoute, options?: { keepTarget?: boolean; reviewBump?: boolean }) => {
    const resolved = resolveRoute(treeRef.current, target);
    if (!resolved) return;
    if (routeEquals(resolved, curRef.current)) {
      if (options?.reviewBump) setReviewRequest((request) => request + 1);
      setMenuOpen(false);
      return;
    }
    unsaved.confirmDiscard(() => applyRoute(resolved, options));
  }, [applyRoute, unsaved]);

  // Đồng bộ hash ban đầu khi vào phiên (hoặc đổi người dùng): hash không có quyền sẽ tự chuyển về thẻ hợp lệ.
  useEffect(() => {
    if (phase.t !== 'main') return;
    if (tree.length === 0) return;
    if (route !== null) {
      const normalized = resolveRoute(tree, route);
      if (normalized && !routeEquals(normalized, route)) {
        applyRoute(normalized, { replace: true });
      }
      return;
    }
    const rawHash = window.location.hash;
    const resolved = resolveRoute(tree, parseHash(rawHash));
    if (!resolved) return;
    const canonical = formatHash(resolved);
    lastHashRef.current = canonical;
    if (rawHash !== canonical) writeHash(canonical, true);
    setRoute(resolved);
  }, [phase, tree, route, applyRoute]);

  // Lắng nghe Back/Forward và người dùng tự sửa hash trên thanh địa chỉ — luôn đi qua unsaved.confirmDiscard.
  useEffect(() => {
    const onHashOrPop = () => {
      if (phaseRef.current.t !== 'main') return;
      const activeTree = treeRef.current;
      if (activeTree.length === 0) return;
      const rawHash = window.location.hash;
      if (rawHash === lastHashRef.current) return;
      const resolved = resolveRoute(activeTree, parseHash(rawHash));
      if (!resolved) return;
      const current = curRef.current;
      if (routeEquals(resolved, current)) {
        const canonical = formatHash(resolved);
        lastHashRef.current = canonical;
        if (rawHash !== canonical) writeHash(canonical, true);
        return;
      }
      if (current && unsaved.hasDirty()) {
        const currentHash = formatHash(current);
        lastHashRef.current = currentHash;
        writeHash(currentHash, true);
        unsaved.confirmDiscard(() => applyRoute(resolved, { replace: false }));
        return;
      }
      const canonical = formatHash(resolved);
      applyRoute(resolved, { replace: rawHash !== canonical });
    };
    window.addEventListener('hashchange', onHashOrPop);
    window.addEventListener('popstate', onHashOrPop);
    return () => {
      window.removeEventListener('hashchange', onHashOrPop);
      window.removeEventListener('popstate', onHashOrPop);
    };
  }, [applyRoute, unsaved]);

  const boot = useCallback(async () => {
    setPhase({ t: 'boot' });
    try {
      if (!(await client.restore())) return setPhase({ t: 'login' });
      setPhase({ t: 'main', info: await client.session() });
    } catch (e) {
      // `session-expired` đã được onExpired xử lý (đổi sang màn đăng nhập)
      setPhase((p) => (p.t === 'login' ? p : { t: 'bootError', message: errorText(t, e) }));
    }
  }, [client, t]);

  useEffect(() => {
    void boot();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => handle.onExpired(() => {
    if (phaseRef.current.t === 'main' && unsaved.hasDirty()) {
      setReauthOpen(true);
      return;
    }
    setReauthOpen(false);
    setMenuOpen(false);
    setReviewRequest(0);
    setRoute(null);
    lastHashRef.current = '';
    setPhase({ t: 'login', notice: 'expired' });
  }), [handle, unsaved]);

  const finishLogin = useCallback(async () => {
    try {
      const info = await client.session();
      setRoute(null);
      setPhase({ t: 'main', info });
    } catch (e) {
      setPhase({ t: 'bootError', message: errorText(t, e) });
    }
  }, [client, t]);

  const finishReauth = useCallback(async () => {
    try {
      const info = await client.session();
      const current = phaseRef.current;
      setReauthError(undefined);
      setReauthOpen(false);
      if (current.t === 'main' && current.info.userIdShort !== info.userIdShort) {
        unsaved.clearAll();
        setMenuOpen(false);
        setRoute(null);
        setReleaseTarget(undefined);
        setReviewRequest(0);
        lastHashRef.current = '';
        clearLocationHash();
      }
      setPhase({ t: 'main', info });
    } catch (e) {
      // Giữ nguyên màn đang soạn và hộp đăng nhập; chỉ báo lỗi để thử lại.
      setReauthError(errorText(t, e));
    }
  }, [client, t, unsaved]);

  const discardAndLogin = () => {
    unsaved.clearAll();
    setReauthOpen(false);
    setMenuOpen(false);
    setRoute(null);
    setReleaseTarget(undefined);
    setReviewRequest(0);
    lastHashRef.current = '';
    clearLocationHash();
    setPhase({ t: 'login', notice: 'expired' });
  };

  const doLogout = async () => {
    try {
      await client.logout();
    } catch {
      /* mạng lỗi vẫn thoát ở máy này; cookie sẽ tự hết hạn */
    }
    unsaved.clearAll();
    setReauthOpen(false);
    setMenuOpen(false);
    setRoute(null);
    setReleaseTarget(undefined);
    setReviewRequest(0);
    lastHashRef.current = '';
    clearLocationHash();
    setPhase({ t: 'login', notice: 'loggedOut' });
  };

  const logout = () => {
    unsaved.confirmDiscard(() => void doLogout());
  };

  // Màn đăng nhập tự mang khung rail + hero (AccessFrame), không nằm trong `.shell`
  if (phase.t === 'login')
    return <LoginPage client={client} notice={phase.notice === 'expired' ? t('noticeExpired') : phase.notice === 'loggedOut' ? t('noticeLoggedOut') : undefined} onDone={() => void finishLogin()} />;

  let body;
  if (phase.t === 'boot') body = <p role="status" className="center muted">{t('loading')}</p>;
  else if (phase.t === 'bootError')
    body = (
      <main className="card narrow">
        <h1>{t('appName')}</h1>
        <p role="alert" className="error">{phase.message}</p>
        <Button size="lg" onClick={() => void boot()}>{t('retry')}</Button>
      </main>
    );
  else {
    const mayReview = canReviewContent(roles);
    const sessionControls = (
      <div className="ops-rail-note">
        <span className="small">{t('signedInAs', { roles: roles.map((r) => roleLabel(t, r)).join(', ') })}</span>
        <button type="button" className="rail-btn rail-btn-out" onClick={() => void logout()}>
          {t('logout')}
        </button>
        <button type="button" className="rail-btn" onClick={toggle} lang={t('langSwitch') === 'English' ? 'en' : 'vi'}>
          {t('langSwitch')}
        </button>
      </div>
    );

    const cur = route ? resolveRoute(tree, route) : resolveRoute(tree, parseHash(window.location.hash));
    curRef.current = cur;
    const nodes = cur ? findRouteNodes(tree, cur) : null;

    if (!cur || !nodes) return (
      <main className="shell">
        <div className="card narrow">
          <h1>{t('appName')}</h1>
          <p role="status">{t('noWorkspace')}</p>
          {sessionControls}
        </div>
      </main>
    );

    const { section: activeSection, tab: activeTab, sub: activeSub } = nodes;
    const badgeLabel = (b: { count: number; plus: boolean }) =>
      t(b.plus ? 'navBadgeCountPlus' : 'navBadgeCount', { n: b.count > 99 ? 99 : b.count });

    const openReleaseItem = (id: string) => {
      const target: AdminRoute = id === 'vi-a1' || /^u\d/.test(id)
        ? { section: 'bai-hoc', tab: 'soan', sub: 'lo-trinh' }
        : { section: 'bai-hoc', tab: 'soan', sub: 'kho-hoc-lieu' };
      setReleaseTarget(id);
      setReviewRequest(0);
      applyRoute(target, { keepTarget: true });
    };

    const guideEntries: AdminGuideEntry[] = [];
    for (const sec of tree) {
      guideEntries.push({
        id: `sec-${sec.id}`,
        label: sec.label,
        selector: `[data-admin-guide="nav-sec-${sec.id}"]`,
        topic: sectionDefaultTopic(sec.id),
      });
      if (sec.id === activeSection.id && sec.tabs.length > 1) {
        for (const tab of sec.tabs) {
          guideEntries.push({
            id: `tab-${sec.id}-${tab.id}`,
            label: tab.label,
            selector: `[data-admin-guide="nav-tab-${sec.id}-${tab.id}"]`,
            topic: tabDefaultTopic(tab.id),
          });
        }
      }
    }

    const locked = reauthOpen ? { inert: '', style: { visibility: 'hidden' as const } } : {};
    const contentKey = `${phase.info.userIdShort}:${routeKey(cur)}`;
    const showEyebrow = activeSection.tabs.length > 1;
    const currentLabel = activeSub ? `${activeTab.label} · ${activeSub.label}` : activeTab.label;

    return (
      <div className="ops-wrap">
        <aside className="ops-rail" {...locked}>
          <div className="ops-rail-bar">
            <div className="ops-brand">
              <span aria-hidden="true"><img src="/cutit-logo.png" width={44} height={44} alt="" /></span>
              <div><b>Cu Tít</b><small>{t('railBrandSub')}</small></div>
            </div>
            <button
              type="button"
              className="ops-menu-toggle"
              aria-expanded={menuOpen}
              aria-controls="ops-rail-drawer"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <OpsGlyph name="sliders" />
              <span>{t('navMenu')}</span>
            </button>
          </div>
          <div id="ops-rail-drawer" className={menuOpen ? 'ops-rail-drawer is-open' : 'ops-rail-drawer'}>
            <nav id="ops-nav" className="ops-nav-tree" aria-label={t('appName')}>
              {tree.map((sec) => {
                const isActiveSection = sec.id === activeSection.id;
                const hasMultipleTabs = sec.tabs.length > 1;
                const secBadge = badges.sections[sec.id];
                const firstTab = sec.tabs[0]!;
                const target: AdminRoute = firstTab.subs[0]
                  ? { section: sec.id, tab: firstTab.id, sub: firstTab.subs[0].id }
                  : { section: sec.id, tab: firstTab.id };

                return (
                  <div key={sec.id} className="ops-nav-section">
                    <button
                      type="button"
                      className={`ops-nav-sec-btn${isActiveSection ? ' is-active' : ''}`}
                      data-admin-guide={`nav-sec-${sec.id}`}
                      aria-current={isActiveSection && !hasMultipleTabs ? 'page' : undefined}
                      aria-expanded={hasMultipleTabs ? isActiveSection : undefined}
                      onClick={() => navigate(target)}
                    >
                      <OpsGlyph name={sec.icon} />
                      <span className="ops-nav-text">{sec.label}</span>
                      {secBadge && <Badge badge={secBadge} label={badgeLabel(secBadge)} />}
                    </button>
                    {isActiveSection && hasMultipleTabs && (
                      <div className="ops-nav-tabs" role="group" aria-label={sec.label}>
                        {sec.tabs.map((tab) => {
                          const isActiveTab = tab.id === activeTab.id;
                          const tabBadge = badges.tabs[tab.id];
                          const tabTarget: AdminRoute = tab.subs[0]
                            ? { section: sec.id, tab: tab.id, sub: tab.subs[0].id }
                            : { section: sec.id, tab: tab.id };
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              className="ops-nav-tab-btn"
                              data-admin-guide={`nav-tab-${sec.id}-${tab.id}`}
                              aria-current={isActiveTab ? 'page' : undefined}
                              onClick={() => navigate(tabTarget, { reviewBump: tab.id === 'duyet' })}
                            >
                              <OpsGlyph name={tab.icon} />
                              <span className="ops-nav-text">{tab.label}</span>
                              {tabBadge && <Badge badge={tabBadge} label={badgeLabel(tabBadge)} />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
            {sessionControls}
          </div>
        </aside>

        <main className="ops-main" {...locked}>
          <header className="ops-topbar">
            <div className="ops-topbar-title">
              {showEyebrow && <span className="ops-topbar-crumb">{activeSection.label}</span>}
              <h1 data-admin-guide="view">{activeTab.label}</h1>
            </div>
            <AdminGuide
              key={guideScope(phase.info)}
              info={phase.info}
              entries={guideEntries}
              current={topicForRoute(cur)}
              currentLabel={currentLabel}
              menuOpen={menuOpen}
              onMenuOpenChange={setMenuOpen}
              compact
            />
          </header>

          {activeSection.tabs.length > 1 && (
            <nav className="ops-tabs-mobile" aria-label={t('navSectionTabsLabel')}>
              {activeSection.tabs.map((tab) => {
                const tabBadge = badges.tabs[tab.id];
                const tabTarget: AdminRoute = tab.subs[0]
                  ? { section: activeSection.id, tab: tab.id, sub: tab.subs[0].id }
                  : { section: activeSection.id, tab: tab.id };
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={tab.id === activeTab.id ? 'page' : undefined}
                    onClick={() => navigate(tabTarget, { reviewBump: tab.id === 'duyet' })}
                  >
                    <span>{tab.label}</span>
                    {tabBadge && <Badge badge={tabBadge} label={badgeLabel(tabBadge)} />}
                  </button>
                );
              })}
            </nav>
          )}

          {activeTab.subs.length > 1 && (
            <nav className="ops-subtabs" aria-label={t('navSubTabsLabel')}>
              {activeTab.subs.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  aria-current={sub.id === activeSub?.id ? 'page' : undefined}
                  onClick={() => navigate({ section: activeSection.id, tab: activeTab.id, sub: sub.id }, { reviewBump: activeTab.id === 'duyet' && sub.id === 'noi-dung' })}
                >
                  {sub.label}
                </button>
              ))}
            </nav>
          )}

          {/* Khóa theo tài khoản và tuyến: người khác đăng nhập lại không thấy bản nháp cũ. */}
          <div key={contentKey} className="ops-swap">
            <Suspense fallback={<p role="status">{t('loading')}</p>}>
              {cur.tab === 'viec-can-lam' ? <OverviewPage summary={summary} onNavigate={(target) => navigate(target, { reviewBump: target.tab === 'duyet' && target.sub === 'noi-dung' })} /> :
                cur.tab === 'so-lieu' && can.viewMetrics(roles) ? <MetricsPage client={client} /> :
                cur.tab === 'soan' && cur.sub === 'lo-trinh' ? <UnitLessonPage api={content} roles={roles} exportJson={client.contentExport} initialUnitId={releaseTarget === 'vi-a1' ? undefined : releaseTarget} /> :
                cur.tab === 'soan' && cur.sub === 'kho-hoc-lieu' ? <ContentListPage api={content} roles={roles} initialItemId={releaseTarget} reviewRequest={0} /> :
                cur.tab === 'soan' && cur.sub === 'tieng-con-thieu' ? <AudioPage api={client} mayReview={mayReview} roles={roles} mode="coverage" /> :
                cur.tab === 'soan' && cur.sub === 'nhap-xuat' ? <ImportPage api={client} openContent={() => navigate({ section: 'bai-hoc', tab: 'soan', sub: 'kho-hoc-lieu' })} /> :
                cur.tab === 'duyet' && cur.sub === 'noi-dung' ? <ContentListPage api={content} roles={roles} initialItemId={releaseTarget} reviewRequest={reviewRequest + 1} /> :
                cur.tab === 'duyet' && cur.sub === 'tieng-cho-nghe' ? <AudioPage api={client} mayReview={mayReview} roles={roles} mode="queue" /> :
                cur.tab === 'phat-hanh' ? <PublishPage api={releases} canRollback={roles.includes('owner')} openItem={openReleaseItem} /> :
                cur.tab === 'gop-y' && can.viewQueue(roles) ? <QueuePage client={client} roles={roles} /> :
                cur.tab === 'bao-cao' && can.viewChatReports(roles) ? <ChatReportPage client={client} roles={roles} /> :
                cur.tab === 'nhom-chat' && can.viewChatReports(roles) ? <ChatGroupsPage client={client} /> :
                cur.tab === 'tai-khoan' && can.viewUsers(roles) ? <UsersPage client={client} roles={roles} /> :
                cur.tab === 'thong-bao' && roles.includes('owner') ? <BroadcastsPage client={client} /> :
                cur.tab === 'su-kien' && PrivateEventsPage ? <PrivateEventsPage client={client} canReview={mayReview} isOwner={roles.includes('owner')} /> :
                cur.tab === 'tinh-nang' && can.manageSettings(roles) ? <SettingsPage client={client} section="features" /> :
                cur.tab === 'bao-tri' && can.manageSettings(roles) ? <SettingsPage client={client} section="maintenance" /> :
                cur.tab === 'nhan-vien' && roles.includes('owner') ? <StaffPage client={client.staff} /> :
                cur.tab === 'lich-su' && cur.sub === 'nhat-ky' && can.viewAudit(roles) ? <AuditPage client={client} /> :
                cur.tab === 'lich-su' && cur.sub === 'viec-nen' && can.viewJobs(roles) ? <JobsPage client={client} /> :
                <OverviewPage summary={summary} onNavigate={(target) => navigate(target)} />}
            </Suspense>
          </div>
        </main>
        {reauthOpen && (
          <ReauthDialog label={t('loginTitle')}>
            <div className="ops-case ops-reauth-dialog">
              <div className="ops-case-inner">
                <LoginPage
                  embedded
                  client={client}
                  notice={t('noticeExpiredKeepDraft')}
                  onDone={() => void finishReauth()}
                />
                {reauthError && <p role="alert" className="error">{reauthError}</p>}
                <div className="row gap content-actions">
                  <Button type="button" variant="secondary" onClick={discardAndLogin}>
                    {t('unsavedDiscardAndLogin')}
                  </Button>
                </div>
              </div>
            </div>
          </ReauthDialog>
        )}
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="top">
        <strong>{t('appName')}</strong>
        <button type="button" className="linklike" onClick={toggle} lang={t('langSwitch') === 'English' ? 'en' : 'vi'}>
          {t('langSwitch')}
        </button>
      </header>
      {body}
    </div>
  );
}
