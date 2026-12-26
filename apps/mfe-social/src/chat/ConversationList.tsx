import { useRef, useState } from 'react';
import { EmptyState } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { Link } from 'react-router-dom';
import { useUiLanguage } from '@vietlearning/state';
import type { Conversation, SocialClient } from '../client/types';
import { useT } from '../i18n';
import { useConnState, useConversationList } from '../state/useSocial';
import { Avatar } from '../avatar';
import { Gate, StatusScreen } from '../privacy/Gate';
import { ctaLink, ScreenFrame } from '../ui';
import { ConnectionBar } from './ConnectionBar';

export const convName = (c: Conversation, fallback: string) => c.peer?.displayName ?? c.title ?? fallback;

// Ghép dấu tiếng Việt khi tìm, bao gồm đ/Đ (không đổi chuỗi đã lưu/hiện).
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/\s+/g, ' ');

function InboxAction({ to, label, icon }: { to: string; label: string; icon: string }) {
  return (
    <Link to={to} className="quiet icon-btn" aria-label={label} title={label}>
      <CuIcon id={icon} className="size-5" />
    </Link>
  );
}

function Row({ c, lang }: { c: Conversation; lang: 'vi' | 'en' }) {
  const t = useT();
  const name = convName(c, t('list.group'));
  const lm = c.lastMessage;
  const preview = !lm ? t('list.noMessages') : lm.kind === 'image' ? t('list.image') : lm.kind === 'voice' ? t('list.voice') : lm.kind === 'system' ? t('list.system') : (lm.preview ?? t('list.recalled'));
  const date = lm && new Date(lm.createdAt);
  const locale = lang === 'vi' ? 'vi-VN' : 'en-GB';
  const when = date && (date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(locale, { day: 'numeric', month: 'numeric' }));
  return (
    <li className="row">
      <Link to={`/tin-nhan/${c.id}`} className="row-link profile-meta">
        {c.kind === 'group'
          ? <span className="avatar" aria-hidden="true"><CuIcon id="people" className="size-5" /></span>
          : <Avatar userId={c.peer?.id} name={name} cls="avatar" />}
        <span className="who">
          <b className={c.unread ? 'unread' : undefined}>{name}</b>
          <span className="note who-prev">{c.kind === 'group' && <span className="sr-only">{t('list.group')}. </span>}{preview}</span>
          {c.kind === 'group' && c.memberCount !== undefined && <span className="sr-only">{t('group.memberCount', { n: c.memberCount })}</span>}
        </span>
        <span className="when">
          {lm && <time className="note" dateTime={lm.createdAt}>{when}</time>}
          {c.unread > 0 && (
            <span className="badge">
              <span aria-hidden="true">{c.unread > 99 ? '99+' : c.unread}</span>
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
  const [query, setQuery] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const clear = () => { setQuery(''); field.current?.focus(); };
  if (state.status !== 'ready') return <StatusScreen title={t('list.title')} state={state} onRetry={reload} back="/ban-be" />;
  const items = state.data;
  const word = fold(query.trim());
  const matches = word ? items.filter((c) => fold(convName(c, t('list.group'))).includes(word)) : items;
  return (
    <ScreenFrame title={t('list.title')}>
      <div className="flex flex-wrap items-center gap-2 inbox-actions">
        <InboxAction to="/ban-be" label={t('back')} icon="back" />
        <InboxAction to="/cai-dat/quyen-rieng-tu" label={t('list.privacy')} icon="lock" />
        <InboxAction to="/tin-nhan/moi" label={t('group.create')} icon="people" />
        <InboxAction to="/ban-be/tim" label={t('list.addFriend')} icon="add-friend" />
      </div>
      <ConnectionBar state={conn} />
      <div data-chat-push="ask" hidden />
      {items.length === 0 ? (
        <EmptyState
          mood="ngu"
          cast="wave"
          title={t('list.empty')}
          body={t('list.emptyHint')}
          action={
            <Link to="/ban-be/tim" className={ctaLink}>
              {t('list.addFriend')}
            </Link>
          }
        />
      ) : (
        <div className="stack inbox-search">
          <div className="flex items-center gap-2" role="search" aria-label={t('list.search')}>
            <input ref={field} role="searchbox" type="text" className="field min-w-0"
              value={query} aria-label={t('list.search')} placeholder={t('list.search')}
              autoComplete="off" enterKeyHint="search" maxLength={100}
              onChange={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  clear();
                }
              }} />
            {!!query && <button type="button" className="quiet size-11 shrink-0" aria-label={t('list.clearSearch')} onClick={clear}>×</button>}
          </div>
          <p className={word ? 'note' : 'sr-only'} role="status">
            {word && <>{matches.length
              ? t(matches.length === 1 ? 'list.foundOne' : 'list.found', { n: matches.length })
              : t('list.notFound')} {t('list.searchScope')}</>}
          </p>
          {matches.length > 0 && <ul className="rows conv-list" aria-label={t('list.title')}>
            {matches.map((c) => <Row key={c.id} c={c} lang={lang} />)}
          </ul>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/ban-be/tim" className="quiet">{t('list.requests')}</Link>
      </div>
    </ScreenFrame>
  );
}

/** Giữ URL cũ cho hộp thư và cổng điều kiện; lối quay lại thuộc Bạn bè. */
export function ChatListScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return <Gate client={client} title={t('list.title')} back="/ban-be"><List client={client} /></Gate>;
}
