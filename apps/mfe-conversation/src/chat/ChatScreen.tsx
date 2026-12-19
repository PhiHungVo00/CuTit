import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { dayKey, learnerStore, useLearner } from '@vietlearning/state';
import { useProgress } from '@vietlearning/state/progress';
import { CU_CAST, CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-chat.css';
import { AiConsentDialog, aiConsentKey } from './AiConsentDialog';
import { ChatHeader, useTutorCall } from './ChatHeader';
import { Composer } from './Composer';
import { HistorySheet, type ConversationRow } from './HistorySheet';
import { MessageBubble } from './MessageBubble';
import { useChatSession, type ChatMessage, type ChatPersistence } from './useChatSession';
import { useFollowReply } from './useFollowReply';
import { useT } from '../i18n';

/** Kho lịch sử: import LƯỜI để gói đầu không tăng (subpath riêng của @vietlearning/state) */
type HistoryModule = typeof import('@vietlearning/state/chat-history');
const loadHistory = () => import('@vietlearning/state/chat-history');

/** Số tin cuối đọc khi mở lại cuộc cũ (cuộc 100+ tin vẫn mở nhanh; chỉ 10 lượt + tóm tắt được gửi đi) */
const OPEN_LIMIT = 50;

interface Opened {
  key: string;
  conversationId?: string;
  scenarioId?: string;
  summary?: string;
  turnsSince: number;
  messages: ChatMessage[];
}

/**
 * Màn hình M1 kiểu Messenger: chat chữ/giọng/ảnh với Cu Tít, lịch sử nhiều cuộc, gọi thường/gọi video.
 * URL: `?tinh-huong=<id>` mở cuộc mới gắn tình huống; `?cuoc=<id>` mở lại cuộc cũ.
 */
type PhotoStudy = (close: () => void) => ReactNode;

export function ChatScreen({ photoStudy }: { photoStudy?: PhotoStudy } = {}) {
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
    if (mod === null) return;
    let off = false;
    const blank = (): Opened => ({ key: `new-${tinhHuong ?? ''}-${++fresh.current}`, scenarioId: tinhHuong, turnsSince: 0, messages: [] });
    if (mod === 'failed' || !cuoc) return void setOpened(blank());
    (async () => {
      const list = await mod.listConversations();
      const c = list.find((x) => x.id === cuoc);
      if (!c) return !off && setOpened(blank());
      const saved = await mod.recentMessages(c.id, OPEN_LIMIT);
      if (off) return;
      setOpened({
        key: `conv-${c.id}`,
        conversationId: c.id,
        scenarioId: c.scenarioId,
        summary: c.summary,
        turnsSince: c.userTurnsSinceSummary,
        messages: saved.map((m) => ({ id: m.id, role: m.role, kind: m.kind, text: m.text, status: m.status }))
      });
    })().catch(() => !off && setOpened(blank()));
    return () => {
      off = true;
    };
  }, [mod, cuoc, tinhHuong, nonce]);

  if (!opened) return <div style={{ minHeight: '100%' }} aria-busy="true" />;
  return <ChatSession photoStudy={photoStudy} key={opened.key} opened={opened} mod={mod === 'failed' ? null : mod} onNavigate={(to) => navigate(to)} onNewChat={() => { navigate('/hoi-thoai'); setNonce((n) => n + 1); }} />;
}

function ChatSession({ opened, mod, onNavigate, onNewChat, photoStudy }: { photoStudy?: PhotoStudy; opened: Opened; mod: HistoryModule | null; onNavigate: (to: string) => void; onNewChat: () => void }) {
  const t = useT();
  const persona = useLearner((s) => s.preferences.persona);
  const tutorName = persona === 'co_giao' ? t('teacherName') : 'Bé Cu Tít';
  const avatar = persona !== 'co_giao';

  const [samples, setSamples] = useState(true);
  const minutes = useLearner((st) => Math.round((st.activity[dayKey(new Date())] ?? 0) / 60));
  const goal = useProgress((st) => st.dailyGoal);

  // Cuộc được tạo ở tin đầu tiên (không để lại cuộc rỗng khi người học chỉ mở màn rồi thoát)
  const convId = useRef(opened.conversationId);
  const persistence = useMemo<ChatPersistence | undefined>(() => {
    if (!mod) return undefined;
    const ensure = async () => (convId.current ??= (await mod.createConversation({ scenarioId: opened.scenarioId })).id);
    return {
      appendMessage: async (m) => mod.appendMessage({ ...m, conversationId: await ensure() }),
      setSummary: async (s) => mod.setSummary(await ensure(), s)
    };
  }, [mod, opened.scenarioId]);

  const session = useChatSession({ scenarioId: opened.scenarioId, initialMessages: opened.messages, initialSummary: opened.summary, initialTurnsSinceSummary: opened.turnsSince, store: persistence });
  const { messages, busy, remaining, isMock, send, resend, cancel } = session;

  // --- hộp đồng ý AI ---
  const version = mod?.AI_PROVIDERS_VERSION ?? 2;
  const [consentAsk, setConsentAsk] = useState<{ wants: 'voice' | 'camera'; resolve: (ok: boolean) => void } | null>(null);
  const ensureConsent = useCallback(
    (cap: 'voice' | 'camera') => {
      const c = learnerStore.getState().consents;
      if (c[aiConsentKey(version)] && c[cap]) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => setConsentAsk({ wants: cap, resolve }));
    },
    [version]
  );

  const photoButton = useRef<HTMLButtonElement>(null);
  const [studyOpen, setStudyOpen] = useState(false);
  const closePhotoStudy = useCallback(() => setStudyOpen(false), []);
  const call = useTutorCall(ensureConsent);

  // --- lịch sử ---
  const [historyOpen, setHistoryOpen] = useState(false);
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const refresh = useCallback(async () => setRows(mod ? await mod.listConversations() : []), [mod]);
  const openHistory = () => {
    setHistoryOpen(true);
    void refresh();
  };
  const toNewChat = () => {
    setHistoryOpen(false);
    onNewChat();
  };

  const { tail, followOnSend } = useFollowReply(messages, true);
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

  return (
    <>
      <CuFrame fill zone="story" eyebrow={t('chatEyebrow')} title={t('chatHero', { name: tutorName })} folio={{ prop: 'letter-note', label: t('chatFolio') }}>
        <section className="card chat-card" aria-label={tutorName}>
          {isMock && (
            <p role="status" data-testid="mock-banner" className="chat-note" style={{ margin: 0 }}>
              {t('mockBanner')}
            </p>
          )}
          <ChatHeader remaining={remaining} tutorName={tutorName} avatar={avatar} onHistory={openHistory} ensureConsent={ensureConsent} />
          <div role="log" aria-label={t('log')} tabIndex={0} className="chat-log">
            <div className="chat-shortcuts" role="group" aria-label={t('chatShortcuts')}>
              <Link to="/nhap-vai" className="chat-chip">{t('roleplayLink')}</Link>
              <button type="button" className="chat-chip" onClick={() => void call(0)}>{t('voiceShortcut')}</button>
              <button type="button" className="chat-chip" disabled={busy || remaining?.visionImages === 0} onClick={() => photoButton.current?.click()}>{t('photoShortcut')}</button>
            </div>
            {messages.length === 0 && (
              <>
                <button type="button" className="chat-sample" aria-expanded={samples} onClick={() => setSamples((v) => !v)}>
                  <CuIcon id="chat" />
                  <span>
                    <small>{t('sampleEyebrow')}</small>
                    <strong>{t('sampleTitle')}</strong>
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className={samples ? 'open' : undefined}>
                    <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                {samples ? (
                  <>
                    <div className="chat-hello-card">
                      {avatar && <img className="cast" src={CU_CAST.wave} alt="" width={64} height={72} />}
                      <div>
                        <small>CU TÍT</small>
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
                  </>
                ) : (
                  <div className="chat-row">
                    {avatar && <img className="cast" src={CU_CAST.wave} alt="" width={40} height={44} />}
                    <p className="chat-bub chat-hello">{t('chatEmpty', { name: tutorName })}</p>
                  </div>
                )}
              </>
            )}
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} tutorName={tutorName} avatar={avatar} onResend={(id) => { followOnSend(); void resend(id); }} />
            ))}
            <div ref={tail} />
          </div>
          <p className="sr-only" aria-live="polite">
            {announce}
          </p>
          <Composer photoButton={photoButton} photoStudy={photoStudy ? () => setStudyOpen(true) : undefined} busy={busy} remaining={remaining} placeholder={t('composerPlaceholder')} ensureConsent={ensureConsent} onSend={(text, o) => { followOnSend(); void send(text, o); }} onCancel={cancel} />
        </section>
        <aside className="chat-aside" aria-label={t('asideToday')}>
          <div>
            <small>{t('asideToday')}</small>
            <p className="big">
              {minutes} <span>{t('asideMinutes', { goal })}</span>
            </p>
            <p className="bar" role="presentation">
              <span style={{ width: `${Math.min(100, Math.round((minutes / Math.max(1, goal)) * 100))}%` }} />
            </p>
            <p>{t('asideHint')}</p>
            <Link to="/">{t('asideTasks')}</Link>
          </div>
          <div className="tip">
            <small>{t('asideTipEyebrow')}</small>
            <h3>{t('asideTipTitle')}</h3>
            <p>{t('asideTipText')}</p>
            <Link to="/xung-ho">{t('asideTipLink')}</Link>
          </div>
        </aside>
      </CuFrame>
      {studyOpen && photoStudy?.(closePhotoStudy)}
      {historyOpen && (
        <HistorySheet
          conversations={rows}
          onClose={() => setHistoryOpen(false)}
          onNew={toNewChat}
          onOpen={(id) => {
            setHistoryOpen(false);
            onNavigate(`/hoi-thoai?cuoc=${encodeURIComponent(id)}`);
          }}
          onDelete={async (id) => {
            await mod?.deleteConversation(id);
            if (id === convId.current) return toNewChat();
            await refresh();
          }}
          onDeleteAll={async () => {
            await mod?.deleteAll();
            toNewChat();
          }}
        />
      )}
      {consentAsk && (
        <AiConsentDialog
          version={version}
          wants={consentAsk.wants}
          onDone={(r) => {
            const ok = r.confirmed && (consentAsk.wants === 'voice' ? r.voice : r.camera);
            consentAsk.resolve(ok);
            setConsentAsk(null);
          }}
        />
      )}
    </>
  );
}
