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
import { ScreenFrame } from '../ui';
import { ConnectionBar } from './ConnectionBar';

export const convName = (c: Conversation, fallback: string) => c.peer?.displayName ?? c.title ?? fallback;

// Ghép dấu tiếng Việt khi tìm, bao gồm đ/Đ (không đổi chuỗi đã lưu/hiện).
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');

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
  const input = useRef<HTMLInputElement>(null);
  const clear = () => { setQuery(''); input.current?.focus(); };
  if (state.status !== 'ready') return <StatusScreen title={t('list.title')} state={state} onRetry={reload} back="/ho-so" />;
  const items = state.data;
  const words = fold(query).trim().split(/\s+/).filter(Boolean);
  const search = items.length > 0 && words.length > 0;
  const matches = search ? items.filter((c) => {
    const name = fold(convName(c, t('list.group')));
    return words.every((word) => name.includes(word));
  }) : items;
  const shortcut = (to: string, label: string, icon: string) => (
    <Link to={to} className="quiet size-11 shrink-0 inbox-key" aria-label={label} title={label}>
      <CuIcon id={icon} className="size-5" />
    </Link>
  );
  return (
    <ScreenFrame title={t('list.title')} compactTitle action={
      <div className="flex items-center gap-2">
        <Link to="/ho-so" className="quiet size-11 shrink-0 inbox-key" aria-label={t('back')}>←</Link>
        {shortcut('/cai-dat/quyen-rieng-tu', t('list.privacy'), 'lock')}
      </div>
    }>
      <div className="flex items-center gap-2 inbox-tools">
        {items.length > 0 && <div className="flex flex-1 min-w-0 gap-2 inbox-search" role="search" aria-label={t('list.search')}>
          <input
            className="field min-w-0" ref={input} type="text" role="searchbox" enterKeyHint="search" maxLength={100} autoComplete="off"
            value={query} aria-label={t('list.search')} placeholder={t('list.search')}
            aria-describedby={search ? 'inbox-search-state' : undefined}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                clear();
              }
            }}
          />
          {query && <button type="button" className="quiet size-11 shrink-0 inbox-clear" aria-label={t('list.clearSearch')} onClick={clear}>×</button>}
        </div>}
        {shortcut('/tin-nhan/moi', t('group.create'), 'people')}
        {shortcut('/ban-be/tim', t('list.addFriend'), 'user')}
      </div>
      <ConnectionBar state={conn} />
      <div data-chat-push="ask" hidden />
      {search && (
        <p id="inbox-search-state" role="status" className="note">{matches.length ? t('list.found', { n: matches.length }) : t('list.notFound')} {t('list.searchScope')}</p>
      )}
      {items.length === 0 ? (
        <EmptyState mood="ngu" cast="wave" title={t('list.empty')} body={t('list.emptyHint')} />
      ) : matches.length > 0 ? (
        <ul aria-label={t('list.title')} className="rows conv-list">
          {matches.map((c) => <Row key={c.id} c={c} lang={lang} />)}
        </ul>
      ) : null}
      <Link to="/ban-be/tim" className="quiet">{t('list.requests')}</Link>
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
