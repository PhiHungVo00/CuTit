import { getRoleplayScenarios } from '../../../../packages/content/src/scenarios/scenarios';
import { getDeviceSettings, readDeviceSettings, useReduceMotion } from './deviceSettings';
import { getSpeechPreferences, playSample, stopSample, type Dialect } from '../audio/playSample';
/**
 * Màn Nhập vai (`/nhap-vai`) — dựng theo web `RoleplayScreen.tsx`
 * (`apps/mfe-conversation/src/roleplay/`, `packages/ui/src/cu/cu-know.css`)
 * và ảnh mẫu `_ref/05-nhap-vai.png`.
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GatewayRequestError, kindForStatus } from '@vietlearning/api-client';
import { gatewayConfig } from '@vietlearning/api-client/config';
import {
  APP_BUILD_HEADER,
  APP_CHANNEL_HEADER,
} from '@vietlearning/contracts/api/appVersion';
import {
  ChatEventSchema,
  VoiceTurnRequestSchema,
  type AgentUIBlock,
  type ChatCorrection,
  type ChatEvent,
  type ChatHistoryItem,
  type NewWord,
} from '@vietlearning/contracts/api/chat';
import { sanitizeAgentBlocks } from '../../../../packages/ui/src/agent-blocks/sanitize';
import { session, type AuthUser } from '../auth/session';
import { handleUpdateRequiredBody } from '../update/bridge';
import { chatFailure } from '../chat/chatFailure';
import { AgentBlockView } from '../chat/AgentBlockView';
import { ChatIcon } from '../chat/ChatIcon';
import { chatOwner } from '../chat/chatGateway';
import { appendRealChatTurn, listChatHistory, type HistoryThread } from '../chat/historyStore';
import { ListenControls } from '../chat/ListenControls';
import { SessionSummary } from '../chat/SessionSummary';
import { buildSummary } from '../chat/summaryItems';
import { useChatVoice } from '../chat/useChatVoice';
import { celebrateFinish, currentStreak } from '../lesson/answerFeedback';
import { findLesson } from '../lesson/contentData';
import { completeLesson, getLearningState, recordAttempt } from '../lesson/learningStore';
import { conversationMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { secureUuid } from '../crypto/secureUuid';
import { theme } from '../theme';
import { setTourTargetScroller, tourTarget } from '../shell/tourTargets';
import {
  AppKeyboardAvoidingScrollView,
  useRevealFocusedInput,
} from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
import {
  CAST_IMAGES,
  type RoleplayScenario,
} from './moreData';
import { MoreIcon, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';

const SCENARIO_CAST = [
  CAST_IMAGES.mai,
  CAST_IMAGES.elder,
  CAST_IMAGES.wave,
  CAST_IMAGES.happy,
  CAST_IMAGES.think,
  CAST_IMAGES.coach,
] as const;

const DIALECT_LABEL: Record<RoleplayScenario['targetDialect'], string> = {
  all: 'Mọi miền',
  north: 'Miền Bắc',
  central: 'Miền Trung',
  south: 'Miền Nam',
};

function castBgForIndex(index: number): string {
  const nth = index + 1;
  if (nth % 3 === 0) return theme.colors.zonePractice;
  if (nth % 2 === 0) return theme.colors.zoneTrail;
  return theme.colors.zoneStory;
}

type RoleplayOwner = Pick<AuthUser, 'userId' | 'kind'>;
const sameRoleplayOwner = (a?: RoleplayOwner | null, b?: RoleplayOwner | null) => !!a && !!b && a.userId === b.userId && a.kind === b.kind;

type RoleplayMessage = {
  id: number;
  role: 'user' | 'tutor';
  text: string;
  pending?: boolean;
  mock?: boolean;
  correction?: ChatCorrection;
  blocks?: AgentUIBlock[];
  error?: string;
  canRetry?: boolean;
};

type DoneEvent = Extract<ChatEvent, { type: 'done' }>;

function streamRoleplayTurn(
  payload: {
    sessionId: string;
    scenarioId: string;
    targetDialect: 'north' | 'central' | 'south';
    userText: string;
    history: ChatHistoryItem[];
    persona: string;
    correctionLevel: 'gentle' | 'strict' | 'off';
    learnerLevel: number;
  },
  token: string,
  lang: 'vi' | 'en',
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<DoneEvent> {
  const parsed = VoiceTurnRequestSchema.safeParse({
    ...payload,
    explanationLanguage: lang,
  });
  if (!parsed.success) {
    return Promise.reject(
      new GatewayRequestError('invalid-request', 'Tin nhắn không hợp lệ'),
    );
  }
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Đã dừng'));
      return;
    }
    const xhr = new XMLHttpRequest();
    const { baseUrl, appBuild, appChannel, timeoutMs, onAccountLocked } = gatewayConfig();
    let offset = 0;
    let buffer = '';
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const close = () => {
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      xhr.abort();
    };
    const fail = (err: unknown) => {
      if (settled) return;
      close();
      reject(err);
    };
    const onAbort = () => fail(new Error('Đã dừng'));
    const watch = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(
        () => fail(new GatewayRequestError('timeout', 'Hết thời gian chờ')),
        delay,
      );
    };
    const read = () => {
      if (settled || xhr.status < 200 || xhr.status >= 300) return;
      try {
        buffer += xhr.responseText.slice(offset);
        offset = xhr.responseText.length;
        let boundary: RegExpExecArray | null;
        while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
          const frame = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          const data = frame
            .split(/\r?\n/)
            .filter(line => line.startsWith('data:'))
            .map(line => line.slice(5).trimStart())
            .join('\n');
          if (!data) continue;
          const event = ChatEventSchema.parse(JSON.parse(data));
          if (event.type === 'error') {
            throw new GatewayRequestError(
              'server',
              event.message ?? 'Gia sư gặp lỗi khi trả lời.',
              undefined,
              event.code,
            );
          }
          if (event.type === 'done') {
            close();
            resolve(event);
            return;
          }
          watch(15_000);
          onEvent(event);
        }
      } catch (err) {
        fail(err);
      }
    };
    xhr.onprogress = read;
    xhr.onerror = () =>
      fail(new GatewayRequestError('offline', 'Mất kết nối giữa chừng'));
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let details: Record<string, unknown> | undefined;
        try {
          const json: unknown = JSON.parse(xhr.responseText);
          if (json && typeof json === 'object' && !Array.isArray(json)) {
            details = json as Record<string, unknown>;
          }
        } catch {
          // Bỏ qua nếu thân lỗi rỗng.
        }
        const code =
          typeof details?.error === 'string' ? details.error : undefined;
        if (xhr.status === 426) handleUpdateRequiredBody(details);
        if (code === 'account_locked') onAccountLocked?.();
        fail(
          new GatewayRequestError(
            kindForStatus(xhr.status),
            'Gateway trả lỗi',
            xhr.status,
            code,
            details,
          ),
        );
        return;
      }
      read();
      if (!settled) {
        fail(
          new GatewayRequestError('offline', 'Câu trả lời bị ngắt giữa chừng'),
        );
      }
    };
    try {
      xhr.open('POST', `${baseUrl}/v1/chat/turn`);
      xhr.setRequestHeader('Accept', 'text/event-stream');
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      if (appBuild !== undefined) {
        xhr.setRequestHeader(APP_BUILD_HEADER, String(appBuild));
      }
      if (appChannel) {
        xhr.setRequestHeader(APP_CHANNEL_HEADER, appChannel);
      }
      signal.addEventListener('abort', onAbort, { once: true });
      watch(Math.min(timeoutMs, 15_000));
      xhr.send(JSON.stringify(parsed.data));
    } catch (err) {
      fail(err);
    }
  });
}

function TaskMark({ done }: { done: boolean }) {
  return done ? (
    <ChatIcon name="luyen-tap" size={16} color={theme.colors.heading} />
  ) : (
    <View style={styles.taskCircle} />
  );
}

function RoleplaySession({
  scenario,
  onExit,
  onOpenRoute,
  lessonId,
  archived,
  onScrollEnd,
}: {
  scenario: RoleplayScenario;
  onExit: () => void;
  onOpenRoute: (route: string) => void;
  /** Cuộn cả màn tới lời mới nhất, như web. */
  onScrollEnd: (animated: boolean) => void;
  lessonId?: string;
  archived?: { thread: HistoryThread; owner: RoleplayOwner };
}) {
  const t = conversationMessages.useT();
  const lang = useUiLanguage();
  const reduceMotion = useReduceMotion();
  const revealFocusedInput = useRevealFocusedInput();
  const [sessionId] = useState(() => archived?.thread.id ?? secureUuid());
  const [messages, setMessages] = useState<RoleplayMessage[]>(() => archived?.thread.messages ?? []);
  const boundOwner = useRef<RoleplayOwner | undefined>(archived?.owner);
  const leaving = useRef(false);
  const exit = useRef(onExit);
  exit.current = onExit;
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [turnPhase, setTurnPhase] = useState<'sending' | 'replying'>();
  const [done, setDone] = useState<number[]>([]);
  const [corrections, setCorrections] = useState<ChatCorrection[]>([]);
  const [words, setWords] = useState<NewWord[]>([]);
  const [ended, setEnded] = useState(false);
  const [xp, setXp] = useState<number>();
  const [learnerDialect, setLearnerDialect] = useState<Dialect>('north');
  const turns = useRef(0);
  const endedRef = useRef(false);
  const seqRef = useRef(Math.max(0, ...(archived?.thread.messages.map(m => m.id) ?? [])));
  const abortRef = useRef<AbortController | null>(null);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(scrollTimer.current), []);

  const voice = useChatVoice(text => setDraft(prev => (prev ? `${prev} ${text}` : text)));

  useEffect(() => {
    leaving.current = false;
    void getSpeechPreferences().then(prefs => setLearnerDialect(prefs.dialect));
    const unsubscribe = session.onUserChange(event => {
      // Khách được tạo lười trong lượt đầu; không có hội thoại cũ để lộ.
      if (!boundOwner.current && event.reason === 'guest') return;
      leaving.current = true;
      abortRef.current?.abort();
      setMessages([]);
      setDraft('');
      exit.current();
    });
    return () => {
      leaving.current = true;
      unsubscribe();
      abortRef.current?.abort();
      stopSample();
    };
  }, []);

  const allDone = done.length === scenario.tasks.length;
  const targetDialect =
    scenario.targetDialect === 'all' ? learnerDialect : scenario.targetDialect;

  const sendMessage = async (retry?: { id: number; text: string }) => {
    const text = (retry ? retry.text : draft).trim().slice(0, 500);
    if (!text || busy || abortRef.current || leaving.current) return;
    if (!retry) setDraft('');
    voice.clearNote();
    const userId = retry?.id ?? ++seqRef.current;
    const tutorId = ++seqRef.current;
    const history: ChatHistoryItem[] = messages
      .filter(m => m.id !== userId && !m.pending && !m.error && !m.mock && m.text)
      .slice(-10)
      .map(m => ({ role: m.role, text: m.text.slice(0, 500) }));

    setMessages(prev => [
      ...(retry
        ? prev.map(m => (m.id === userId ? { ...m, error: undefined, canRetry: undefined, correction: undefined } : m))
        : [...prev, { id: userId, role: 'user' as const, text }]),
      { id: tutorId, role: 'tutor' as const, text: '', pending: true },
    ]);
    setBusy(true);
    setTurnPhase('sending');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const owner = await chatOwner();
      if (leaving.current || controller.signal.aborted || session.blockedReason() ||
          boundOwner.current && !sameRoleplayOwner(boundOwner.current, owner)) return;
      boundOwner.current = owner;
      const live = () => !leaving.current && !controller.signal.aborted &&
        sameRoleplayOwner(boundOwner.current, owner) && !session.blockedReason();
      const settings = typeof readDeviceSettings === 'function'
        ? await readDeviceSettings().catch(() => (typeof getDeviceSettings === 'function' ? getDeviceSettings() : undefined))
        : (typeof getDeviceSettings === 'function' ? getDeviceSettings() : undefined);
      const learnerLevel = Math.max(
        1,
        Math.min(6, (typeof getLearningState === 'function' ? getLearningState() : undefined)?.onboarding?.level ?? 1),
      );
      let token = await session.getUserToken(owner);
      let pendingCorrections: ChatCorrection[] = [];
      let pendingBlocks: AgentUIBlock[] | undefined;
      const run = (tok: string) => {
        pendingCorrections = [];
        pendingBlocks = undefined;
        return streamRoleplayTurn(
          {
            sessionId,
            scenarioId: scenario.id,
            targetDialect,
            userText: text,
            history,
            persona: settings?.persona ?? 'be_cu_tit',
            correctionLevel: settings?.correctionLevel ?? 'gentle',
            learnerLevel,
          },
          tok,
          lang,
          event => {
            if (!live()) return;
            setTurnPhase('replying');
            if (event.type === 'token') {
              setMessages(prev =>
                prev.map(m =>
                  m.id === tutorId ? { ...m, text: m.text + event.text } : m,
                ),
              );
            } else if (event.type === 'correction') {
              pendingCorrections.push(event.correction);
            } else if (event.type === 'blocks') {
              pendingBlocks = sanitizeAgentBlocks(event.blocks);
            }
          },
          controller.signal,
        );
      };
      let result: DoneEvent;
      try {
        result = await run(token);
      } catch (err) {
        if (
          !controller.signal.aborted &&
          err instanceof GatewayRequestError &&
          err.status === 401
        ) {
          token = await session.getUserToken(owner, token);
          result = await run(token);
        } else {
          throw err;
        }
      }
      const after = await session.info();
      if (!live() || !sameRoleplayOwner(after, owner)) return;
      if (result.mock !== false)
        throw new GatewayRequestError('unavailable', 'Gia sư chưa sẵn sàng', 503, 'llm_busy');
      turns.current++;
      setMessages(prev =>
        prev.map(m =>
          m.id === tutorId
            ? { ...m, text: result.reply, pending: false, mock: false, blocks: pendingBlocks }
            : m.id === userId
              ? { ...m, correction: pendingCorrections.at(-1) }
              : m,
        ),
      );
      if (typeof recordAttempt === 'function') recordAttempt('conversation', pendingCorrections.length === 0);
      if (pendingCorrections.length) setCorrections(prev => [...prev, ...pendingCorrections]);
      if (result.completedTasks?.length) {
        setDone(prev =>
          Array.from(new Set([...prev, ...result.completedTasks!.filter(task => task >= 0 && task < scenario.tasks.length)])).sort(
            (a, b) => a - b,
          ),
        );
      }
      if (result.newWords?.length) {
        setWords(prev => [...prev, ...result.newWords!]);
      }
      // Lưu chỉ chữ của lượt thật; mở lại từ lịch sử không có lessonId nên
      // không thể nhận lại XP bài học hoặc tự khôi phục thành tích cũ.
      await appendRealChatTurn(owner.userId, {
        id: sessionId, scenarioId: scenario.id,
        turnsSince: (archived?.thread.turnsSince ?? 0) + turns.current, mock: result.mock,
        user: { id: userId, role: 'user', text, correction: pendingCorrections.at(-1) },
        tutor: { id: tutorId, role: 'tutor', text: result.reply, blocks: pendingBlocks },
      }, live).catch(() => undefined);
    } catch (err) {
      if (leaving.current) return;
      const info = controller.signal.aborted
        ? { text: lang === 'en' ? 'Stopped.' : 'Đã dừng.', retry: true }
        : chatFailure(err);
      setMessages(prev =>
        prev
          .filter(m => m.id !== tutorId)
          .map(m => (m.id === userId ? { ...m, error: info.text, canRetry: info.retry } : m)),
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!leaving.current) {
        setBusy(false);
        setTurnPhase(undefined);
        clearTimeout(scrollTimer.current);
        scrollTimer.current = setTimeout(() => onScrollEnd(!reduceMotion), 80);
      }
    }
  };

  const scenarioTitle = lang === 'en' ? scenario.titleEn || scenario.title : scenario.title;
  const scenarioLocation = lang === 'en' ? scenario.locationEn || scenario.location : scenario.location;
  const scenarioTasks = lang === 'en' && scenario.tasksEn?.length ? scenario.tasksEn : scenario.tasks;

  const lesson = lessonId ? findLesson(lessonId)?.lesson : undefined;
  const lessonTitle = (lang === 'en' ? lesson?.titleEn : lesson?.title) ?? scenarioTitle;

  if (ended) {
    return (
      <View accessibilityLiveRegion="polite" style={styles.card}>
        <Text style={styles.summaryTitle}>
          {t('summary', { done: done.length, total: scenarioTasks.length })}
        </Text>
        {lessonId ? (
          <Text style={xp === undefined ? styles.caption : styles.lessonDone}>
            {xp === undefined ? t('lessonNotCounted') : t('lessonDoneXp', { lesson: lessonTitle, xp })}
          </Text>
        ) : null}
        <View style={styles.tasksList}>
          {scenarioTasks.map((task, i) => {
            const isDone = done.includes(i);
            return (
              <View
                key={task}
                accessible
                accessibilityLabel={`${task}${t(isDone ? 'taskDone' : 'taskTodo')}`}
                style={styles.taskRow}
              >
                <TaskMark done={isDone} />
                <Text style={styles.taskText}>{task}</Text>
              </View>
            );
          })}
        </View>

        <SessionSummary items={buildSummary(corrections, words, text => t('youWrote', { text }))} />

        <Pressable
          testID="roleplay-other-scenario"
          accessibilityRole="button"
          onPress={onExit}
          style={({ pressed }) => [
            styles.ctaBtn,
            pressed && styles.ctaBtnPressed,
          ]}
        >
          <Text style={styles.ctaText}>{t(lessonId ? 'backToPath' : 'otherScenario')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.sessionWrap}>
      {/* Thẻ nhiệm vụ */}
      <View style={styles.card}>
        <Text style={styles.sessionTitle}>
          {scenarioTitle} · {scenarioLocation}
        </Text>
        <View accessibilityLabel={t('tasks')} style={styles.tasksList}>
          {scenarioTasks.map((task, i) => {
            const isDone = done.includes(i);
            return (
              <View
                key={task}
                accessible
                accessibilityLabel={`${task}${t(isDone ? 'taskDone' : 'taskTodo')}`}
                style={styles.taskRow}
              >
                <TaskMark done={isDone} />
                <Text style={[styles.taskText, isDone && styles.taskDone]}>
                  {task}
                </Text>
              </View>
            );
          })}
        </View>
        {scenario.reviewed === false ? (
          <Text style={styles.draftScenario}>
            {t('draftScenario')}
          </Text>
        ) : null}
      </View>

      {/* Khung hội thoại */}
      <View style={styles.chatBox}>
        <View accessibilityRole="list" accessibilityLabel={t('log')} style={styles.chatMessages}>
          {messages.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyHint}>
                {t('rpEmpty', { place: scenarioLocation, task: scenarioTasks[0] })}
              </Text>
            </View>
          ) : (
            messages.map(m => (
              <View key={m.id} style={[styles.turn, m.role === 'user' ? styles.turnUser : styles.turnTutor]}>
                <View style={[styles.bubble, m.role === 'user' ? styles.bubbleUser : styles.bubbleTutor]}>
                  {m.role !== 'user' ? (
                    <Text style={styles.bubbleRole}>
                      {t('npc')}
                      {m.mock ? t('mockLabel') : ''}
                    </Text>
                  ) : null}
                  <Text style={[styles.bubbleText, m.role === 'user' && styles.bubbleTextUser]}>
                    {m.pending && !m.text ? t('state.STREAMING') : m.text}
                  </Text>
                </View>
                {m.role !== 'user' && !m.pending && !m.error && m.text ? (
                  <ListenControls
                    label={t('listen')}
                    slowLabel={t('listenSlow')}
                    onListen={async slow => {
                      let ok = true;
                      await playSample(m.text, { dialect: targetDialect, slow, onUnavailable: () => { ok = false; } });
                      return ok;
                    }}
                  />
                ) : null}
                {m.role !== 'user' && m.blocks?.map(block => (
                  <AgentBlockView key={block.id} block={block} onOpenRoute={onOpenRoute} />
                ))}
                {m.correction ? (
                  <View style={styles.correctionBox}>
                    <Text style={styles.correctionTitle}>
                      {t('shouldWrite')} {m.correction.corrected}
                    </Text>
                    <Text style={styles.correctionDesc}>
                      {m.correction.explanation}
                    </Text>
                  </View>
                ) : null}
                {m.error ? (
                  <View accessibilityRole="alert" style={styles.errorAlert}>
                    <Text style={styles.bubbleError}>{m.error}</Text>
                    {m.canRetry ? (
                      <Pressable
                        testID="roleplay-retry"
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() => void sendMessage({ id: m.id, text: m.text })}
                        style={({ pressed }) => [styles.retryBtn, pressed && styles.pressedSoft]}
                      >
                        <Text style={styles.retryBtnText}>{t('retry')}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ))
          )}
        </View>

        {busy ? (
          <Text accessibilityLiveRegion="polite" style={styles.voiceNote}>
            {t(turnPhase === 'sending' ? 'state.UPLOADING' : 'state.STREAMING')}
          </Text>
        ) : null}
        {voice.recording || voice.uploading ? (
          <Text accessibilityLiveRegion="polite" style={styles.voiceNote}>
            {t(voice.recording ? 'recHint' : 'transcribing')}
          </Text>
        ) : null}
        {voice.note ? (
          <View style={styles.voiceNoteWrap}>
            <Text style={styles.voiceNote}>{voice.note}</Text>
            {voice.errorCode === 'permission-denied' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void Linking.openSettings().catch(() => undefined)}
                style={({ pressed }) => [styles.retryBtn, pressed && styles.pressedSoft]}
              >
                <Text style={styles.retryBtnText}>{t('openSettings')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <View style={styles.composerRow}>
          <TextInput
            testID="roleplay-input"
            accessibilityLabel={t('messageLabel')}
            value={draft}
            onChangeText={setDraft}
            onFocus={revealFocusedInput}
            placeholder={t(voice.recording ? 'listening' : 'npcPlaceholder')}
            maxLength={500}
            placeholderTextColor={theme.colors.inkMuted}
            returnKeyType="send"
            onSubmitEditing={() => void sendMessage()}
            style={styles.composerInput}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(voice.recording ? 'stopRec' : 'speak')}
            accessibilityState={{ disabled: busy || voice.uploading }}
            disabled={busy || voice.uploading}
            onPress={voice.toggle}
            style={[
              styles.micBtn,
              voice.recording && styles.micBtnRecording,
              (busy || voice.uploading) && styles.sendBtnDisabled,
            ]}
          >
            <Text style={[styles.composerBtnText, voice.recording && styles.composerBtnTextOn]}>
              {t(voice.recording ? 'stop' : 'micShort')}
            </Text>
          </Pressable>
          <Pressable
            testID="roleplay-send"
            accessibilityRole="button"
            accessibilityLabel={t('send')}
            disabled={busy || !draft.trim()}
            onPress={() => void sendMessage()}
            style={[
              styles.sendBtn,
              (busy || !draft.trim()) && styles.sendBtnDisabled,
            ]}
          >
            <Text style={[styles.composerBtnText, styles.composerBtnTextOn]}>{t('send')}</Text>
          </Pressable>
        </View>
      </View>

      <Pressable
        testID="roleplay-finish"
        accessibilityRole="button"
        onPress={() => {
          if (endedRef.current) return;
          endedRef.current = true;
          abortRef.current?.abort();
          stopSample();
          if (lessonId && turns.current > 0) {
            const streakBefore = currentStreak();
            setXp(completeLesson(lessonId, { total: scenario.tasks.length, firstTryCorrect: done.length }).xp);
            celebrateFinish(streakBefore);
          }
          setEnded(true);
        }}
        style={({ pressed }) => [
          allDone ? styles.ctaBtn : styles.finishQuietBtn,
          pressed && (allDone ? styles.ctaBtnPressed : styles.pressedSoft),
        ]}
      >
        <Text style={allDone ? styles.ctaText : styles.quietText}>
          {t(allDone ? 'finishAll' : 'finish')}
        </Text>
      </Pressable>
    </View>
  );
}

export function RoleplaySubScreen({ open, onBack, route, scenarioId, lessonId }: SubRouteProps & {
  scenarioId?: string;
  lessonId?: string;
}) {
  const t = conversationMessages.useT();
  const lang = useUiLanguage();
  const [scenario, setScenario] = useState<RoleplayScenario | null>(
    () => getRoleplayScenarios().find(item => item.id === scenarioId) ?? null,
  );
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollYRef = useRef(0);
  useEffect(() => {
    return setTourTargetScroller(['roleplay-intro', 'roleplay-start'], {
      scrollTo: y => scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: false }),
      getScrollY: () => scrollYRef.current,
      measureViewport: () => new Promise(resolve => {
        const node = scrollRef.current as unknown as {
          measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
        } | null;
        if (!node || typeof node.measureInWindow !== 'function') { resolve(null); return; }
        node.measureInWindow((x, y, width, height) =>
          resolve(width > 0 && height > 0 ? { x, y, width, height } : null));
      }),
    });
  }, []);
  const archiveId = !lessonId && route ? new URLSearchParams(route.split('?')[1] ?? '').get('cuoc') : null;
  const [archived, setArchived] = useState<{ thread: HistoryThread; owner: RoleplayOwner }>();
  const [archiveStatus, setArchiveStatus] = useState<'loading' | 'missing' | 'ready'>(archiveId ? 'loading' : 'ready');
  useEffect(() => {
    if (!archiveId) return;
    let active = true;
    const unsubscribe = session.onUserChange(() => {
      active = false;
      setArchived(undefined);
      setScenario(null);
      setArchiveStatus('missing');
    });
    void (async () => {
      try {
        const owner = await session.info();
        if (!owner || !active || session.blockedReason()) return;
        const rows = await listChatHistory(owner.userId, () => active && !session.blockedReason());
        const thread = rows.find(row => row.id === archiveId && !!row.scenarioId);
        const restored = thread && getRoleplayScenarios().find(item => item.id === thread.scenarioId);
        const after = await session.info();
        if (active && restored && thread && sameRoleplayOwner(owner, after) && !session.blockedReason()) {
          setArchived({ thread, owner });
          setScenario(restored);
          setArchiveStatus('ready');
          active = false;
        }
      } catch {
        // Chỉ báo không thể mở cuộc đã lưu, không dựng transcript thay thế.
      } finally {
        if (active) setArchiveStatus('missing');
      }
    })();
    return () => { active = false; unsubscribe(); };
  }, [archiveId]);

  return (
    <AppKeyboardAvoidingScrollView
      iosPadding={false}
      ref={scrollRef}
      onScroll={event => { scrollYRef.current = event.nativeEvent.contentOffset.y; }}
      scrollEventThrottle={32}
      testID="roleplay-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <MoreZoneHeader
        zone="story"
        eyebrow={t('roleplayEyebrow')}
        title={t('roleplayTitle')}
        marginBottom={12}
      />

      {/* Nút quay lại: icon chat + "Trò chuyện" */}
      <View style={styles.backWrap}>
        <Pressable
          testID="roleplay-back"
          accessibilityRole="button"
          accessibilityLabel={t(lessonId ? 'backToPath' : 'chatLink')}
          onPress={lessonId ? onBack : () => open('/cu-tit')}
          style={({ pressed }) => [
            styles.backBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <MoreIcon id="chat-outline" size={18} color={theme.colors.ink} />
          <Text style={styles.backText}>{t(lessonId ? 'backToPath' : 'chatLink')}</Text>
        </Pressable>
      </View>

      {scenario ? (
        <RoleplaySession
          key={archived?.thread.id ?? scenario.id}
          scenario={scenario}
          lessonId={archived ? undefined : lessonId}
          archived={archived}
          onOpenRoute={open}
          onScrollEnd={animated => scrollRef.current?.scrollToEnd({ animated })}
          onExit={lessonId || archived ? onBack : () => setScenario(null)}
        />
      ) : archiveId && archiveStatus !== 'ready' ? (
        <Text style={styles.caption} accessibilityLiveRegion="polite">{archiveStatus === 'loading'
          ? (lang === 'en' ? 'Opening chat history…' : 'Đang mở lịch sử trò chuyện…')
          : (lang === 'en' ? 'This saved conversation is unavailable.' : 'Không mở được cuộc trò chuyện đã lưu.')}</Text>
      ) : (
        <>
          {/* Hero Card (.card.route-mock) */}
          <View style={styles.heroShadow}>
            <View style={styles.heroCard}>
              <View ref={tourTarget('roleplay-intro')} collapsable={false} style={styles.mockHero}>
                <View style={styles.mockHeroCopy}>
                  <Text style={styles.heroEyebrow}>{t('roleplayKicker')}</Text>
                  <Text style={styles.heroTitle}>{t('roleplayPick')}</Text>
                  <Text style={styles.heroDesc}>
                    {t('roleplayLead')}
                  </Text>
                </View>
                <View style={styles.mockArt} pointerEvents="none">
                  <View style={styles.artCircle} />
                  <Image
                    source={CAST_IMAGES.mai}
                    style={styles.artCast}
                    resizeMode="contain"
                    accessibilityIgnoresInvertColors
                  />
                  <View style={styles.artProp}>
                    <CuIcon id="market-prop" width={54} height={44} />
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* Danh sách tình huống */}
          <View style={styles.scenarioList}>
            {getRoleplayScenarios().map((s, i) => (
              <Pressable
                key={s.id}
                ref={i === 0 ? tourTarget('roleplay-start') : undefined}
                testID={`roleplay-scenario-${s.id}`}
                accessibilityRole="button"
                onPress={() => setScenario(s)}
                style={({ pressed }) => [
                  styles.scenarioCard,
                  pressed && styles.scenarioCardPressed,
                ]}
              >
                <View
                  style={[
                    styles.scenarioCastBox,
                    { backgroundColor: castBgForIndex(i) },
                  ]}
                >
                  <Image
                    source={SCENARIO_CAST[i % SCENARIO_CAST.length]}
                    style={styles.scenarioCastImg}
                    resizeMode="contain"
                    accessibilityIgnoresInvertColors
                  />
                </View>
                <View style={styles.scenarioCopy}>
                  <Text style={styles.scenarioTitle}>{lang === 'en' ? s.titleEn || s.title : s.title}</Text>
                  <Text style={styles.scenarioMeta}>
                    {`${lang === 'en' ? s.locationEn || s.location : s.location} · ${t(`dialect.${s.targetDialect}`)} · ${t('taskCount', { n: s.tasks.length })}`}
                  </Text>
                  <Text style={styles.scenarioStart}>
                    {t('startWithTask', { task: lang === 'en' && s.tasksEn?.length ? s.tasksEn[0] : s.tasks[0] })}
                  </Text>
                </View>
                <MoreIcon
                  id="chevron-right"
                  size={20}
                  color={theme.colors.ink}
                />
              </Pressable>
            ))}
          </View>
        </>
      )}
    </AppKeyboardAvoidingScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 24,
  },
  backWrap: {
    marginBottom: 13,
  },
  backBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  backText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    opacity: 0.75,
  },
  heroShadow: {
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.bookLayer,
    paddingBottom: 3,
    marginBottom: 14,
  },
  heroCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  mockHero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 137,
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: theme.colors.zoneStory,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: theme.colors.bookRim,
  },
  mockHeroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  heroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 29,
    letterSpacing: -0.7,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 6,
    includeFontPadding: false,
  },
  heroDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  mockArt: {
    width: 92,
    height: 104,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  artCircle: {
    position: 'absolute',
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    top: 4,
  },
  artCast: {
    width: 64,
    height: 64,
    position: 'absolute',
    left: 2,
    top: 6,
  },
  artProp: {
    position: 'absolute',
    right: -4,
    bottom: 0,
  },
  scenarioList: {
    gap: 10,
  },
  scenarioCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  scenarioCardPressed: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
  },
  scenarioCastBox: {
    width: 64,
    height: 64,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  scenarioCastImg: {
    width: 60,
    height: 60,
  },
  scenarioCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  scenarioTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 21.6,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  scenarioMeta: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  scenarioStart: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  // Session styles
  sessionWrap: {
    gap: 14,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    gap: 8,
  },
  sessionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  tasksList: {
    gap: 6,
  },
  taskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  taskCircle: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: theme.colors.lineStrong,
  },
  taskMarkDone: {
    fontSize: 14,
    color: theme.colors.heading,
    lineHeight: 16,
  },
  taskText: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  taskDone: {
    color: theme.colors.inkMuted,
    textDecorationLine: 'line-through',
  },
  draftScenario: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    fontStyle: 'italic',
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  chatBox: {
    gap: 12,
  },
  chatMessages: {
    minHeight: 160,
    gap: 12,
  },
  emptyBox: {
    borderRadius: 12,
    padding: 12,
    backgroundColor: theme.colors.surface2,
  },
  emptyHint: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 23,
    color: theme.colors.inkSoft,
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleUser: {
    borderBottomRightRadius: 6,
    backgroundColor: theme.colors.accent,
  },
  turn: {
    gap: 6,
  },
  turnUser: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
    maxWidth: '85%',
  },
  turnTutor: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
    maxWidth: '90%',
  },
  bubbleTutor: {
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
  },
  bubbleRole: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  bubbleText: {
    fontFamily: theme.fonts.body,
    fontSize: 16,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  bubbleTextUser: {
    color: theme.colors.accentInk,
  },
  correctionBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: theme.colors.surface,
  },
  correctionTitle: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  correctionDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkMuted,
  },
  bubbleError: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12.5,
    color: theme.colors.dangerInk,
  },
  voiceNote: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkMuted,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
  },
  micBtn: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    paddingHorizontal: 12,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnRecording: {
    borderColor: theme.colors.danger,
    backgroundColor: theme.colors.danger,
  },
  composerBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  composerBtnTextOn: {
    color: theme.colors.accentInk,
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
    fontFamily: theme.fonts.body,
    fontSize: 16,
    color: theme.colors.ink,
  },
  sendBtn: {
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 16,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  ctaBtn: {
    minHeight: 47,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginBottom: 3,
  },
  ctaBtnPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  finishQuietBtn: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  summaryTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: theme.colors.ink,
  },
  errorAlert: {
    gap: 8,
    marginTop: 6,
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.dangerSoft,
  },
  voiceNoteWrap: {
    gap: 6,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
  },
  retryBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  lessonDone: { marginTop: 8, fontFamily: theme.fonts.bodyExtraBold, fontSize: 15, lineHeight: 23, color: theme.colors.ink },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
});
