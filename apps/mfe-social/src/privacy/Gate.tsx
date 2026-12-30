import { useEffect, type ReactNode } from 'react';
import { EmptyState } from '@vietlearning/ui';
import type { SocialClient, SocialMe } from '../client/types';
import { useT } from '../i18n';
import { useMe } from '../state/useSocial';
import { ScreenFrame, ctaLink, secondaryBtn, primaryBtn } from '../ui';
import { HandleSetup } from './HandleSetup';

type Bad = { status: 'loading' } | { status: 'error'; offline: boolean; unavailable: boolean };

/** Màn thông báo trạng thái chung (đang tải / lỗi / ngoại tuyến / chưa mở): không bao giờ để màn trắng. */
export function StatusScreen({ title, state, onRetry, back }: { title: string; state: Bad; onRetry: () => void; back?: string }) {
  const t = useT();
  if (state.status === 'loading')
    return (
      <ScreenFrame title={title} back={back}>
        <EmptyState mood="suy-nghi" cast="think" title={t('loading')} />
      </ScreenFrame>
    );
  const text = state.unavailable ? t('unavailable') : state.offline ? t('offline') : t('failed');
  return (
    <ScreenFrame title={title} back={back}>
      <EmptyState
        mood="buon" cast="think"
        tone="error"
        title={text}
        action={
          state.unavailable ? (
            <a href="/" className={primaryBtn}>
              {t('backToLearn')}
            </a>
          ) : (
            <button type="button" className={secondaryBtn} onClick={onRetry}>
              {t('retry')}
            </button>
          )
        }
      />
    </ScreenFrame>
  );
}

/** Cổng điều kiện chat và tìm bạn do Gateway trả về. */
export function Gate({ client, title, children, friendsOnly, back = '/ho-so' }: { friendsOnly?: boolean; client: SocialClient; title: string; children: ReactNode | ((me: SocialMe) => ReactNode); back?: string }) {
  const t = useT();
  const me = useMe(client);
  const data = me.state.status === 'ready' ? me.state.data : null;
  const reason = data?.ineligible === 'minor' || data?.ineligible === 'age_unknown'
    ? (data.handle ? null : 'no_handle')
    : data?.ineligible;
  // Báo Host khi vừa đặt tên bạn bè và chat đã bật.
  const ok = me.state.status === 'ready' && me.state.data.chatAvailable !== false && !reason;
  useEffect(() => {
    if (ok) window.dispatchEvent(new Event('becutit:chat-eligible'));
  }, [ok]);
  if (me.state.status !== 'ready') return <StatusScreen title={title} state={me.state} onRetry={me.reload} back={back} />;
  const d = me.state.data;
  if (!friendsOnly && d.chatAvailable === false)
    return <StatusScreen title={title} state={{ status: 'error', offline: false, unavailable: true }} onRetry={me.reload} back="/ban-be" />;
  switch (reason) {
    case 'guest':
      return (
        <ScreenFrame title={title} back={back}>
          <EmptyState
            mood="ngu"
            title={t('gate.guestTitle')}
            body={t('gate.guestBody')}
            action={
              <a href="/dang-nhap?tab=dang-ky" className={ctaLink}>
                {t('gate.guestCta')}
              </a>
            }
          />
        </ScreenFrame>
      );
    case 'no_handle':
      return <HandleSetup client={client} back={back} suggested={d.suggestedHandle} onDone={me.reload} />;
    case 'restricted':
      return (
        <ScreenFrame title={title} back={back}>
          <EmptyState mood="buon" cast="think" title={t('gate.restrictedTitle')} body={t('gate.restrictedBody')} />
        </ScreenFrame>
      );
    case 'pending_deletion':
      return (
        <ScreenFrame title={title} back={back}>
          <EmptyState mood="buon" cast="think" title={t('gate.pendingTitle')} body={t('gate.pendingBody')} />
        </ScreenFrame>
      );
    default:
      return <>{typeof children === 'function' ? children(d) : children}</>;
  }
}
