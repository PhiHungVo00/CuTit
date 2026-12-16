import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminSessionInfo } from '@vietlearning/contracts/api';
import { useI18n } from './i18n.js';
import { can, errorText, type SessionHandle } from './session.js';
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
  ? lazy(() => import('./content/PrivateEventsPage.js').then((m) => ({ default: m.PrivateEventsPage }))) : null;
const ContentListPage = lazy(() => import('./content/ContentListPage.js').then((module) => ({ default: module.ContentListPage })));
const UnitLessonPage = lazy(() => import('./content/UnitLessonPage.js').then((module) => ({ default: module.UnitLessonPage })));
const PublishPage = lazy(() => import('./content/PublishPage.js').then((module) => ({ default: module.PublishPage })));
const ImportPage = lazy(() => import('./content/import/ImportPage.js').then((module) => ({ default: module.ImportPage })));

type Phase = { t: 'boot' } | { t: 'bootError'; message: string } | { t: 'login'; notice?: 'expired' | 'loggedOut' } | { t: 'main'; info: AdminSessionInfo };
type View = 'queue' | 'chat' | 'audit' | 'content' | 'units' | 'release' | 'import' | 'events';

/**
 * Khung trang quản trị. Khởi động: thử khôi phục phiên từ cookie refresh (tải lại trang không hỏi lại mã).
 * Phiên chấm dứt giữa chừng (refresh hỏng) ⇒ `handle.onExpired` ⇒ về màn đăng nhập kèm thông báo.
 */
export function App({ handle }: { handle: SessionHandle }) {
  const { lang, t, toggle } = useI18n();
  const { client } = handle;
  const content = useMemo(() => contentApi(client), [client]);
  const releases = useMemo(() => releaseApi(client), [client]);
  const [phase, setPhase] = useState<Phase>({ t: 'boot' });
  const [view, setView] = useState<View>('queue');
  const [releaseTarget, setReleaseTarget] = useState<string>();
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

  useEffect(() => handle.onExpired(() => setPhase({ t: 'login', notice: 'expired' })), [handle]);

  const finishLogin = useCallback(async () => {
    try {
      setPhase({ t: 'main', info: await client.session() });
    } catch (e) {
      setPhase({ t: 'bootError', message: errorText(t, e) });
    }
  }, [client, t]);

  const logout = async () => {
    try {
      await client.logout();
    } catch {
      /* mạng lỗi vẫn thoát ở máy này; cookie sẽ tự hết hạn */
    }
    setView('queue');
    setReleaseTarget(undefined);
    setPhase({ t: 'login', notice: 'loggedOut' });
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
    const contentNav: Array<{ id: View; icon: OpsIcon; label: string; desc: string }> = [
      { id: 'content', icon: 'book', label: t('navContent'), desc: t('heroContentDesc') },
      { id: 'units', icon: 'units', label: t('navUnits'), desc: t('heroUnitsDesc') },
      { id: 'import', icon: 'import', label: importCopy(lang).nav, desc: importCopy(lang).intro },
    ];
    if (PrivateEventsPage) contentNav.push({ id: 'events', icon: 'calendar', label: t('navEvents'), desc: t('heroEventsDesc') });
    if (canReviewContent(roles)) contentNav.push({ id: 'release', icon: 'stamp', label: t('navRelease'), desc: t('heroReleaseDesc') });
    const nav: typeof contentNav = [];
    if (can.viewQueue(roles)) nav.push(
      { id: 'queue', icon: 'inbox', label: t('navQueue'), desc: t('heroQueueDesc') },
      { id: 'chat', icon: 'chat', label: t('navChat'), desc: t('heroChatDesc') },
    );
    if (canEditContent(roles)) nav.push(...contentNav);
    if (can.viewAudit(roles)) nav.push({ id: 'audit', icon: 'history', label: t('navAudit'), desc: t('heroAuditDesc') });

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
    const cur = nav.find((n) => n.id === view) ?? nav[0];
    if (!cur) return (
      <main className="shell">
        <div className="card narrow">
          <h1>{t('appName')}</h1>
          <p role="status">{t('noWorkspace')}</p>
          {sessionControls}
        </div>
      </main>
    );
    const authoring = contentNav.some((item) => item.id === cur.id);
    const openReleaseItem = (id: string) => {
      setReleaseTarget(id);
      setView(id === 'vi-a1' || /^u\d/.test(id) ? 'units' : 'content');
    };
    return (
      <div className="ops-wrap">
        <aside className="ops-rail">
          <div className="ops-brand">
            <span aria-hidden="true"><OpsGlyph name="bird" /></span>
            <div><b>Cu Tít</b><small>{t('railBrandSub')}</small></div>
          </div>
          <p className="ops-rail-caption">{t('railCaption')}</p>
          <nav id="ops-nav" data-private-events={PrivateEventsPage && canEditContent(roles) ? true : undefined} aria-label={t('appName')}>
            {nav.map((n) => (
              <button key={n.id} type="button" data-admin-guide={`nav-${n.id}`} aria-current={cur.id === n.id ? 'page' : undefined} onClick={() => {
                if (n.id !== cur.id) setReleaseTarget(undefined);
                setView(n.id);
              }}>
                <OpsGlyph name={n.icon} />
                <span>{n.label}</span>
              </button>
            ))}
          </nav>
          {sessionControls}
        </aside>
        <main className="ops-main">
          <div className={`ops-hero${authoring ? ' content-hero' : ''}`}>
            <div className="ops-hero-copy">
              <p className="eyebrow"><span className="ops-lamp" aria-hidden="true" />{t(authoring ? 'contentWorkspace' : 'heroEyebrow')}</p>
              <h1 data-admin-guide="view">{cur.label}</h1>
              <p className="ops-description">{cur.desc}</p>
            </div>
            <div className="ops-hero-illustration" aria-hidden="true">
              {authoring ? <ContentArtwork scene={cur.id === 'release' ? 'release' : cur.id === 'units' ? 'lessons' : 'library'} /> : <CardBookProp />}
            </div>
          </div>
          <AdminGuide key={guideScope(phase.info)} info={phase.info} entries={nav} current={cur.id} />
          <div key={cur.id} className="ops-swap">
            <Suspense fallback={<p role="status">{t('loading')}</p>}>
              {cur.id === 'content' ? <ContentListPage api={content} roles={roles} initialItemId={releaseTarget} /> :
                cur.id === 'units' ? <UnitLessonPage api={content} roles={roles} exportJson={client.contentExport} initialUnitId={releaseTarget === 'vi-a1' ? undefined : releaseTarget} /> :
                cur.id === 'import' ? <ImportPage api={client} openContent={() => { setReleaseTarget(undefined); setView('content'); }} /> :
                cur.id === 'events' && PrivateEventsPage ? <PrivateEventsPage client={client} canReview={canReviewContent(roles)} /> :
                cur.id === 'release' ? <PublishPage api={releases} canRollback={roles.includes('owner')} openItem={openReleaseItem} /> :
                cur.id === 'audit' ? <AuditPage client={client} /> :
                cur.id === 'chat' ? <ChatReportPage client={client} roles={roles} /> : <QueuePage client={client} roles={roles} />}
            </Suspense>
          </div>
        </main>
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
