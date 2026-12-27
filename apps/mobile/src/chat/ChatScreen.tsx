import { useReduceMotion } from '../more/deviceSettings';
import { playSample } from '../audio/playSample';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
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
  LegacyAgentUIBlockType,
  UiAction,
} from '@vietlearning/contracts/api/chat';
import { sanitizeAgentBlocks } from '../../../../packages/ui/src/agent-blocks/sanitize';
import { CuIcon } from '../ui/CuIcon';
import { conversationMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { ChatIcon, type ChatIconName } from './ChatIcon';
import { styles } from './styles';
import {
  useConversation,
  type ChatImage,
  type Message,
} from './useConversation';
import { useChatVoice } from './useChatVoice';

const wave = require('../assets/cutit/cutit-chao.webp');

export type ChatScreenProps = {
  onRoleplay?: () => void;
  onOpenRoute?: (route: string) => void;
  onCall?: (video: boolean) => void;
  /** Host xin quyền, hiển thị đồng ý AI và trả ảnh đã nén theo contract Gateway. */
  capturePhoto?: (signal: AbortSignal) => Promise<ChatImage | null>;
  onPhotoStudy?: () => void;
  onListen?: (text: string, slow: boolean) => void;
};

function IconButton({
  icon,
  label,
  onPress,
  narrow,
  disabled,
  selected,
}: {
  icon: ChatIconName;
  label: string;
  onPress?: () => void;
  narrow: boolean;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || !onPress, selected }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        narrow && { width: 40 },
        icon === 'send' && (disabled ? styles.goDisabled : styles.go),
        icon !== 'send' && disabled && styles.iconDisabled,
        selected && styles.recording,
        pressed && styles.pressed,
      ]}
    >
      <ChatIcon name={icon} />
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
  style?: typeof styles.sheetRow;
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

/**
 * Dựng Agent UI Block thành thẻ CHỈ CÓ CHỮ (không bao giờ render HTML từ LLM — Nguyên tắc 6).
 * Đường dẫn cố định theo loại block, KHÔNG lấy URL từ payload (khớp `AgentBlockView.tsx` trên web).
 */
const AGENT_META: Record<
  LegacyAgentUIBlockType,
  { icon: ChatIconName; to: string; field: string }
> = {
  culture_pill: { icon: 'hoc', to: '/van-hoa', field: 'tip' },
  honorific_card: { icon: 'ban-be', to: '/xung-ho', field: 'note' },
  pitch_visualizer: { icon: 'loa', to: '/phat-am', field: 'note' },
  adaptive_drill: { icon: 'luyen-tap', to: '/luyen-tap', field: 'note' },
  dialect_switch: { icon: 'ngon-ngu', to: '/phuong-ngu', field: 'note' },
};

export function AgentBlockView({
  block,
  onOpenRoute,
}: {
  block: AgentUIBlock;
  onOpenRoute?: (route: string) => void;
}) {
  const t = conversationMessages.useT();
  if (block.type === 'quick_replies' || block.type === 'quiz_choice')
    return null;
  const meta = AGENT_META[block.type];
  const raw = block.payload[meta.field];
  const text = typeof raw === 'string' ? raw : null;
  return (
    <View accessibilityLabel={block.title} style={styles.agentCard}>
      <View style={styles.agentTitleRow}>
        <ChatIcon name={meta.icon} size={20} color="#29372F" />
        <Text style={styles.agentTitle}>{block.title}</Text>
      </View>
      {text ? <Text style={styles.agentText}>{text}</Text> : null}
      <Pressable
        accessibilityRole="link"
        accessibilityState={{ disabled: !onOpenRoute }}
        disabled={!onOpenRoute}
        onPress={onOpenRoute ? () => onOpenRoute(meta.to) : undefined}
        style={({ pressed }) => [styles.agentCta, pressed && styles.pressed]}
      >
        <Text style={styles.agentCtaText}>{t(`cta.${block.type}`)}</Text>
        <ChatIcon name="mui-ten-phai" size={16} color="#29372F" />
      </Pressable>
    </View>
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
            onPress={() =>
              send(reply, {
                blockId: block.id,
                blockType: 'quick_replies',
                action: 'answer',
              })
            }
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
              onPress={() =>
                send(text, {
                  blockId: block.id,
                  blockType: 'quiz_choice',
                  action: 'answer',
                  prompt,
                  options,
                  answerIndex,
                  chosenIndex: i,
                })
              }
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
      <Image
        source={wave}
        style={{ width: 40, height: 44, marginTop: 2 }}
        resizeMode="contain"
      />
      <View style={styles.tutorBody}>
        <View style={styles.tutorBubble}>
          <Text style={styles.overline}>
            BÉ CU TÍT{message.mock ? t('mockLabel').toUpperCase() : ''}
          </Text>
          <Text
            accessibilityLiveRegion={message.pending ? 'none' : 'polite'}
            style={[styles.copy, styles.bubbleText]}
          >
            {message.text || (message.pending ? '…' : '')}
          </Text>
        </View>
        {!message.pending && !!message.text && onListen && (
          <View style={styles.listen}>
            <Chip shortcut onPress={() => onListen(message.text, false)}>
              <Text style={styles.shortcutText}>{t('listen')}</Text>
            </Chip>
            <Chip shortcut onPress={() => onListen(message.text, true)}>
              <Text style={styles.shortcutText}>{t('listenSlow')}</Text>
            </Chip>
          </View>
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

export function ChatScreen({
  onRoleplay,
  onOpenRoute,
  onCall,
  capturePhoto,
  onPhotoStudy,
  onListen = (text, slow) => void playSample(text, { slow, baseRate: 1 }),
}: ChatScreenProps = {}) {
  const t = conversationMessages.useT();
  const lang = useUiLanguage();
  const reduceMotion = useReduceMotion();
  const { width } = useWindowDimensions();
  const narrow = width <= 380;
  const questions = [t('sampleQ1'), t('sampleQ2')];
  const noPhotoText = t('noPhotoLeft');
  const noSpeechText = t('noSpeechLeft');
  const [draft, setDraft] = useState('');
  const [samples, setSamples] = useState(true);
  const [history, setHistory] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const photoPending = useRef<AbortController | null>(null);
  useEffect(() => () => photoPending.current?.abort(), []);
  const log = useRef<ComponentRef<typeof ScrollView>>(null);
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
  const chat = useConversation();
  const voice = useChatVoice(text => {
    setDraft(value =>
      [value.trim(), text.trim()].filter(Boolean).join(' ').slice(0, 500),
    );
    input.current?.focus();
  });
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
    if (!followSend(draft)) return;
    setDraft('');
    voice.clearNote();
    Keyboard.dismiss();
  }

  async function takePhoto() {
    if (!capturePhoto || busy || noPhoto || photoPending.current) return;
    const task = new AbortController();
    photoPending.current = task;
    setPhotoError('');
    try {
      const image = await capturePhoto(task.signal);
      if (
        !task.signal.aborted && image &&
        followSend(draft.trim() || t('imageDefault'), { image })
      ) {
        setDraft('');
        voice.clearNote();
      }
    } catch {
      if (!task.signal.aborted) setPhotoError(t('camera.failed'));
    } finally {
      photoPending.current = null;
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior="padding"
      testID="tutor-chat-avoiding"
    >
      <View style={styles.heroEdge}>
        <View style={styles.hero}>
          <View style={styles.eyebrow}>
            <View style={styles.dot} />
            <Text style={styles.eyebrowText}>{t('chatEyebrow')}</Text>
          </View>
          <Text
            accessibilityRole="header"
            style={[
              styles.title,
              {
                fontSize: Math.max(23, Math.min(width * 0.065, 31)),
                lineHeight: Math.max(24, Math.min(width * 0.0676, 32.24)),
                letterSpacing: -0.56,
              },
            ]}
          >
            {t('chatHero', { name: 'Bé Cu Tít' })}
          </Text>
        </View>
      </View>
      <View style={styles.card}>
        {messages.some(message => message.mock) && (
          <Text style={[styles.note, styles.mock]}>
            {t('mockBanner')}
          </Text>
        )}
        <View style={styles.strip}>
          {!narrow && (
            <Image
              source={wave}
              style={{ width: 44, height: 44 }}
              resizeMode="contain"
            />
          )}
          <View style={styles.stripName}>
            <Text numberOfLines={1} style={styles.name}>
              Bé Cu Tít
            </Text>
            {chat.remaining !== undefined && (
              <Text
                style={[
                  styles.note,
                  chat.remaining.turns <= 5 && styles.warning,
                ]}
              >
                {t('remainingToday', { n: chat.remaining.turns })}
              </Text>
            )}
            {noPhoto && <Text style={styles.note}>{noPhotoText}</Text>}
          </View>
          <View style={[styles.tools, narrow && { gap: 4 }]}>
            <IconButton
              icon="history"
              label={t('openHistory')}
              narrow={narrow}
              onPress={() => setHistory(true)}
            />
            <IconButton
              icon="phone"
              label={t('voiceCall')}
              narrow={narrow}
              onPress={onCall && (() => onCall(false))}
            />
            <IconButton
              icon="video"
              label={t('videoCall')}
              narrow={narrow}
              disabled={noPhoto}
              onPress={onCall && (() => onCall(true))}
            />
          </View>
        </View>

        <ScrollView
          ref={log}
          style={styles.log}
          contentContainerStyle={styles.logItems}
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
          onScroll={({ nativeEvent }) => {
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
          <View style={styles.shortcuts}>
            <Chip shortcut onPress={onRoleplay}>
              <Text style={styles.shortcutText}>{t('roleplayLink')}</Text>
            </Chip>
            <Chip shortcut onPress={onCall && (() => onCall(false))}>
              <Text style={styles.shortcutText}>{lang === 'en' ? 'Voice call' : 'Gọi thoại'}</Text>
            </Chip>
            <Chip
              shortcut
              disabled={busy || noPhoto}
              onPress={capturePhoto && takePhoto}
            >
              <Text style={styles.shortcutText}>{lang === 'en' ? 'Send photo' : 'Gửi ảnh'}</Text>
            </Chip>
          </View>

          {messages.length === 0 && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: samples }}
                onPress={() => setSamples(value => !value)}
                style={({ pressed }) => [
                  styles.sample,
                  pressed && styles.pressed,
                ]}
              >
                <CuIcon id="chat" size={29} />
                <View style={styles.sampleLabel}>
                  <Text style={styles.overline}>{t('sampleEyebrow')}</Text>
                  <Text style={styles.sampleTitle}>{t('sampleTitle')}</Text>
                </View>
                <ChatIcon name="chevron" expanded={samples} />
              </Pressable>
              {samples ? (
                <>
                  <View style={styles.greeting}>
                    <Image
                      source={wave}
                      style={styles.greetingAvatar}
                      resizeMode="contain"
                    />
                    <View style={styles.greetingWords}>
                      <Text style={styles.overline}>CU TÍT</Text>
                      <Text style={styles.copy}>
                        {t('sampleHello')}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.overline, styles.pick]}>
                    {t('samplePick').toUpperCase()}
                  </Text>
                  <View style={styles.suggestions}>
                    {questions.map(question => (
                      <Chip key={question} onPress={() => followSend(question)}>
                        <CuIcon id="chat" size={17} />
                        <Text style={styles.question}>{question}</Text>
                      </Chip>
                    ))}
                  </View>
                </>
              ) : (
                <View style={styles.tutor}>
                  <Image
                    source={wave}
                    resizeMode="contain"
                    style={{ width: 40, height: 44 }}
                  />
                  <View
                    style={[
                      styles.tutorBody,
                      styles.tutorBubble,
                      styles.emptyBubble,
                    ]}
                  >
                    <Text style={styles.copy}>
                      {t('chatEmpty', { name: 'Bé Cu Tít' })}
                    </Text>
                  </View>
                </View>
              )}
            </>
          )}
          {messages.map(message => (
            <Bubble
              key={message.id}
              message={message}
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

        <View style={styles.composer}>
          <View style={styles.form}>
            <IconButton
              icon="camera"
              label={t('takePhoto')}
              narrow={narrow}
              disabled={busy || noPhoto}
              onPress={capturePhoto && takePhoto}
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
              style={styles.input}
              value={draft}
            />
            <IconButton
              icon="mic"
              label={t(voice.recording ? 'stopRec' : 'speak')}
              narrow={narrow}
              disabled={busy || noSpeech || voice.uploading}
              selected={voice.recording}
              onPress={voice.toggle}
            />
            {busy ? (
              <Chip shortcut onPress={chat.cancel}>
                <Text style={styles.shortcutText}>{t('stop')}</Text>
              </Chip>
            ) : (
              <IconButton
                icon="send"
                label={t('send')}
                narrow={narrow}
                disabled={!draft.trim()}
                onPress={submit}
              />
            )}
          </View>
          <Pressable
            accessibilityRole="link"
            accessibilityState={{ disabled: !onPhotoStudy }}
            disabled={!onPhotoStudy}
            onPress={onPhotoStudy}
            style={styles.photoStudy}
          >
            <Text style={[styles.copy, styles.studyLabel]}>
              {lang === 'en' ? 'Learn words from a photo' : 'Học từ trong ảnh'}
            </Text>
          </Pressable>
          {busy && (
            <Text accessibilityLiveRegion="polite" style={styles.note}>
              {t(chat.phase === 'sending' ? 'state.UPLOADING' : 'state.STREAMING')}
            </Text>
          )}
          {voice.recording && (
            <Text style={[styles.note, styles.warning]}>{t('listening')}</Text>
          )}
          {voice.uploading && (
            <Text style={styles.note}>{t('transcribing')}</Text>
          )}
          {!!voice.note && <Text style={styles.note}>{voice.note}</Text>}
          {noSpeech && <Text style={styles.note}>{noSpeechText}</Text>}
          {noPhoto && <Text style={styles.note}>{noPhotoText}</Text>}
          {!!photoError && (
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.note, styles.mock]}
            >
              {photoError}
            </Text>
          )}
        </View>
      </View>

      {history && (
        <Modal
          transparent
          animationType={reduceMotion ? 'none' : 'slide'}
          onRequestClose={() => setHistory(false)}
        >
          <View style={styles.sheetBackground}>
            <View style={styles.sheet} accessibilityViewIsModal>
              <View style={styles.sheetHeader}>
                <Text accessibilityRole="header" style={styles.name}>
                  {t('historyTitle')}
                </Text>
                <Chip shortcut onPress={() => setHistory(false)}>
                  <Text style={styles.shortcutText}>{t('historyClose')}</Text>
                </Chip>
              </View>
              <Chip
                shortcut
                disabled={busy}
                onPress={() => {
                  chat.newChat();
                  setHistory(false);
                }}
              >
                <Text style={styles.shortcutText}>{t('newChat')}</Text>
              </Chip>
              <ScrollView contentContainerStyle={styles.sheetRows}>
                {chat.list().length === 0 && (
                  <Text style={styles.copy}>{t('historyEmpty')}</Text>
                )}
                {chat.list().map(thread => (
                  <Chip
                    key={thread.id}
                    disabled={busy}
                    style={styles.sheetRow}
                    onPress={() => {
                      chat.open(thread);
                      follow.current = true;
                      setHistory(false);
                    }}
                  >
                    <Text style={styles.question} numberOfLines={1}>
                      {thread.messages[0]?.text || t('untitledChat')}
                    </Text>
                  </Chip>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </KeyboardAvoidingView>
  );
}
