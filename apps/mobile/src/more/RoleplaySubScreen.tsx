import { getRoleplayScenarios } from '../../../../packages/content/src/scenarios/scenarios';
import { useReduceMotion } from './deviceSettings';
import { getSpeechPreferences, playSample, stopSample, type Dialect } from '../audio/playSample';
/**
 * Màn Nhập vai (`/nhap-vai`) — dựng theo web `RoleplayScreen.tsx`
 * (`apps/mfe-conversation/src/roleplay/`, `packages/ui/src/cu/cu-know.css`)
 * và ảnh mẫu `_ref/05-nhap-vai.png`.
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Image,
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
  type ChatCorrection,
  type ChatEvent,
  type ChatHistoryItem,
  type NewWord,
} from '@vietlearning/contracts/api/chat';
import { session, type AuthUser } from '../auth/session';
import { handleUpdateRequiredBody } from '../update/bridge';
import { ChatIcon } from '../chat/ChatIcon';
import { chatFailure } from '../chat/chatFailure';
import { chatOwner } from '../chat/chatGateway';
import { appendRealChatTurn, listChatHistory, type HistoryThread } from '../chat/historyStore';
import { useChatVoice } from '../chat/useChatVoice';
import { findLesson } from '../lesson/contentData';
import { addCard, completeLesson, useLearningState } from '../lesson/learningStore';
import { conversationMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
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

function makeUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const digit = Math.floor(Math.random() * 16);
    return (ch === 'x' ? digit : (digit & 3) | 8).toString(16);
  });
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
  error?: string;
};

type DoneEvent = Extract<ChatEvent, { type: 'done' }>;

function streamRoleplayTurn(
  payload: {
    sessionId: string;
    scenarioId: string;
    targetDialect: 'north' | 'central' | 'south';
    userText: string;
    history: ChatHistoryItem[];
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
    const { baseUrl, appBuild, appChannel, timeoutMs } = gatewayConfig();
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
        if (xhr.status === 426) handleUpdateRequiredBody(details);
        fail(
          new GatewayRequestError(
            kindForStatus(xhr.status),
            'Gateway trả lỗi',
            xhr.status,
            typeof details?.error === 'string' ? details.error : undefined,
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
    <Text style={styles.taskMarkDone}>★</Text>
  ) : (
    <View style={styles.taskCircle} />
  );
}

function RoleplaySession({
  scenario,
  onExit,
  lessonId,
  archived,
}: {
  scenario: RoleplayScenario;
  onExit: () => void;
  lessonId?: string;
  archived?: { thread: HistoryThread; owner: RoleplayOwner };
}) {
  const t = conversationMessages.useT();
  const lang = useUiLanguage();
  const { srs } = useLearningState();
  const reduceMotion = useReduceMotion();
  const [sessionId] = useState(() => archived?.thread.id ?? makeUuid());
  const [messages, setMessages] = useState<RoleplayMessage[]>(() => archived?.thread.messages ?? []);
  const boundOwner = useRef<RoleplayOwner | undefined>(archived?.owner);
  const leaving = useRef(false);
  const exit = useRef(onExit);
  exit.current = onExit;
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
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
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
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

  const sendMessage = async () => {
    const text = draft.trim().slice(0, 500);
    if (!text || busy || abortRef.current || leaving.current) return;
    setDraft('');
    voice.clearNote();
    const userId = ++seqRef.current;
    const tutorId = ++seqRef.current;
    const history: ChatHistoryItem[] = messages
      .filter(m => !m.pending && !m.error && !m.mock && m.text)
      .slice(-10)
      .map(m => ({ role: m.role, text: m.text.slice(0, 500) }));

    setMessages(prev => [
      ...prev,
      { id: userId, role: 'user', text },
      { id: tutorId, role: 'tutor', text: '', pending: true },
    ]);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const owner = await chatOwner();
      if (leaving.current || controller.signal.aborted || session.blockedReason() ||
          boundOwner.current && !sameRoleplayOwner(boundOwner.current, owner)) return;
      boundOwner.current = owner;
      const live = () => !leaving.current && !controller.signal.aborted &&
        sameRoleplayOwner(boundOwner.current, owner) && !session.blockedReason();
      let token = await session.getUserToken(owner);
      let pendingCorrections: ChatCorrection[] = [];
      const run = (tok: string) => {
        pendingCorrections = [];
        return streamRoleplayTurn(
          {
            sessionId,
            scenarioId: scenario.id,
            targetDialect,
            userText: text,
            history,
          },
          tok,
          lang,
          event => {
            if (!live()) return;
            if (event.type === 'token') {
              setMessages(prev =>
                prev.map(m =>
                  m.id === tutorId ? { ...m, text: m.text + event.text } : m,
                ),
              );
            } else if (event.type === 'correction') {
              pendingCorrections.push(event.correction);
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
            ? { ...m, text: result.reply, pending: false, mock: false }
            : m.id === userId
              ? { ...m, correction: pendingCorrections.at(-1) }
              : m,
        ),
      );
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
        tutor: { id: tutorId, role: 'tutor', text: result.reply },
      }, live).catch(() => undefined);
    } catch (err) {
      if (leaving.current) return;
      const info = controller.signal.aborted
        ? { text: lang === 'en' ? 'Stopped.' : 'Đã dừng.' }
        : chatFailure(err);
      setMessages(prev =>
        prev
          .filter(m => m.id !== tutorId)
          .map(m => (m.id === userId ? { ...m, error: info.text } : m)),
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!leaving.current) {
        setBusy(false);
        clearTimeout(scrollTimer.current);
        scrollTimer.current = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: !reduceMotion }), 80);
      }
    }
  };

  const scenarioTitle = lang === 'en' ? scenario.titleEn || scenario.title : scenario.title;
  const scenarioLocation = lang === 'en' ? scenario.locationEn || scenario.location : scenario.location;
  const scenarioTasks = lang === 'en' && scenario.tasksEn?.length ? scenario.tasksEn : scenario.tasks;

  const lesson = lessonId ? findLesson(lessonId)?.lesson : undefined;
  const lessonTitle = (lang === 'en' ? lesson?.titleEn : lesson?.title) ?? scenarioTitle;

  if (ended) {
    const nothingToReview = corrections.length === 0 && words.length === 0;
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
          {scenarioTasks.map((task, i) => (
            <View key={task} style={styles.taskRow}>
              <TaskMark done={done.includes(i)} />
              <Text style={styles.taskText}>{task}</Text>
            </View>
          ))}
        </View>

        {nothingToReview ? (
          <Text style={styles.caption}>
            {t('nothingToReview')}
          </Text>
        ) : (
          <View style={styles.summarySections}>
            {corrections.length > 0 ? (
              <View style={styles.summaryGroup}>
                <Text style={styles.summaryHeading}>
                  {t('mistakes', { n: corrections.length })}
                </Text>
                {corrections.map((c, idx) => {
                  const key = `corr:${c.original}`;
                  const saved = Boolean(srs[key]);
                  return (
                    <View key={`${key}-${idx}`} style={styles.reviewItem}>
                      <Text style={styles.reviewWrong}>{c.original}</Text>
                      <Text style={styles.reviewRight}>→ {c.corrected}</Text>
                      <Text style={styles.caption}>{c.explanation}</Text>
                      <Pressable
                        accessibilityRole="button"
                        disabled={saved}
                        onPress={() =>
                          addCard({
                            itemRef: key,
                            front: c.original,
                            back: `${c.corrected} — ${c.explanation}`,
                            source: 'roleplay',
                          })
                        }
                        style={[styles.quietBtn, saved && styles.disabledBtn]}
                      >
                        <Text style={styles.quietText}>
                          {t(saved ? 'added' : 'addToReview')}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {words.length > 0 ? (
              <View style={styles.summaryGroup}>
                <Text style={styles.summaryHeading}>
                  {t('newWordsTitle', { n: words.length })}
                </Text>
                {words.map((w, idx) => {
                  const key = `word:${w.vi}`;
                  const saved = Boolean(srs[key]);
                  return (
                    <View key={`${key}-${idx}`} style={styles.reviewItem}>
                      <Text style={styles.reviewRight}>
                        {w.vi} — {w.en}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        disabled={saved}
                        onPress={() =>
                          addCard({
                            itemRef: key,
                            front: w.vi,
                            back: w.en,
                            source: 'roleplay',
                          })
                        }
                        style={[styles.quietBtn, saved && styles.disabledBtn]}
                      >
                        <Text style={styles.quietText}>
                          {t(saved ? 'added' : 'addToReview')}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        )}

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
              <View key={task} style={styles.taskRow}>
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
        <ScrollView
          ref={scrollRef}
          style={styles.chatMessages}
          contentContainerStyle={styles.chatMessagesContent}
          nestedScrollEnabled
        >
          {messages.length === 0 ? (
            <Text style={styles.emptyHint}>
              {t('rpEmpty', { place: scenarioLocation, task: scenarioTasks[0] })}
            </Text>
          ) : (
            messages.map(m => (
              <View
                key={m.id}
                style={[
                  styles.bubble,
                  m.role === 'user' ? styles.bubbleUser : styles.bubbleTutor,
                ]}
              >
                <Text style={styles.bubbleRole}>
                  {t(m.role === 'user' ? 'you' : 'npc')}
                  {m.mock ? t('mockLabel') : ''}
                </Text>
                <Text style={styles.bubbleText}>
                  {m.pending && !m.text ? t('state.STREAMING') : m.text}
                </Text>
                {m.role !== 'user' && !m.pending && !m.error && m.text ? (
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <Pressable accessibilityRole="button" onPress={() => void playSample(m.text, { dialect: targetDialect })}>
                      <Text style={styles.correctionTitle}>{t('listen')}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => void playSample(m.text, { dialect: targetDialect, slow: true })}>
                      <Text style={styles.correctionTitle}>{t('listenSlow')}</Text>
                    </Pressable>
                  </View>
                ) : null}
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
                  <Text style={styles.bubbleError}>{m.error}</Text>
                ) : null}
              </View>
            ))
          )}
        </ScrollView>

        {voice.note ? (
          <Text style={styles.voiceNote}>{voice.note}</Text>
        ) : null}

        <View style={styles.composerRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(voice.recording ? 'stopRec' : 'speak')}
            onPress={voice.toggle}
            style={[
              styles.micBtn,
              voice.recording && styles.micBtnRecording,
            ]}
          >
            <ChatIcon name="mic" />
          </Pressable>
          <TextInput
            testID="roleplay-input"
            accessibilityLabel={t('messageLabel')}
            value={draft}
            onChangeText={setDraft}
            placeholder={t('npcPlaceholder')}
            placeholderTextColor={theme.colors.inkMuted}
            returnKeyType="send"
            onSubmitEditing={() => void sendMessage()}
            style={styles.composerInput}
          />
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
            <ChatIcon name="send" />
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
            setXp(completeLesson(lessonId, { total: scenario.tasks.length, firstTryCorrect: done.length }).xp);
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
    <ScrollView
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
              <View style={styles.mockHero}>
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
    </ScrollView>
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
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    overflow: 'hidden',
  },
  chatMessages: {
    minHeight: 180,
    maxHeight: 340,
  },
  chatMessagesContent: {
    padding: 12,
    gap: 10,
  },
  emptyHint: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    paddingVertical: 20,
  },
  bubble: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    maxWidth: '88%',
    gap: 3,
  },
  bubbleUser: {
    alignSelf: 'flex-end',
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  bubbleTutor: {
    alignSelf: 'flex-start',
    backgroundColor: theme.colors.sunken,
  },
  bubbleRole: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  bubbleText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  correctionBox: {
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  correctionTitle: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    color: theme.colors.accentText,
  },
  correctionDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 12.5,
    color: theme.colors.inkSoft,
  },
  bubbleError: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12.5,
    color: theme.colors.dangerInk,
  },
  voiceNote: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontFamily: theme.fonts.body,
    fontSize: 12,
    color: theme.colors.inkMuted,
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    backgroundColor: theme.colors.canvas,
  },
  micBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnRecording: {
    borderColor: theme.colors.danger,
    backgroundColor: theme.colors.dangerSoft,
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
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
  quietBtn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  disabledBtn: {
    opacity: 0.5,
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
  lessonDone: { marginTop: 8, fontFamily: theme.fonts.bodyExtraBold, fontSize: 15, lineHeight: 23, color: theme.colors.ink },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  summarySections: {
    gap: 12,
  },
  summaryGroup: {
    gap: 8,
  },
  summaryHeading: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    color: theme.colors.heading,
  },
  reviewItem: {
    gap: 4,
    padding: 10,
    borderRadius: 12,
    backgroundColor: theme.colors.sunken,
  },
  reviewWrong: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.dangerInk,
    textDecorationLine: 'line-through',
  },
  reviewRight: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.accentText,
  },
});
