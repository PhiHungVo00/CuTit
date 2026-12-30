import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AI_PROVIDERS_VERSION, defineMessages, learnerStore, useLearner } from '@vietlearning/state';
import { Icon } from '@vietlearning/ui';
import { CU_CAST, CuIcon, CuSprite } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-chat.css';
import { ChatHeader, useTutorCall } from './ChatHeader';
import { Composer } from './Composer';
import { MessageBubble } from './MessageBubble';
import { useChatSession, type ChatMessage } from './useChatSession';
import type { ChatOwnerLease } from './chatOwnerScope';
import { useChatOwnerScope, type ChatOwnerBinding } from './useChatOwnerScope';
import type { ChatPersistence } from './persistence';
import { useFollowReply } from './useFollowReply';
import { useT } from '../i18n';

/** Kho lịch sử: import LƯỜI để gói đầu không tăng (subpath riêng của @vietlearning/state) */
const loadHistory = async () => {
  const [history, persistence] = await Promise.all([import('@vietlearning/state/chat-history'), import('./persistence')]);
  return { ...history, readOwnedHistory: persistence.readOwnedHistory, bindHistoryPersistence: persistence.bindHistoryPersistence };
};
type HistoryModule = Awaited<ReturnType<typeof loadHistory>>;

/** Số tin cuối đọc khi mở lại cuộc cũ (cuộc 100+ tin vẫn mở nhanh; chỉ 10 lượt + tóm tắt được gửi đi) */
const OPEN_LIMIT = 50;
const { useT: useShortcutT } = defineMessages(
  { label: 'Lối tắt trò chuyện', actions: 'Tiện ích nhanh', photo: 'Gửi ảnh', vocabulary: 'Học từ trong ảnh' },
  { label: 'Chat shortcuts', actions: 'Quick actions', photo: 'Send a photo', vocabulary: 'Learn words from a photo' }
);

interface Opened {
  key: string;
  revision: number;
  conversationId?: string;
  scenarioId?: string;
  summary?: string;
  turnsSince: number;
  messages: ChatMessage[];
}

/**
 * Màn hình M1 kiểu Messenger/iMessage: một thanh đầu gọn, vùng tin nhắn chiếm hết chiều cao,
 * gợi ý câu hỏi ngay trên ô nhập, ô nhập dính đáy. Desktop giữ khung 3 cột.
 * URL: `?tinh-huong=<id>` mở cuộc mới gắn tình huống; `?cuoc=<id>` mở lại cuộc cũ.
 */
type PhotoStudy = (close: () => void) => ReactNode;

export function ChatScreen({ photoStudy }: { photoStudy?: PhotoStudy } = {}) {
  const ownerScope = useChatOwnerScope();
  const ownerState = useSyncExternalStore(ownerScope.subscribe, ownerScope.snapshot);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const cuoc = params.get('cuoc') ?? undefined;
  const tinhHuong = params.get('tinh-huong') ?? undefined;
  const [mod, setMod] = useState<HistoryModule | null | 'failed'>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const fresh = useRef(0);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let off = false;
    loadHistory().then(
      (m) => !off && setMod(m),
      () => !off && setMod('failed') // không có IndexedDB: vẫn chat được, chỉ không lưu lịch sử
    );
    return () => {
      off = true;
    };
  }, []);

  // Mở cuộc theo URL (chạy lại khi đổi ?cuoc / ?tinh-huong)
  useEffect(() => {
    if (mod === null || !ownerState.ready) return;
    let off = false;
    const revision = ownerState.revision;
    const blank = (): Opened => ({ key: `new-${tinhHuong ?? ''}-${++fresh.current}`, revision, scenarioId: tinhHuong, turnsSince: 0, messages: [] });
    const lease = ownerScope.lease();
    if (mod === 'failed' || !cuoc || !lease || !ownerScope.current(lease)) return void setOpened(blank());
    const live = () => !off && ownerScope.current(lease);
    const scoped = mod.forOwner(lease.userId, live, lease.signal);
    (async () => {
      const saved = await mod.readOwnedHistory(scoped, cuoc, OPEN_LIMIT);
      if (!live()) return;
      setOpened(saved ? { ...saved, key: `conv-${saved.conversationId}`, revision } : blank());
    })().catch(() => live() && setOpened(blank()));
    return () => {
      off = true;
    };
    // A lazy first guest binds the existing blank generation; do not remount its pending turn.
  }, [mod, cuoc, tinhHuong, nonce, ownerState.revision, ownerState.ready, ownerScope]);

  if (!opened || !ownerState.ready || opened.revision !== ownerState.revision) return <div style={{ minHeight: '100%' }} aria-busy="true" />;
  return <ChatSession photoStudy={photoStudy} key={`${opened.revision}:${opened.key}`} opened={opened} mod={mod === 'failed' ? null : mod} ownerScope={ownerScope} onNewChat={() => { navigate('/hoi-thoai'); setNonce((n) => n + 1); }} />;
}

const ChatAside = lazy(() => import('./ChatAside'));
const StoredHistorySheet = lazy(() => import('./HistorySheet').then((m) => ({ default: m.StoredHistorySheet })));
const AiConsentDialog = lazy(() => import('./AiConsentDialog').then((m) => ({ default: m.AiConsentDialog })));

function ChatAsideIfWide() {
  const [wide, setWide] = useState(() => window.matchMedia?.('(min-width:1180px)').matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.('(min-width:1180px)');
    const sync = () => setWide(query?.matches ?? false);
    query?.addEventListener('change', sync);
    return () => query?.removeEventListener('change', sync);
  }, []);
  return wide && <Suspense fallback={null}><ChatAside /></Suspense>;
}

/** Đẩy khung chat lên khi bàn phím ảo (iOS/WebView không tự co 100dvh) mở. */
function useKeyboardInset(frameRef: { current: HTMLDivElement | null }) {
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = (target: EventTarget | null = document.activeElement) => {
      const el = frameRef.current;
      const focused = el && target instanceof Element && el.contains(target) && target.matches('input,textarea');
      const gap = el && focused && !((vv.scale ?? 1) > 1) ? Math.round(innerHeight - vv.height - vv.offsetTop) : 0;
      const rect = el && gap > 80 ? el.getBoundingClientRect() : null;
      const below = rect && rect.height > 0 ? Math.max(0, innerHeight - rect.bottom) : 0;
      setKb(rect ? Math.max(0, gap - Math.round(below)) : 0);
    };
    const ac = new AbortController();
    const opt = { signal: ac.signal };
    vv.addEventListener('resize', () => sync(), opt);
    vv.addEventListener('scroll', () => sync(), opt);
    document.addEventListener('focusin', (e) => sync(e.target), opt);
    document.addEventListener('focusout', (e) => sync(e.relatedTarget), opt);
    return () => ac.abort();
  }, [frameRef]);
  return kb;
}

function ChatSession({ opened, mod, ownerScope, onNewChat, photoStudy }: { photoStudy?: PhotoStudy; opened: Opened; mod: HistoryModule | null; ownerScope: ChatOwnerBinding; onNewChat: () => void }) {
  const t = useT();
  const shortcut = useShortcutT();
  const persona = useLearner((s) => s.preferences.persona);
  const tutorName = persona === 'co_giao' ? t('teacherName') : 'Bé Cu Tít';
  const avatar = persona !== 'co_giao';

  const [samples, setSamples] = useState(true);
  const frameRef = useRef<HTMLDivElement>(null);
  const photoRef = useRef<(() => void) | null>(null);
  const kb = useKeyboardInset(frameRef);

  // Cuộc được tạo ở tin đầu tiên (không để lại cuộc rỗng khi người học chỉ mở màn rồi thoát)
  const convId = useRef(opened.conversationId);
  const persistence = useRef<{ userId: string; revision: number; value: ChatPersistence }>();
  const storeForOwner = useCallback((lease: ChatOwnerLease): ChatPersistence | undefined => {
    if (!mod || lease.revision !== opened.revision || !ownerScope.current(lease)) return undefined;
    const cached = persistence.current;
    if (cached?.userId === lease.userId && cached.revision === lease.revision) return cached.value;
    const live = () => ownerScope.current(lease);
    const scoped = mod.forOwner(lease.userId, live, lease.signal);
    const value = mod.bindHistoryPersistence(scoped, opened.scenarioId, opened.messages,
      () => convId.current, id => { convId.current = id; }, live);
    persistence.current = { userId: lease.userId, revision: lease.revision, value };
    return value;
  }, [mod, opened, ownerScope]);
  const lease = ownerScope.lease();
  const historyStore = useMemo(() => mod && lease && ownerScope.current(lease)
    ? mod.forOwner(lease.userId, () => ownerScope.current(lease), lease.signal) : null,
    [mod, ownerScope, lease?.userId, lease?.revision]);

  const session = useChatSession({ scenarioId: opened.scenarioId, initialMessages: opened.messages, initialSummary: opened.summary, initialTurnsSinceSummary: opened.turnsSince, storeForOwner, ownerScope, interactive: true });
  const { messages, busy, remaining, send, resend, cancel } = session;

  // --- hộp đồng ý AI ---
  const [consentAsk, setConsentAsk] = useState<{ wants: 'voice' | 'camera'; resolve: (ok: boolean) => void } | null>(null);
  const ensureConsent = useCallback(
    (cap: 'voice' | 'camera') => {
      const c = learnerStore.getState().consents;
      if (c[`aiProviders.v${AI_PROVIDERS_VERSION}`] && c[cap]) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => setConsentAsk({ wants: cap, resolve }));
    },
    []
  );

  const call = useTutorCall(ensureConsent);
  const [studyOpen, setStudyOpen] = useState(false);
  const closePhotoStudy = useCallback(() => setStudyOpen(false), []);

  // --- lịch sử ---
  const [historyOpen, setHistoryOpen] = useState(false);
  const toNewChat = () => {
    setHistoryOpen(false);
    onNewChat();
  };

  const { tail, follow, followOnSend } = useFollowReply(messages, true);
  // Thông báo câu trả lời MỘT lần khi xong, cả khi người học đang đọc tin trước.
  const lastDoneId = useRef<string | null>(null);
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last?.role === 'tutor' && !last.pending && last.id !== lastDoneId.current) {
      lastDoneId.current = last.id;
      setAnnounce(`${tutorName}: ${last.text}`);
    }
  }, [messages, tutorName]);

  const empty = messages.length === 0;

  return (
    <>
      <div ref={frameRef} className="cu cu-screen fill" style={kb ? { paddingBottom: kb } : undefined}>
        <CuSprite />
        <div className="workspace" data-zone="story">
          <div className="panel">
            <section className="chat-card" aria-label={tutorName}>
              <ChatHeader remaining={remaining} tutorName={tutorName} avatar={avatar} onHistory={() => setHistoryOpen(true)} ensureConsent={ensureConsent} />
              <div role="log" aria-label={t('log')} tabIndex={0} className="chat-log">
                {empty && (
                  <>
                    <button type="button" className="chat-sample" aria-expanded={samples} onClick={() => setSamples((v) => !v)}>
                      <CuIcon id="chat" />
                      <span>
                        <small>{t('sampleEyebrow')}</small>
                        <strong>{t('sampleTitle')}</strong>
                      </span>
                      <Icon name="mui-ten-phai" className={samples ? 'open' : undefined} />
                    </button>
                    {samples ? (
                      <>
                        <div className="chat-hello-card">
                          {avatar && <img className="cast" src={CU_CAST.wave} alt="" />}
                          <div>
                            <small>{tutorName}</small>
                            <p lang="vi">{t('sampleHello')}</p>
                          </div>
                        </div>
                        <p className="chat-pick">{t('samplePick')}</p>
                        <div className="chat-chips">
                          {([t('sampleQ1'), t('sampleQ2')] as const).map((q) => (
                            <button key={q} type="button" className="chat-chip" lang="vi" onClick={() => { followOnSend(); void send(q); }}>
                              <CuIcon id="chat" />
                              {q}
                            </button>
                          ))}
                        </div>
                        <div className="chat-actions" role="group" aria-label={shortcut('actions')}>
                          <button type="button" className="chat-chip" disabled={busy || remaining?.visionImages === 0} onClick={() => photoRef.current?.()}>
                            <Icon name="camera" />{shortcut('photo')}
                          </button>
                          {photoStudy && (
                            <button type="button" className="chat-chip" onClick={() => setStudyOpen(true)}>
                              <Icon name="hoc" />{shortcut('vocabulary')}
                            </button>
                          )}
                          <Link to="/nhap-vai" className="chat-chip">
                            <Icon name="nhap-vai" />{t('roleplayLink')}
                          </Link>
                          <button type="button" className="chat-chip" onClick={() => void call(0)}>
                            <Icon name="goi" />{t('callTitle')}
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="chat-row">
                        {avatar && <img className="cast" src={CU_CAST.wave} alt="" width={36} height={40} />}
                        <p className="chat-bub">{t('chatEmpty', { name: tutorName })}</p>
                      </div>
                    )}
                  </>
                )}
                {messages.map((m) => (
                  <MessageBubble key={m.id} message={m} chat={m.blocks?.length ? { messages, locked: busy || remaining?.turns === 0, shown: follow, send: (text, o) => { followOnSend(); void send(text, o); } } : undefined} tutorName={tutorName} avatar={avatar} onResend={(id) => { followOnSend(); void resend(id); }} />
                ))}
                <div ref={tail} />
              </div>
              <p className="sr-only" aria-live="polite">
                {announce}
              </p>
              <div className="chat-dock">
                <Composer
                  menuLabel={shortcut('label')}
                  photoRef={photoRef}
                  photoStudy={photoStudy ? { label: shortcut('vocabulary'), open: () => setStudyOpen(true) } : undefined}
                  roleplayTo="/nhap-vai"
                  sampleToggle={empty ? { expanded: samples, label: t('sampleTitle'), toggle: () => setSamples((v) => !v) } : undefined}
                  busy={busy}
                  remaining={remaining}
                  placeholder={t('composerPlaceholder')}
                  ensureConsent={ensureConsent}
                  onSend={(text, o) => { followOnSend(); void send(text, o); }}
                  onCancel={cancel}
                />
              </div>
            </section>
            <ChatAsideIfWide />
          </div>
        </div>
      </div>
      {studyOpen && photoStudy?.(closePhotoStudy)}
      {historyOpen && <Suspense fallback={null}>
        <StoredHistorySheet
          store={historyStore}
          currentId={() => convId.current}
          onClose={() => setHistoryOpen(false)}
          onNew={toNewChat}
        />
      </Suspense>}
      {consentAsk && (
        <Suspense fallback={null}>
          <AiConsentDialog
            version={AI_PROVIDERS_VERSION}
            wants={consentAsk.wants}
            onDone={(r) => {
              const ok = r.confirmed && (consentAsk.wants === 'voice' ? r.voice : r.camera);
              consentAsk.resolve(ok);
              setConsentAsk(null);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
