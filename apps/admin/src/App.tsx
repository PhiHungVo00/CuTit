import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminSessionInfo } from '@vietlearning/contracts/api';
import { useI18n } from './i18n.js';
import { can, errorText, type SessionHandle } from './session.js';
import { UnsavedChangesProvider, useUnsaved } from './unsaved.js';
import { LoginPage } from './auth/LoginPage.js';
import { QueuePage } from './queue/QueuePage.js';
import { AuditPage } from './audit/AuditPage.js';
import { ChatReportPage } from './chatreports/ChatReportPage.js';
import { roleLabel } from './friendly.js';
import { CardBookProp, OpsGlyph, type OpsIcon } from './ops.js';
import { contentApi, releaseApi } from './content/api.js';
import { canEditContent, canReviewContent } from './content/permissions.js';
import { ContentArtwork } from './content/ContentArtwork.js';
import { importCopy } from './content/import/copy.js';
import { AdminGuide, guideScope } from './AdminGuide.js';

const PrivateEventsPage = import.meta.env.VITE_PRIVATE_EVENTS_ENABLED === 'true'
  ? lazy(() => import('./content/PrivateEventsWorkspace.js').then((m) => ({ default: m.PrivateEventsWorkspace }))) : null;
const StaffPage = lazy(() => import('./staff/StaffPage.js').then((m) => ({ default: m.StaffPage })));
const BroadcastsPage = lazy(() => import('./broadcasts/BroadcastsPage.js').then((m) => ({ default: m.BroadcastsPage })));
const ContentListPage = lazy(() => import('./content/ContentListPage.js').then((module) => ({ default: module.ContentListPage })));
const MetricsPage = lazy(() => import('./metrics/MetricsPage.js').then((module) => ({ default: module.MetricsPage })));
const SettingsPage = lazy(() => import('./settings/SettingsPage.js').then((module) => ({ default: module.SettingsPage })));
const UnitLessonPage = lazy(() => import('./content/UnitLessonPage.js').then((module) => ({ default: module.UnitLessonPage })));
const UsersPage = lazy(() => import('./users/UsersPage.js').then((module) => ({ default: module.UsersPage })));
const JobsPage = lazy(() => import('./jobs/JobsPage.js').then((module) => ({ default: module.JobsPage })));
const PublishPage = lazy(() => import('./content/PublishPage.js').then((module) => ({ default: module.PublishPage })));
const ImportPage = lazy(() => import('./content/import/ImportPage.js').then((module) => ({ default: module.ImportPage })));
const AudioPage = lazy(() => import('./content/audio/AudioPage.js').then((module) => ({ default: module.AudioPage })));

type Phase = { t: 'boot' } | { t: 'bootError'; message: string } | { t: 'login'; notice?: 'expired' | 'loggedOut' } | { t: 'main'; info: AdminSessionInfo };
type View = 'metrics' | 'settings' | 'queue' | 'users' | 'staff' | 'broadcasts' | 'chat' | 'audit' | 'jobs' | 'content' | 'units' | 'audio' | 'release' | 'import' | 'events';
type NavEntry = { id: View; icon: OpsIcon; label: string; desc: string };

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

function AppInner({ handle }: { handle: SessionHandle }) {
  const { lang, t, toggle } = useI18n();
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
  const [view, setView] = useState<View>('queue');
  const [releaseTarget, setReleaseTarget] = useState<string>();
  const [reviewRequest, setReviewRequest] = useState(0);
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
    setPhase({ t: 'login', notice: 'expired' });
  }), [handle, unsaved]);

  const finishLogin = useCallback(async () => {
    try {
      setPhase({ t: 'main', info: await client.session() });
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
        setView('queue');
        setReleaseTarget(undefined);
        setReviewRequest(0);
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
    setView('queue');
    setReleaseTarget(undefined);
    setReviewRequest(0);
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
    setView('queue');
    setReleaseTarget(undefined);
    setReviewRequest(0);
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
    const { roles } = phase.info;
    const mayEdit = canEditContent(roles);
    const mayReview = canReviewContent(roles);
    const imports = importCopy(lang);
    const learning: NavEntry[] = mayEdit ? [
      { id: 'content', icon: 'book', label: t('navContent'), desc: t('heroContentDesc') },
      { id: 'units', icon: 'units', label: t('navUnits'), desc: t('heroUnitsDesc') },
      { id: 'audio', icon: 'audio', label: t('navAudio'), desc: t('heroAudioDesc') },
      { id: 'import', icon: 'import', label: imports.nav, desc: imports.intro },
    ] : [];
    if (mayEdit && mayReview) learning.push({ id: 'release', icon: 'stamp', label: t('navRelease'), desc: t('heroReleaseDesc') });
    const events: NavEntry[] = PrivateEventsPage && mayEdit
      ? [{ id: 'events', icon: 'calendar', label: t('navEvents'), desc: t('heroEventsDesc') }]
      : [];
    const operations: NavEntry[] = [];
    if (can.viewMetrics(roles)) operations.push({ id: 'metrics', icon: 'chart', label: t('navMetrics'), desc: t('heroMetricsDesc') });
    if (can.manageSettings(roles)) operations.push({ id: 'settings', icon: 'sliders', label: t('navSettings'), desc: t('heroSettingsDesc') });
    if (can.viewQueue(roles)) operations.push({ id: 'queue', icon: 'inbox', label: t('navQueue'), desc: t('heroQueueDesc') });
    if (can.viewUsers(roles)) operations.push({ id: 'users', icon: 'users', label: t('navUsers'), desc: t('heroUsersDesc') });
    if (roles.includes('owner')) operations.push({ id: 'staff', icon: 'lock', label: t('navStaff'), desc: t('heroStaffDesc') });
    if (roles.includes('owner')) operations.push({ id: 'broadcasts', icon: 'megaphone', label: t('navBroadcasts'), desc: t('heroBroadcastsDesc') });
    if (can.viewChatReports(roles)) operations.push({ id: 'chat', icon: 'chat', label: t('navChat'), desc: t('heroChatDesc') });
    if (can.viewAudit(roles)) operations.push({ id: 'audit', icon: 'history', label: t('navAudit'), desc: t('heroAuditDesc') });
    if (can.viewJobs(roles)) operations.push({ id: 'jobs', icon: 'jobs', label: t('navJobs'), desc: t('heroJobsDesc') });
    const groups = [
      { id: 'learning', label: t('navGroupLearning'), entries: learning },
      { id: 'events', label: t('navGroupEvents'), entries: events },
      { id: 'operations', label: t('navGroupOperations'), entries: operations },
    ].filter((group) => group.entries.length > 0);
    const nav = groups.flatMap((group) => group.entries);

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
    // Không gửi yêu cầu vào hàng chờ khi đăng nhập hoặc khôi phục một phiên không có quyền.
    const cur = nav.find((n) => n.id === view) ?? learning[0] ?? operations[0];
    if (!cur) return (
      <main className="shell">
        <div className="card narrow">
          <h1>{t('appName')}</h1>
          <p role="status">{t('noWorkspace')}</p>
          {sessionControls}
        </div>
      </main>
    );
    const section = groups.find((group) => group.entries.includes(cur));
    const illustrated = section?.id !== 'operations';
    const navigate = (id: View) => {
      if (id === cur.id) {
        setMenuOpen(false);
        return;
      }
      unsaved.confirmDiscard(() => {
        setMenuOpen(false);
        setReleaseTarget(undefined);
        setReviewRequest(0);
        setView(id);
      });
    };
    const openReview = () => {
      if (cur.id === 'content') {
        setMenuOpen(false);
        setReleaseTarget(undefined);
        setReviewRequest((request) => request + 1);
        return;
      }
      unsaved.confirmDiscard(() => {
        setMenuOpen(false);
        setReleaseTarget(undefined);
        setReviewRequest((request) => request + 1);
        setView('content');
      });
    };
    const openReleaseItem = (id: string) => {
      setReleaseTarget(id);
      setReviewRequest(0);
      setView(id === 'vi-a1' || /^u\d/.test(id) ? 'units' : 'content');
    };
    const locked = reauthOpen ? { inert: '', style: { visibility: 'hidden' as const } } : {};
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
            <p className="ops-rail-caption">{t('railCaption')}</p>
            <nav id="ops-nav" className="ops-nav-grouped" aria-label={t('appName')}>
              {groups.map((group) => (
                <div key={group.id} className="ops-nav-group" role="group" aria-labelledby={`ops-nav-${group.id}`}>
                  <p className="ops-nav-group-label" id={`ops-nav-${group.id}`}>{group.label}</p>
                  <div className="ops-nav-group-items">
                    {group.entries.map((n) => (
                      <button key={n.id} type="button" data-admin-guide={`nav-${n.id}`} aria-current={cur.id === n.id ? 'page' : undefined} onClick={() => navigate(n.id)}>
                        <OpsGlyph name={n.icon} />
                        <span>{n.label}</span>
                      </button>
                    ))}
                    {group.id === 'learning' && mayReview && (
                      <button type="button" className="ops-nav-review" onClick={openReview}>
                        <OpsGlyph name="check" />
                        <span>{t('navReview')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </nav>
            {sessionControls}
          </div>
        </aside>
        <main className="ops-main" {...locked}>
          <div className={`ops-hero${illustrated ? ' content-hero' : ''}`}>
            <div className="ops-hero-copy">
              <p className="eyebrow"><span className="ops-lamp" aria-hidden="true" />{section?.label}</p>
              <h1 data-admin-guide="view">{cur.label}</h1>
              <p className="ops-description">{cur.desc}</p>
            </div>
            <div className="ops-hero-illustration" aria-hidden="true">
              {illustrated ? <ContentArtwork scene={cur.id === 'release' ? 'release' : cur.id === 'units' ? 'lessons' : 'library'} /> : <CardBookProp />}
            </div>
          </div>
          <AdminGuide key={guideScope(phase.info)} info={phase.info} entries={nav} current={cur.id} menuOpen={menuOpen} onMenuOpenChange={setMenuOpen} />
          {/* Khóa theo tài khoản: người khác đăng nhập lại thì không thấy bản nháp của người trước. */}
          <div key={`${phase.info.userIdShort}:${cur.id}`} className="ops-swap">
            <Suspense fallback={<p role="status">{t('loading')}</p>}>
              {cur.id === 'content' ? <ContentListPage api={content} roles={roles} initialItemId={releaseTarget} reviewRequest={reviewRequest} /> :
                cur.id === 'units' ? <UnitLessonPage api={content} roles={roles} exportJson={client.contentExport} initialUnitId={releaseTarget === 'vi-a1' ? undefined : releaseTarget} /> :
                cur.id === 'import' ? <ImportPage api={client} openContent={() => navigate('content')} /> :
                cur.id === 'audio' ? <AudioPage api={client} mayReview={mayReview} /> :
                cur.id === 'events' && PrivateEventsPage ? <PrivateEventsPage client={client} canReview={mayReview} /> :
                cur.id === 'release' ? <PublishPage api={releases} canRollback={roles.includes('owner')} openItem={openReleaseItem} /> :
                cur.id === 'metrics' ? <MetricsPage client={client} /> :
                cur.id === 'settings' ? <SettingsPage client={client} /> :
                cur.id === 'audit' ? <AuditPage client={client} /> :
                cur.id === 'jobs' ? <JobsPage client={client} /> :
                cur.id === 'users' ? <UsersPage client={client} roles={roles} /> :
                cur.id === 'staff' ? <StaffPage client={client.staff} /> :
                cur.id === 'broadcasts' ? <BroadcastsPage client={client} /> :
                cur.id === 'chat' ? <ChatReportPage client={client} roles={roles} /> : <QueuePage client={client} roles={roles} />}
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
