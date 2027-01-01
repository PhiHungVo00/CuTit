import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { CU_CAST, shareInvite } from '@vietlearning/ui/cu';
import type { FriendSearchResult } from '@vietlearning/contracts/api/friend-search';
import type { SocialClient, SocialMe } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { useT } from '../i18n';
import { useT as useFriendT } from './i18n';
import { Gate } from '../privacy/Gate';
import { isValidHandle, normalizeHandle } from '../privacy/handle';
import { ScreenFrame, card, input, Notice, primaryBtn } from '../ui';
import { FriendDiscovery, friendsChanged, SuggestMeSwitch } from './Discovery';

const SearchResults = lazy(() => import('./Search').then((m) => ({ default: m.SearchResults })));
const FindableByNameSwitch = lazy(() => import('./Search').then((m) => ({ default: m.FindableByNameSwitch })));

const SEARCH_MIN = 2;
const SEARCH_MAX = 40;
const SEARCH_DELAY_MS = 300;

const asCode = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();
/** Chắc chắn là mã mời: link '/moi/…' hoặc 'abcd-2345' */
function readCode(typed: string): string | null {
  const s = typed.trim();
  const code = /\/moi\/([a-z0-9-]+)/i.exec(s)?.[1] ?? (/^[a-z0-9]{4}-[a-z0-9]{4}$/i.test(s) ? s : null);
  return code && asCode(code);
}
/** 'abcd 2345' có thể là mã mà cũng có thể là tên ("Minh Tuan"): vẫn tìm tên, không thấy ai mới mời dùng làm mã */
const spacedCode = (typed: string) => (/^[a-z0-9]{4}\s[a-z0-9]{4}$/i.test(typed.trim()) ? asCode(typed.trim()) : null);

function Find({ client, me }: { client: SocialClient; me: SocialMe }) {
  const t = useT();
  const tf = useFriendT();
  const [value, setValue] = useState('');
  const [searchOff, setSearchOff] = useState(false);
  const [found, setFound] = useState<{ q: string; results: FriendSearchResult[] | null } | null>(null);
  const seqRef = useRef(0);
  const [busy, setBusy] = useState<'find' | 'link' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [linkMsg, setLinkMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [findableVisible, setFindableVisible] = useState<boolean | null>(null);
  const hidePrivacy = me.settings.suggestible === undefined && findableVisible !== true;

  const code = readCode(value);
  const trimmed = value.trim();
  const canSearch = !searchOff && !code && trimmed.length >= SEARCH_MIN && trimmed.length <= SEARCH_MAX;
  const current = canSearch && found !== null && found.q === trimmed ? found : null;
  const results = current?.results;
  // Nút gửi: mã/link; gõ '@tên'; hoặc tìm không ra ai (hay tìm lỗi) mà chữ gõ có thể là @tên hay mã
  const sendable = spacedCode(value) !== null || isValidHandle(normalizeHandle(value));
  const showSubmit = code !== null || searchOff || (sendable && (trimmed.startsWith('@') || (current !== null && !results?.length)));

  useEffect(() => {
    const mySeq = ++seqRef.current;
    if (!canSearch) {
      setFound(null);
      return;
    }
    const stop = new AbortController();
    const timer = window.setTimeout(() => {
      client.rest.searchPeople(trimmed, stop.signal).then(
        (r) => {
          if (!stop.signal.aborted && mySeq === seqRef.current) setFound({ q: trimmed, results: r.results });
        },
        (e) => {
          if (stop.signal.aborted || mySeq !== seqRef.current) return;
          if (e instanceof Error && e.name === 'AbortError') return;
          // Chỉ tắt hẳn khi chủ app tắt hoặc Gateway cũ chưa có; mất mạng hay quá lượt thì lần gõ sau thử lại
          if (errCode(e) === 'search_disabled' || errCode(e) === 'chat_disabled' || (e as { status?: number }).status === 404) setSearchOff(true);
          setFound({ q: trimmed, results: null });
        }
      );
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [client, trimmed, canSearch]);

  const joinByCode = async (code: string) => {
    const { friend } = await client.rest.acceptInvite(code);
    friendsChanged('find');
    return tf('invite.ok', { name: friend.displayName });
  };
  const add = async (): Promise<string> => {
    const code = readCode(value) ?? spacedCode(value);
    if (code) return joinByCode(code);
    const handle = normalizeHandle(value);
    try {
      const { status } = await client.rest.createFriendRequest(handle);
      if (status === 'accepted') friendsChanged('find');
      return tf(status === 'accepted' ? 'find.matched' : 'find.sent');
    } catch (e) {
      // Mã mời gõ liền không gạch trông y như một tên: không có ai tên vậy thì thử như mã
      if (errCode(e) !== 'handle_not_found' || !/^[a-z0-9]{8}$/.test(handle)) throw e;
      return joinByCode(handle.toUpperCase()).catch((second) => Promise.reject(errCode(second) === 'invite_invalid' ? e : second));
    }
  };
  const submit = async () => {
    if (!readCode(value) && !spacedCode(value) && !isValidHandle(normalizeHandle(value))) return setMsg({ tone: 'error', text: tf('find.badHandle') });
    setBusy('find');
    setMsg(null);
    try {
      setMsg({ tone: 'info', text: await add() });
      setValue('');
    } catch (e) {
      const c = errCode(e);
      // Mọi trường hợp "không thấy" cùng MỘT câu trung tính (Gateway cũng trả cùng một lỗi: không dò người dùng)
      const known = ['find.err.handle_not_found', 'find.err.request_limit', 'find.err.already_friends', 'invite.err.invite_invalid', 'invite.err.self_invite', 'invite.err.display_name_required'] as const;
      const key = known.find((k) => k.endsWith('.' + c));
      setMsg({ tone: 'error', text: key ? tf(key) : isOffline(e) ? t('offline') : tf('find.err.other') });
    }
    setBusy(null);
  };
  const sendLink = async () => {
    setBusy('link');
    setLinkMsg(null);
    try {
      const { code } = await client.rest.myInvite();
      const how = await shareInvite(code, tf('find.link'), tf('find.linkText'));
      if (how !== 'shared') setLinkMsg({ tone: 'info', text: how === 'copied' ? tf('find.linkCopied') : tf('find.linkManual', { code }) });
    } catch (e) {
      setLinkMsg({ tone: 'error', text: isOffline(e) ? t('offline') : tf('find.err.other') });
    }
    setBusy(null);
  };
  const copyHandle = () => navigator.clipboard.writeText(me.handle!).then(() => setCopied(true), () => undefined);

  return (
    <ScreenFrame title={t('find.title')} back="/ban-be" headerArt={
      <span aria-hidden="true" style={{ position: 'relative', alignSelf: 'stretch', flex: '0 0 clamp(56px,12cqw,64px)' }}>
        <img src={CU_CAST.mai} alt="" width={64} height={64} style={{
          position: 'absolute', insetInline: 0, bottom: 'calc(-3px - clamp(8px,1.52cqw,18px))', width: '100%', height: 'auto'
        }} />
      </span>
    }>
      <FriendDiscovery client={client} chat={me.chatAvailable !== false}>
        <section className={card}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (showSubmit) void submit();
            }}
          >
            <label htmlFor="friend-handle" className="sr-only">
              {tf('find.label')}
            </label>
            <input
              id="friend-handle"
              className={input}
              value={value}
              placeholder={tf('find.placeholder')}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby={searchOff ? 'friend-handle-hint' : undefined}
              onChange={(e) => {
                setValue(e.target.value);
                if (msg) setMsg(null);
              }}
            />
            {searchOff && (
              <p id="friend-handle-hint" className="note">
                {tf('find.hint')}
              </p>
            )}
            {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
            {showSubmit && (
              <button type="submit" className={primaryBtn} disabled={busy !== null || !value.trim()}>
                {busy === 'find' ? tf('find.sending') : tf('find.submit')}
              </button>
            )}
          </form>
          {results && (
            <Suspense fallback={null}>
              <SearchResults client={client} query={trimmed} results={results} chat={me.chatAvailable !== false} />
            </Suspense>
          )}
          <button type="button" className="quiet block" aria-describedby="friend-link-hint" disabled={busy !== null} onClick={() => void sendLink()}>
            {busy === 'link' ? tf('find.sending') : tf('find.link')}
          </button>
          <p id="friend-link-hint" className="note m-0">{tf('find.linkHint')}</p>
          {linkMsg && <Notice tone={linkMsg.tone}>{linkMsg.text}</Notice>}
          {me.handle && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <p className="note m-0" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{tf('find.mine', { handle: me.handle })}</p>
              <button
                type="button"
                className="quiet"
                style={{ border: 0, background: 'transparent', minHeight: 44, minWidth: 44, padding: '6px 8px', fontSize: 13, color: 'var(--green)', flex: '0 0 auto' }}
                onClick={() => void copyHandle()}
              >
                {tf(copied ? 'find.copied' : 'find.copy')}
              </button>
            </div>
          )}
        </section>
      </FriendDiscovery>
      <details className="card" style={hidePrivacy ? { display: 'none' } : undefined}>
        <summary style={{ minHeight: 44, paddingBlock: 12, cursor: 'pointer', font: '800 16px/1.25 var(--display)', color: 'var(--ink)' }}>
          {tf('find.privacy')}
        </summary>
        <div className="setting-paper" style={{ gap: 0, marginTop: 6 }}>
          <SuggestMeSwitch client={client} initial={me.settings.suggestible} inline />
          <Suspense fallback={null}>
            <FindableByNameSwitch client={client} inline onAvailable={setFindableVisible} />
          </Suspense>
        </div>
      </details>
    </ScreenFrame>
  );
}

/** Thêm bạn (`/ban-be/tim`): lời mời đến, gợi ý, rồi một ô nhận cả tên bạn bè lẫn mã mời, và link mời — đi qua cổng điều kiện chat trước. */
export function FindFriendScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Gate friendsOnly back="/ban-be" client={client} title={t('find.title')}>
      {(me) => <Find client={client} me={me} />}
    </Gate>
  );
}
