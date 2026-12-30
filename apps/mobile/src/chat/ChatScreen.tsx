import { useDeviceSettings, useReduceMotion } from '../more/deviceSettings';
import { playSfx } from '../audio/appAudio';
import { playSample } from '../audio/playSample';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import type {
  AgentUIBlock,
  UiAction,
} from '@vietlearning/contracts/api/chat';
import { sanitizeAgentBlocks } from '../../../../packages/ui/src/agent-blocks/sanitize';
import { EventBus } from '@vietlearning/shared';
import { CuIcon } from '../ui/CuIcon';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { conversationMessages } from '../i18n/tools';
import { AgentBlockView } from './AgentBlockView';
import { ChatAside } from './ChatAside';
import { ChatIcon, type ChatIconName } from './ChatIcon';

export { AgentBlockView };
import { ListenControls } from './ListenControls';
import { styles } from './styles';
import {
  useConversation,
  type ChatImage,
  type Message,
} from './useConversation';
import { useAiConsent } from './AiConsentDialog';
import { useChatVoice } from './useChatVoice';
import { ChatHistoryScreen } from './ChatHistoryScreen';

const wave = require('../assets/cutit/cutit-chao.webp');

export type ChatScreenProps = {
  scenarioId?: string;
  initialConversationId?: string;
  onRoleplay?: () => void;
  onOpenRoute?: (route: string) => void;
  onCall?: (video: boolean) => void;
  /** Host xin quyền, hiển thị đồng ý AI và trả ảnh đã nén theo contract Gateway. */
  capturePhoto?: (signal: AbortSignal) => Promise<ChatImage | null>;
  onPhotoStudy?: () => void;
  onListen?: (text: string, slow: boolean) => Promise<boolean | void> | boolean | void;
};

function IconButton({
  icon,
  label,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  selected,
  expanded,
}: {
  icon: ChatIconName;
  label: string;
  onPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  disabled?: boolean;
  selected?: boolean;
  expanded?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || (!onPress && !onPressIn), selected, expanded }}
      disabled={disabled || (!onPress && !onPressIn)}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={({ pressed }) => [
        styles.button,
        icon === 'send' && (disabled ? styles.goDisabled : styles.go),
        icon === 'plus' && expanded && styles.plusOpen,
        icon !== 'send' && disabled && styles.iconDisabled,
        selected && styles.recording,
        pressed && !disabled && (icon === 'send' ? styles.pressedGo : styles.pressed),
      ]}
    >
      <ChatIcon
        name={icon}
        rotated={icon === 'plus' && expanded}
        color={icon === 'send' && disabled ? '#54645B' : undefined}
      />
    </Pressable>
  );
}

function Chip({
  children,
  onPress,
  disabled,
  shortcut,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  shortcut?: boolean;
  style?: typeof styles.shortcut;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || !onPress}
      accessibilityState={{ disabled: disabled || !onPress }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        shortcut && styles.shortcut,
        style,
        pressed && styles.pressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

export function ActionCard({
  block: raw,
  answered,
  latest,
  disabled,
  send,
}: {
  block: AgentUIBlock;
  answered?: UiAction;
  latest: boolean;
  disabled: boolean;
  send: (text: string, uiAction: UiAction) => void;
}) {
  const t = conversationMessages.useT();
  const [block] = sanitizeAgentBlocks([raw]);
  if (
    !block ||
    (block.type !== 'quick_replies' && block.type !== 'quiz_choice')
  )
    return null;
  const locked = disabled || !latest;

  if (block.type === 'quick_replies') {
    if (!latest || answered) return null;
    return (
      <View accessibilityLabel={t('quick')} style={styles.quickGroup}>
        <View style={styles.quickLabelRow}>
          <ChatIcon name="send" size={14} color="#245E49" />
          <Text style={styles.cardLabel}>{t('pick')}</Text>
        </View>
        {block.payload.replies.map(reply => (
          <Pressable
            key={reply}
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            onPress={() => {
              const uiAction: UiAction = {
                blockId: block.id,
                blockType: 'quick_replies',
                action: 'answer',
              };
              EventBus.getInstance().emit('agent.ui.action', {
                blockId: uiAction.blockId,
                action: uiAction.action,
                payload: uiAction,
              });
              send(reply, uiAction);
            }}
            style={({ pressed }) => [
              styles.replyChip,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.replyChipText}>{reply}</Text>
          </Pressable>
        ))}
      </View>
    );
  }

  const { prompt, options, answerIndex, reason } = block.payload;
  const chosen =
    answered?.blockType === 'quiz_choice' ? answered.chosenIndex : undefined;
  const done = chosen !== undefined;
  const shortGrid = options.every(o => o.length <= 7);

  return (
    <View
      accessibilityLabel={block.title}
      style={[styles.tutorBubble, styles.quizCard]}
    >
      <Text style={styles.cardLabel}>{block.title}</Text>
      <Text accessibilityRole="header" style={styles.quizPrompt}>
        {prompt}
      </Text>
      <View
        style={[styles.quizOptions, shortGrid && styles.quizOptionsGrid]}
      >
        {options.map((text, i) => {
          const state = !done
            ? undefined
            : i === answerIndex
              ? 'right'
              : i === chosen
                ? 'wrong'
                : undefined;
          const isRight = state === 'right';
          const isWrong = state === 'wrong';
          return (
            <Pressable
              key={text}
              accessibilityRole="button"
              accessibilityLabel={
                state
                  ? `${text}, ${t(isRight ? 'correct' : 'yours')}`
                  : text
              }
              accessibilityState={{ disabled: done || locked }}
              disabled={done || locked}
              onPress={() => {
                const uiAction: UiAction = {
                  blockId: block.id,
                  blockType: 'quiz_choice',
                  action: 'answer',
                  prompt,
                  options,
                  answerIndex,
                  chosenIndex: i,
                };
                EventBus.getInstance().emit('agent.ui.action', {
                  blockId: uiAction.blockId,
                  action: uiAction.action,
                  payload: uiAction,
                });
                send(text, uiAction);
              }}
              style={({ pressed }) => [
                styles.quizOption,
                shortGrid && styles.quizOptionGridItem,
                isRight && styles.quizOptionRight,
                isWrong && styles.quizOptionWrong,
                (done || locked) && styles.quizOptionFlat,
                pressed && styles.pressed,
              ]}
            >
              {state ? (
                <View
                  style={[
                    styles.quizMark,
                    isRight ? styles.quizMarkRight : styles.quizMarkWrong,
                  ]}
                >
                  <Text
                    style={[
                      styles.quizMarkText,
                      isRight
                        ? styles.quizOptionTextRight
                        : styles.quizOptionTextWrong,
                    ]}
                  >
                    {isRight ? '✓' : '✗'}
                  </Text>
                </View>
              ) : null}
              <Text
                style={[
                  styles.quizOptionText,
                  isRight && styles.quizOptionTextRight,
                  isWrong && styles.quizOptionTextWrong,
                ]}
              >
                {text}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {done ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.quizFeedback,
            chosen === answerIndex
              ? styles.quizFeedbackRight
              : styles.quizFeedbackWrong,
          ]}
        >
          <Text
            style={[
              styles.quizFeedbackTitle,
              chosen === answerIndex
                ? styles.quizOptionTextRight
                : styles.quizOptionTextWrong,
            ]}
          >
            {chosen === answerIndex
              ? t('right')
              : `${t('wrong')} ${t('cardRetry')}`}
          </Text>
          <Text style={styles.quizFeedbackReason}>{reason}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Bubble({
  message,
  tutorName,
  showAvatar,
  busy,
  noTurns,
  latest,
  replies,
  resend,
  send,
  onListen,
  onOpenRoute,
}: {
  message: Message;
  tutorName: string;
  showAvatar: boolean;
  busy: boolean;
  noTurns: boolean;
  latest: boolean;
  replies: Map<string, UiAction>;
  resend: () => void;
  send: (text: string, uiAction: UiAction) => void;
  onListen?: ChatScreenProps['onListen'];
  onOpenRoute?: ChatScreenProps['onOpenRoute'];
}) {
  const t = conversationMessages.useT();
  if (message.role === 'user') {
    return (
      <View style={styles.user}>
        {message.image && (
          <Image
            accessibilityLabel={t('imageSent')}
            source={{ uri: message.image.uri }}
            style={styles.image}
            resizeMode="cover"
          />
        )}
        <View style={styles.userBubble}>
          <Text style={[styles.copy, styles.bubbleText]}>{message.text}</Text>
        </View>
        {message.failure && (
          <View style={styles.failure}>
            <Text accessibilityLiveRegion="polite" style={styles.failureText}>
              <Text style={styles.bold}>{t('notSent')}</Text>
              {message.failure.text ? ` · ${message.failure.text}` : ''}
            </Text>
            {message.failure.retry && (
              <Chip shortcut disabled={busy} onPress={resend}>
                <Text style={styles.shortcutText}>{t('resend')}</Text>
              </Chip>
            )}
          </View>
        )}
        {message.correction && (
          <View style={styles.tutorBubble}>
            <Text style={styles.copy}>
              {t('shouldWrite')}{' '}
              <Text style={styles.bold}>{message.correction.corrected}</Text>
            </Text>
            <Text style={styles.note}>{message.correction.explanation}</Text>
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={styles.tutor}>
      {showAvatar ? (
        <Image
          source={wave}
          style={styles.tutorAvatar}
          resizeMode="contain"
        />
      ) : null}
      <View style={styles.tutorBody}>
        <View style={styles.tutorBubble}>
          <Text style={styles.overline}>
            {tutorName.toUpperCase()}{message.mock ? t('mockLabel').toUpperCase() : ''}
          </Text>
          <Text
            accessibilityLiveRegion={message.pending ? 'none' : 'polite'}
            style={[styles.copy, styles.bubbleText]}
          >
            {message.text || (message.pending ? '…' : '')}
          </Text>
        </View>
        {!message.pending && !!message.text && onListen && (
          <ListenControls label={t('listen')} slowLabel={t('listenSlow')} onListen={slow => onListen(message.text, slow)} />
        )}
        {message.blocks?.map(block =>
          block.type !== 'quick_replies' && block.type !== 'quiz_choice' ? (
            <AgentBlockView
              key={block.id}
              block={block}
              onOpenRoute={onOpenRoute}
            />
          ) : (
            <ActionCard
              key={block.id}
              block={block}
              answered={replies.get(block.id)}
              latest={latest}
              disabled={busy || noTurns}
              send={send}
            />
          ),
        )}
      </View>
    </View>
  );
}

export function ChatScreen(props: ChatScreenProps = {}) {
  const chat = useConversation({
    scenarioId: props.scenarioId,
    initialConversationId: props.initialConversationId,
  });
  return <ChatSessionScreen key={`${chat.scopeVersion}:${props.scenarioId ?? ''}:${props.initialConversationId ?? ''}:${chat.conversation.id}`} {...props} chat={chat} />;
}

function ChatSessionScreen({
  chat,
  onRoleplay,
  onOpenRoute,
  onCall,
  capturePhoto,
  onPhotoStudy,
  onListen = async (text, slow) => {
    playSfx('cutit_noi');
    let ok = true;
    await playSample(text, { slow, baseRate: 1, onUnavailable: () => { ok = false; } });
    return ok;
  },
}: ChatScreenProps & { chat: ReturnType<typeof useConversation> }) {
  const t = conversationMessages.useT();
  const deviceSettings = useDeviceSettings();
  const persona = deviceSettings?.persona;
  const tutorName = persona === 'co_giao' ? t('teacherName') : 'Bé Cu Tít';
  const showAvatar = persona !== 'co_giao';
  const reduceMotion = useReduceMotion();
  const { width, height } = useWindowDimensions();
  const wide = width >= 1180;
  const compact = height <= 560;
  const narrow = width <= 380;
  // Khớp CSS web: .cu .workspace #view-title (clamp(23px, 6.5cqw, 31px) khi <= 600px) thắng .chat-strip .name
  const titleFontSize = width <= 600 ? Math.min(31, Math.max(23, width * 0.065)) : 18;
  const titleStyle = {
    fontSize: titleFontSize,
    lineHeight: titleFontSize * 1.15,
    letterSpacing: titleFontSize * -0.012,
  };
  const questions = [t('sampleQ1'), t('sampleQ2')];
  const noPhotoText = t('noPhotoLeft');
  const noSpeechText = t('noSpeechLeft');
  const [draft, setDraft] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dockHeight, setDockHeight] = useState(63);
  const [history, setHistory] = useState(false);
  const [photoError, setPhotoError] = useState<'permission-denied' | 'no-camera' | 'unsupported' | 'failed' | ''>('');
  const photoPending = useRef<AbortController | null>(null);
  const holdingMic = useRef(false);
  useEffect(() => () => photoPending.current?.abort(), []);
  // Khung tin nhắn đăng ký với hướng dẫn để tự cuộn tới câu gợi ý khi bị khuất.
  const { scrollRef: log, onScroll: onTourScroll } = useTourScroll(['chat-suggestions']);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const follow = useRef(true);
  const dragging = useRef(false);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const sub = Keyboard.addListener(showEvent, () => {
      if (follow.current) log.current?.scrollToEnd({ animated: false });
    });
    return () => sub.remove();
  }, []);
  const voice = useChatVoice(text => {
    setDraft(value =>
      [value.trim(), text.trim()].filter(Boolean).join(' ').slice(0, 500),
    );
    input.current?.focus();
  });
  const consent = useAiConsent(onOpenRoute);
  const startCall = onCall && ((video: boolean) => {
    setMenuOpen(false);
    void consent.ensure(video ? 'camera' : 'voice').then(ok => { if (ok) onCall(video); });
  });
  const startVoiceHold = () => {
    if (busy || noSpeech || voice.uploading || voice.recording) return;
    holdingMic.current = true;
    setMenuOpen(false);
    void consent.ensure('voice').then(ok => {
      if (ok && holdingMic.current) voice.start();
    });
  };
  const stopVoiceHold = () => {
    holdingMic.current = false;
    if (voice.recording) voice.stop();
  };
  const toggleVoice = () => {
    setMenuOpen(false);
    if (voice.recording) return voice.toggle();
    void consent.ensure('voice').then(ok => { if (ok) voice.toggle(); });
  };
  const { messages } = chat.conversation;
  const busy = !!chat.phase;
  const noPhoto = chat.remaining?.visionImages === 0;
  const noSpeech = chat.remaining?.sttSeconds === 0;
  const noTurns = chat.remaining?.turns === 0;
  const replies = new Map<string, UiAction>();
  let latestTutorId: number | undefined;
  for (const message of messages) {
    if (message.role === 'tutor') latestTutorId = message.id;
    if (message.uiAction && !message.failure)
      replies.set(message.uiAction.blockId, message.uiAction);
  }

  function followSend(text: string, options?: Parameters<typeof chat.send>[1]) {
    if (!chat.send(text, options)) return false;
    follow.current = true;
    log.current?.scrollToEnd({ animated: false });
    return true;
  }

  function submit() {
    setMenuOpen(false);
    if (!followSend(draft)) return;
    setDraft('');
    voice.clearNote();
    Keyboard.dismiss();
  }

  async function takePhoto() {
    setMenuOpen(false);
    if (busy || noPhoto || photoPending.current) return;
    if (!capturePhoto) {
      setPhotoError('unsupported');
      return;
    }
    const task = new AbortController();
    photoPending.current = task;
    setPhotoError('');
    try {
      if (!(await consent.ensure('camera')) || task.signal.aborted) return;
      const image = await capturePhoto(task.signal);
      if (
        !task.signal.aborted && image &&
        followSend(draft.trim() || t('imageDefault'), { image })
      ) {
        setDraft('');
        voice.clearNote();
      }
    } catch (err) {
      if (!task.signal.aborted) {
        const msg = err instanceof Error ? err.message : '';
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (msg === 'camera-permission' || code === 'permission-denied') setPhotoError('permission-denied');
        else if (msg === 'no-camera' || code === 'no-camera') setPhotoError('no-camera');
        else if (msg === 'unsupported' || code === 'unsupported') setPhotoError('unsupported');
        else setPhotoError('failed');
      }
    } finally {
      photoPending.current = null;
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="tutor-chat-avoiding"
    >
      <View style={wide ? styles.wideBody : styles.screen}>
      <View style={styles.card}>
        <View style={[styles.strip, narrow && styles.stripNarrow, compact && styles.compactStrip]}>
          {showAvatar ? (
            <Image
              source={wave}
              style={[styles.stripAvatar, narrow && styles.stripAvatarNarrow, compact && styles.compactAvatar]}
              resizeMode="contain"
              accessible={false}
            />
          ) : null}
          <View style={styles.stripName}>
            <Text accessibilityRole="header" numberOfLines={1} style={[styles.name, titleStyle]}>
              {tutorName}
            </Text>
            {chat.remaining !== undefined && (
              <Text
                testID="remaining"
                numberOfLines={1}
                style={[
                  styles.stripMeta,
                  chat.remaining.turns <= 5 && styles.warning,
                ]}
              >
                {t('remainingShort', { n: chat.remaining.turns })}
              </Text>
            )}
            {noPhoto && <Text numberOfLines={1} style={[styles.stripMeta, styles.warning]}>{noPhotoText}</Text>}
          </View>
          <View ref={tourTarget('chat-tools')} collapsable={false} style={[styles.tools, narrow && styles.toolsNarrow]}>
            <IconButton
              icon="phone"
              label={t('voiceCall')}
              onPress={startCall && (() => startCall(false))}
            />
            <IconButton
              icon="video"
              label={t('videoCall')}
              disabled={noPhoto}
              onPress={startCall && (() => startCall(true))}
            />
            <IconButton
              icon="history"
              label={t('openHistory')}
              onPress={() => { setMenuOpen(false); setHistory(true); void chat.refreshHistory(); }}
            />
          </View>
        </View>

        {messages.some(message => message.mock) && (
          <Text style={[styles.note, styles.mock]}>
            {t('mockBanner')}
          </Text>
        )}

        <ScrollView
          ref={log}
          testID="chat-log"
          accessibilityLabel={t('log')}
          style={styles.log}
          contentContainerStyle={[styles.logItems, compact && styles.compactLogItems]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={32}
          // Chỉ người dùng kéo mới đổi việc bám cuối: sự kiện cuộn do bố cục đổi
          // (thẻ mới, bàn phím ẩn) đến trễ sẽ tắt nhầm và câu trả lời nằm ngoài màn.
          onScrollBeginDrag={() => {
            dragging.current = true;
          }}
          onScrollEndDrag={() => {
            dragging.current = false;
          }}
          onMomentumScrollBegin={() => {
            dragging.current = true;
          }}
          onMomentumScrollEnd={() => {
            dragging.current = false;
          }}
          onScroll={event => {
            onTourScroll(event);
            const { nativeEvent } = event;
            if (!dragging.current) return;
            follow.current =
              nativeEvent.contentSize.height -
                nativeEvent.contentOffset.y -
                nativeEvent.layoutMeasurement.height <
              64;
          }}
          onContentSizeChange={() => {
            if (follow.current && messages.length)
              log.current?.scrollToEnd({ animated: false });
          }}
        >
          {messages.length === 0 && (
            <>
              <View style={styles.greeting}>
                {showAvatar ? (
                  <Image
                    source={wave}
                    style={styles.greetingAvatar}
                    resizeMode="contain"
                    accessible={false}
                  />
                ) : null}
                <View style={styles.greetingWords}>
                  <Text style={styles.overline}>{tutorName.toUpperCase()}</Text>
                  <Text style={styles.copy}>
                    {t('sampleHello')}
                  </Text>
                </View>
              </View>
              <Text style={[styles.overline, styles.pick]}>
                {t('samplePick')}
              </Text>
              <View ref={tourTarget('chat-suggestions')} collapsable={false} style={styles.suggestions}>
                {questions.map(question => (
                  <Chip key={question} onPress={() => followSend(question)}>
                    <CuIcon id="chat" size={18} />
                    <Text style={styles.question}>{question}</Text>
                  </Chip>
                ))}
              </View>
            </>
          )}
          {messages.map(message => (
            <Bubble
              key={message.id}
              message={message}
              tutorName={tutorName}
              showAvatar={showAvatar}
              replies={replies}
              busy={busy}
              noTurns={noTurns}
              latest={message.id === latestTutorId}
              onListen={onListen}
              onOpenRoute={onOpenRoute}
              resend={() => followSend(message.text, { existing: message })}
              send={(text, uiAction) => followSend(text, { uiAction })}
            />
          ))}
        </ScrollView>

        {menuOpen && (
          <Pressable
            accessibilityLabel={t('historyClose')}
            style={[styles.menuBackdrop, { bottom: dockHeight }]}
            onPress={() => setMenuOpen(false)}
          />
        )}

        {menuOpen && (
          <View
            testID="chat-more-menu"
            accessibilityLabel={t('chatShortcutsLabel')}
            style={[styles.menu, { bottom: dockHeight + 6 }]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('takePhoto')}
              accessibilityState={{ disabled: busy || noPhoto }}
              disabled={busy || noPhoto}
              onPress={() => void takePhoto()}
              style={({ pressed }) => [
                styles.menuItem,
                (busy || noPhoto) && styles.menuItemDisabled,
                pressed && !(busy || noPhoto) && styles.menuItemPressed,
              ]}
            >
              <ChatIcon name="camera" size={20} />
              <Text style={styles.menuItemText}>{t('takePhoto')}</Text>
            </Pressable>
            {onPhotoStudy && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('photoStudyLabel')}
                onPress={() => {
                  setMenuOpen(false);
                  onPhotoStudy();
                }}
                style={({ pressed }) => [
                  styles.menuItem,
                  pressed && styles.menuItemPressed,
                ]}
              >
                <ChatIcon name="hoc" size={20} />
                <Text style={styles.menuItemText}>{t('photoStudyLabel')}</Text>
              </Pressable>
            )}
            {onRoleplay && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('roleplayLink')}
                onPress={() => {
                  setMenuOpen(false);
                  onRoleplay();
                }}
                style={({ pressed }) => [
                  styles.menuItem,
                  pressed && styles.menuItemPressed,
                ]}
              >
                <ChatIcon name="nhap-vai" size={20} />
                <Text style={[styles.menuItemText, styles.menuLinkText]}>{t('roleplayLink')}</Text>
              </Pressable>
            )}
          </View>
        )}

        <View style={styles.dock} onLayout={({ nativeEvent }) => setDockHeight(nativeEvent.layout.height)}>
          {busy && (
            <Text accessibilityLiveRegion="polite" style={styles.note}>
              {t(chat.phase === 'sending' ? 'state.UPLOADING' : 'state.STREAMING')}
            </Text>
          )}
          {voice.recording && (
            <Text style={[styles.note, styles.warning]}>
              {typeof voice.secondsLeft === 'number'
                ? t('recordingCountdown', { n: voice.secondsLeft })
                : t('listening')}
            </Text>
          )}
          {voice.uploading && (
            <Text style={styles.note}>{t('transcribing')}</Text>
          )}
          {voice.hitLimit && !voice.recording && (
            <Text style={styles.note}>{t('voiceLimitReached')}</Text>
          )}
          {!!voice.note && (
            <View>
              <Text style={styles.note}>{voice.note}</Text>
              {voice.errorCode === 'permission-denied' && (
                <Chip shortcut onPress={() => void Linking.openSettings().catch(() => undefined)}>
                  <Text style={styles.shortcutText}>{t('openSettings')}</Text>
                </Chip>
              )}
            </View>
          )}
          {noSpeech && <Text style={styles.note}>{noSpeechText}</Text>}
          {noPhoto && <Text style={styles.note}>{noPhotoText}</Text>}
          {!!photoError && (
            <View>
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.note, styles.mock]}
              >
                {t(`camera.${photoError}` as 'camera.failed')}
              </Text>
              {photoError === 'permission-denied' && (
                <Chip shortcut onPress={() => void Linking.openSettings().catch(() => undefined)}>
                  <Text style={styles.shortcutText}>{t('openSettings')}</Text>
                </Chip>
              )}
            </View>
          )}
          <View ref={tourTarget('chat-write')} collapsable={false} style={[styles.form, narrow && styles.formNarrow]}>
            <IconButton
              icon="plus"
              label={t('moreActions')}
              expanded={menuOpen}
              onPress={() => setMenuOpen(open => !open)}
            />
            <TextInput
              ref={input}
              accessibilityLabel={t('messageLabel')}
              autoComplete="off"
              maxLength={500}
              onChangeText={setDraft}
              onSubmitEditing={submit}
              placeholder={voice.recording ? t('listening') : t('composerPlaceholder')}
              placeholderTextColor="#979F99"
              returnKeyType="send"
              style={[styles.input, inputFocused && styles.inputFocused]}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              value={draft}
            />
            <IconButton
              icon="mic"
              label={t(voice.recording ? 'stopRec' : 'holdToTalk')}
              disabled={busy || noSpeech || voice.uploading}
              selected={voice.recording}
              onPressIn={startVoiceHold}
              onPressOut={stopVoiceHold}
              onPress={voice.recording ? toggleVoice : undefined}
            />
            {busy ? (
              <Chip shortcut onPress={chat.cancel}>
                <Text style={styles.shortcutText}>{t('stop')}</Text>
              </Chip>
            ) : (
              <IconButton
                icon="send"
                label={t('send')}
                disabled={!draft.trim()}
                onPress={submit}
              />
            )}
          </View>
        </View>
      </View>
      {wide && <ChatAside onOpenRoute={onOpenRoute} />}
      </View>

      {consent.dialog}
      {history && <ChatHistoryScreen
        rows={chat.rows}
        status={chat.historyStatus}
        disabled={busy}
        reduceMotion={reduceMotion}
        onClose={() => setHistory(false)}
        onNew={() => {
          chat.newChat();
          setDraft('');
          setHistory(false);
        }}
        onOpen={thread => {
          if (thread.scenarioId) {
            if (!onOpenRoute) return;
            onOpenRoute('/nhap-vai?cuoc=' + encodeURIComponent(thread.id));
          } else {
            chat.open(thread);
            setDraft('');
            follow.current = true;
          }
          setHistory(false);
        }}
        onDelete={chat.removeHistory}
        onRetry={() => void chat.refreshHistory()}
      />}
    </KeyboardAvoidingView>
  );
}
