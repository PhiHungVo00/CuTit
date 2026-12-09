import { Link } from 'react-router-dom';
import { useUiLanguage } from '@vietlearning/state';
import type { Conversation, SocialClient } from '../client/types';
import { useT } from '../i18n';
import { useConnState, useConversationList } from '../state/useSocial';
import { Gate, StatusScreen } from '../privacy/Gate';
import { MaiHero, ScreenFrame, ctaLink, linkBtn, Notice } from '../ui';
import { ConnectionBar } from './ConnectionBar';

export const convName = (c: Conversation, fallback: string) => c.peer?.displayName ?? c.title ?? fallback;

function Row({ c, lang }: { c: Conversation; lang: 'vi' | 'en' }) {
  const t = useT();
  const name = convName(c, t('list.group'));
  const lm = c.lastMessage;
  const preview = !lm ? t('list.noMessages') : lm.kind === 'image' ? t('list.image') : lm.kind === 'voice' ? t('list.voice') : lm.kind === 'system' ? t('list.system') : (lm.preview ?? t('list.recalled'));
  const when = lm ? new Date(lm.createdAt).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB', { day: 'numeric', month: 'numeric' }) : '';
  return (
    <li className="row">
      <Link to={`/tin-nhan/${c.id}`} className="row-link profile-meta">
        <span aria-hidden="true" className="avatar">
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="who">
          <span className="who-line">
            <b className={c.unread > 0 ? 'unread' : undefined}>{name}</b>
            {c.kind === 'group' && c.memberCount !== undefined && <span className="note">{t('group.memberCount', { n: c.memberCount })}</span>}
          </span>
          <span className="note who-prev">{preview}</span>
        </span>
        <span className="when">
          <span className="note">{when}</span>
          {c.unread > 0 && (
            <span className="badge">
              <span aria-hidden="true">{c.unread}</span>
              <span className="sr-only">{t('list.unread', { n: c.unread })}</span>
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

function List({ client }: { client: SocialClient }) {
  const t = useT();
  const lang = useUiLanguage();
  const conn = useConnState(client);
  const { state, reload } = useConversationList(client);
  const add = (
    <span className="flex gap-2">
      <Link to="/tin-nhan/moi" className={linkBtn}>
        {t('group.create')}
      </Link>
      <Link to="/ban-be/tim" className={ctaLink}>
        {t('list.addFriend')}
      </Link>
    </span>
  );
  if (state.status !== 'ready') return <StatusScreen title={t('list.title')} state={state} onRetry={reload} back="/ho-so" />;
  const items = state.data;
  return (
    <ScreenFrame title={t('list.title')} back="/ho-so" action={items.length > 0 ? add : undefined}>
      <ConnectionBar state={conn} />
      <MaiHero eyebrow={t('hero.list')} title={t('hero.listTitle')} prop="letter-note-prop" />
      {items.length === 0 ? (
        <div className="card stack">
          <p className="lbl">{t('list.empty')}</p>
          <p className="note">{t('list.emptyHint')}</p>
          {add}
        </div>
      ) : (
        <ul aria-label={t('list.title')} className="card friend-list rows conv-list">
          {items.map((c) => (
            <Row key={c.id} c={c} lang={lang} />
          ))}
        </ul>
      )}
      <Link to="/ban-be/tim" className="quiet block">
        {t('list.requests')}
      </Link>
      {typeof navigator !== 'undefined' && navigator.onLine === false && <Notice>{t('offline')}</Notice>}
    </ScreenFrame>
  );
}

/** Danh sách cuộc trò chuyện (`/tin-nhan`) — đi qua cổng tuổi/handle trước. */
export function ChatListScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Gate client={client} title={t('list.title')}>
      <List client={client} />
    </Gate>
  );
}
