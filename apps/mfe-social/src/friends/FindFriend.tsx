import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { CU_CAST, CuIcon, shareInvite } from '@vietlearning/ui/cu';
import type { FriendSearchResult } from '@vietlearning/contracts/api/friend-search';
import type { SocialClient, SocialMe } from '../client/types';
import { errCode, isOffline } from '../client/errors';
import { useT } from '../i18n';
import { useT as useFriendT } from './i18n';
import { Gate } from '../privacy/Gate';
import { isValidHandle, normalizeHandle } from '../privacy/handle';
import { ScreenFrame, card, input, Notice, primaryBtn } from '../ui';
import { FriendDiscovery, friendsChanged, SuggestMeSwitch } from './Discovery';
import { cleanInviteCode, INVITE_CODE_RE, readInviteCode, spacedInviteCode } from './shared';

const SearchResults = lazy(() => import('./Search').then((m) => ({ default: m.SearchResults })));
const FindableByNameSwitch = lazy(() => import('./Search').then((m) => ({ default: m.FindableByNameSwitch })));

const SEARCH_MIN = 2;
const SEARCH_MAX = 40;
const SEARCH_DELAY_MS = 300;

const searchWrapStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  minHeight: 48,
  padding: '0 13px',
  borderRadius: 15,
  background: 'var(--ct-surface)',
  border: '1px solid var(--ct-line)',
  color: 'var(--ct-accent)'
};
const searchInputStyle: CSSProperties = {
  border: 0,
  background: 'transparent',
  outline: 'none',
  width: '100%',
  minWidth: 0,
  padding: '8px 0',
  font: 'inherit',
  color: 'var(--ct-ink)'
};
const inviteCardStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  borderRadius: 20,
  background: 'var(--zone-friends)',
  padding: '15px 14px',
  border: '1px solid var(--ct-line)'
};
const linkRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 10,
  minHeight: 54,
  borderTop: '1px solid var(--ct-line)',
  paddingTop: 12
};
const tileStyle: CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  flex: '0 0 36px',
  width: 36,
  height: 36,
  borderRadius: 11,
  background: 'var(--ct-surface-2)',
  color: 'var(--ct-accent)'
};

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function TicketIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2M13 17v2M13 11v2" />
    </svg>
  );
}

function AtIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="4" />
      <path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function Find({ client, me }: { client: SocialClient; me: SocialMe }) {
  const t = useT();
  const tf = useFriendT();
  const [value, setValue] = useState('');
  const [codeValue, setCodeValue] = useState('');
  const [searchOff, setSearchOff] = useState(false);
  const [found, setFound] = useState<{ q: string; results: FriendSearchResult[] | null } | null>(null);
  const seqRef = useRef(0);
  const [busy, setBusy] = useState<'find' | 'link' | 'code' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [codeMsg, setCodeMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [linkMsg, setLinkMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [findableVisible, setFindableVisible] = useState<boolean | null>(null);
  const hidePrivacy = me.settings.suggestible === undefined && findableVisible !== true;

  const code = readInviteCode(value);
  const trimmed = value.trim();
  const canSearch = !searchOff && !code && trimmed.length >= SEARCH_MIN && trimmed.length <= SEARCH_MAX;
  const current = canSearch && found !== null && found.q === trimmed ? found : null;
  const results = current?.results;
  // Nút gửi: mã/link; gõ '@tên'; hoặc tìm không ra ai (hay tìm lỗi) mà chữ gõ có thể là @tên hay mã
  const sendable = spacedInviteCode(value) !== null || isValidHandle(normalizeHandle(value));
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

  const errorText = (e: unknown) => {
    const c = errCode(e);
    // Mọi trường hợp "không thấy" cùng MỘT câu trung tính (Gateway cũng trả cùng một lỗi: không dò người dùng)
    const known = ['find.err.handle_not_found', 'find.err.request_limit', 'find.err.already_friends', 'invite.err.invite_invalid', 'invite.err.self_invite', 'invite.err.display_name_required'] as const;
    const key = known.find((k) => k.endsWith('.' + c));
    return key ? tf(key) : isOffline(e) ? t('offline') : tf('find.err.other');
  };

  const joinByCode = async (inviteCode: string) => {
    const { friend } = await client.rest.acceptInvite(inviteCode);
    friendsChanged('find');
    return tf('invite.ok', { name: friend.displayName });
  };
  const add = async (): Promise<string> => {
    const directCode = readInviteCode(value) ?? spacedInviteCode(value);
    if (directCode) return joinByCode(directCode);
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
    if (!readInviteCode(value) && !spacedInviteCode(value) && !isValidHandle(normalizeHandle(value))) return setMsg({ tone: 'error', text: tf('find.badHandle') });
    setBusy('find');
    setMsg(null);
    try {
      setMsg({ tone: 'info', text: await add() });
      setValue('');
    } catch (e) {
      setMsg({ tone: 'error', text: errorText(e) });
    }
    setBusy(null);
  };
  const submitCode = async () => {
    const parsed = readInviteCode(codeValue) ?? cleanInviteCode(codeValue);
    if (!INVITE_CODE_RE.test(parsed)) return setCodeMsg({ tone: 'error', text: tf('invite.err.invite_invalid') });
    setBusy('code');
    setCodeMsg(null);
    try {
      setCodeMsg({ tone: 'info', text: await joinByCode(parsed) });
      setCodeValue('');
    } catch (e) {
      setCodeMsg({ tone: 'error', text: errorText(e) });
    }
    setBusy(null);
  };
  const sendLink = async () => {
    setBusy('link');
    setLinkMsg(null);
    try {
      const { code: inviteCode } = await client.rest.myInvite();
      const how = await shareInvite(inviteCode, tf('find.link'), tf('find.linkText'));
      if (how !== 'shared') setLinkMsg({ tone: 'info', text: how === 'copied' ? tf('find.linkCopied') : tf('find.linkManual', { code: inviteCode }) });
    } catch (e) {
      setLinkMsg({ tone: 'error', text: isOffline(e) ? t('offline') : tf('find.err.other') });
    }
    setBusy(null);
  };
  const copyHandle = () => {
    if (!navigator.clipboard?.writeText) return setCopyState('failed');
    navigator.clipboard.writeText(me.handle!).then(
      () => setCopyState('copied'),
      () => setCopyState('failed')
    );
  };

  return (
    <ScreenFrame title={t('find.title')} back="/ban-be" headerArt={
      <span aria-hidden="true" style={{ position: 'relative', alignSelf: 'stretch', flex: '0 0 clamp(56px,12cqw,64px)' }}>
        <img src={CU_CAST.mai} alt="" width={64} height={64} style={{
          position: 'absolute', insetInline: 0, bottom: 'calc(-3px - clamp(8px,1.52cqw,18px))', width: '100%', height: 'auto'
        }} />
      </span>
    }>
      {/* 1. Ô tìm và kết quả lên đầu */}
      <section className={card}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (showSubmit) void submit();
          }}
        >
          <div style={searchWrapStyle}>
            <SearchIcon />
            <label htmlFor="friend-handle" className="sr-only">
              {tf('find.label')}
            </label>
            <input
              id="friend-handle"
              value={value}
              placeholder={tf('find.placeholder')}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-describedby={searchOff ? 'friend-handle-hint' : undefined}
              style={searchInputStyle}
              onChange={(e) => {
                setValue(e.target.value);
                if (msg) setMsg(null);
              }}
            />
          </div>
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
      </section>

      {/* 2. Thẻ Gửi link mời (nút đậm duy nhất khi đang tìm kiếm bình thường) */}
      <section style={inviteCardStyle} aria-labelledby="find-invite-title">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="find-invite-title" style={{ margin: 0, font: '800 22px/1.15 var(--display)', color: 'var(--ct-heading)' }}>
            {tf('find.linkCardTitle')}
          </h2>
          <p id="friend-link-hint" className="note m-0" style={{ marginTop: 4 }}>
            {tf('find.linkHint')}
          </p>
          <button
            type="button"
            className="cta"
            style={{ marginTop: 12 }}
            aria-describedby="friend-link-hint"
            disabled={busy !== null}
            onClick={() => void sendLink()}
          >
            {busy === 'link' ? tf('find.sending') : tf('find.link')}
          </button>
          {linkMsg && (
            <div style={{ marginTop: 8 }}>
              <Notice tone={linkMsg.tone}>{linkMsg.text}</Notice>
            </div>
          )}
        </div>
        <span aria-hidden="true" style={{ flex: '0 0 76px', width: 76, height: 64, display: 'grid', placeItems: 'center' }}>
          <CuIcon id="letter-note-prop" viewBox="0 0 100 82" className="size-full" />
        </span>
      </section>

      {/* 3. Nhập mã / dán link + 4. Tên của bạn + Chép */}
      <section className={card}>
        <form
          style={{ display: 'grid', gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            void submitCode();
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span aria-hidden="true" style={tileStyle}>
              <TicketIcon />
            </span>
            <label htmlFor="friend-invite-input" className="lbl" style={{ flex: 1 }}>
              {tf('find.codeTitle')}
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="friend-invite-input"
              className={input}
              value={codeValue}
              placeholder={tf('find.codePlaceholder')}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              style={{ flex: 1, minWidth: 0 }}
              onChange={(e) => {
                setCodeValue(e.target.value);
                if (codeMsg) setCodeMsg(null);
              }}
            />
            <button type="submit" className="quiet" style={{ minHeight: 48, whiteSpace: 'nowrap', flex: '0 0 auto' }} disabled={busy !== null || !codeValue.trim()}>
              {busy === 'code' ? tf('find.sending') : tf('find.codeSubmit')}
            </button>
          </div>
          {codeMsg && <Notice tone={codeMsg.tone}>{codeMsg.text}</Notice>}
        </form>

        {me.handle && (
          <div style={linkRowStyle}>
            <span aria-hidden="true" style={tileStyle}>
              <AtIcon />
            </span>
            <p className="note m-0" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere', color: 'var(--ct-ink)', fontWeight: 600 }}>
              {tf('find.mine', { handle: me.handle })}
            </p>
            <button
              type="button"
              className="quiet"
              style={{ border: 0, background: 'transparent', minHeight: 44, minWidth: 44, padding: '6px 8px', fontSize: 13, color: 'var(--green)', flex: '0 0 auto' }}
              onClick={copyHandle}
            >
              {tf(copyState === 'copied' ? 'find.copied' : 'find.copy')}
            </button>
            {copyState === 'failed' && (
              <div style={{ flexBasis: '100%' }}>
                <Notice tone="error">{tf('find.copyFailed')}</Notice>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5. Ai tìm được mình? */}
      <details className="card" style={hidePrivacy ? { display: 'none' } : undefined}>
        <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 44, paddingBlock: 6, cursor: 'pointer', listStyle: 'none', font: '800 16px/1.25 var(--display)', color: 'var(--ink)' }}>
          <span>{tf('find.privacy')}</span>
          <ChevronIcon />
        </summary>
        <div className="setting-paper" style={{ gap: 0, marginTop: 6 }}>
          <SuggestMeSwitch client={client} initial={me.settings.suggestible} inline />
          <Suspense fallback={null}>
            <FindableByNameSwitch client={client} inline onAvailable={setFindableVisible} />
          </Suspense>
        </div>
      </details>

      {/* Lời mời & Gợi ý (giữ đầy đủ tính năng, đặt sau phần tìm/mời theo phác thảo mới) */}
      <FriendDiscovery client={client} chat={me.chatAvailable !== false} />
    </ScreenFrame>
  );
}

/** Thêm bạn (`/ban-be/tim`): ô tìm và kết quả lên đầu, thẻ Gửi link mời, nhập mã/dán link, tên của bạn + Chép, Ai tìm được mình, rồi lời mời và gợi ý. */
export function FindFriendScreen({ client }: { client: SocialClient }) {
  const t = useT();
  return (
    <Gate friendsOnly back="/ban-be" client={client} title={t('find.title')}>
      {(me) => <Find client={client} me={me} />}
    </Gate>
  );
}
