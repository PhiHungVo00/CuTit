import { useReduceMotion } from '../more/deviceSettings';
import { playSample } from '../audio/playSample';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Image,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import type {
  InteractiveBlock,
  UiAction,
} from '@vietlearning/contracts/api/chat';
import { CuIcon } from '../ui/CuIcon';
import { ChatIcon, type ChatIconName } from './ChatIcon';
import { styles } from './styles';
import {
  useConversation,
  type ChatImage,
  type Message,
} from './useConversation';
import { useChatVoice } from './useChatVoice';

const wave = require('../assets/cutit/cutit-chao.webp');
const questions = ['Chào người lớn thế nào?', 'Đi chợ hỏi giá sao?'];
const noPhotoText = 'Hôm nay hết lượt gửi ảnh. Bạn vẫn chat chữ được.';
const noSpeechText =
  'Hôm nay hết thời lượng nhận giọng nói. Bạn vẫn gõ chữ được.';

export type ChatScreenProps = {
  onRoleplay?: () => void;
  onCall?: (video: boolean) => void;
  /** Host xin quyền, hiển thị đồng ý AI và trả ảnh đã nén theo contract Gateway. */
  capturePhoto?: () => Promise<ChatImage | null>;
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

function ActionCard({
  block,
  answered,
  disabled,
  send,
}: {
  block: InteractiveBlock;
  answered?: UiAction;
  disabled: boolean;
  send: (text: string, uiAction: UiAction) => void;
}) {
  if (block.type === 'quick_replies' && answered) return null;
  const quiz = block.type === 'quiz_choice' ? block.payload : undefined;
  const options =
    block.type === 'quick_replies'
      ? block.payload.replies
      : block.payload.options;
  return (
    <View style={styles.tutorBubble}>
      <Text style={styles.overline}>{block.title}</Text>
      {quiz && <Text style={styles.copy}>{quiz.prompt}</Text>}
      <View style={styles.shortcuts}>
        {options.map((option, index) => (
          <Chip
            key={option}
            disabled={disabled || !!answered}
            onPress={() =>
              send(
                option,
                quiz
                  ? {
                      blockType: 'quiz_choice',
                      blockId: block.id,
                      action: 'answer',
                      prompt: quiz.prompt,
                      options: quiz.options,
                      answerIndex: quiz.answerIndex,
                      chosenIndex: index,
                    }
                  : {
                      blockType: 'quick_replies',
                      blockId: block.id,
                      action: 'answer',
                    },
              )
            }
          >
            <Text style={styles.question}>{option}</Text>
          </Chip>
        ))}
      </View>
      {quiz && answered?.blockType === 'quiz_choice' && (
        <Text style={styles.copy}>
          {quiz.options[quiz.answerIndex]} · {quiz.reason}
        </Text>
      )}
    </View>
  );
}

function Bubble({
  message,
  busy,
  noTurns,
  replies,
  resend,
  send,
  onListen,
}: {
  message: Message;
  busy: boolean;
  noTurns: boolean;
  replies: Map<string, UiAction>;
  resend: () => void;
  send: (text: string, uiAction: UiAction) => void;
  onListen?: ChatScreenProps['onListen'];
}) {
  if (message.role === 'user') {
    return (
      <View style={styles.user}>
        {message.image && (
          <Image
            accessibilityLabel="Ảnh"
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
              <Text style={styles.bold}>Chưa gửi được</Text>
              {message.failure.text ? ` · ${message.failure.text}` : ''}
            </Text>
            {message.failure.retry && (
              <Chip shortcut disabled={busy} onPress={resend}>
                <Text style={styles.shortcutText}>Gửi lại</Text>
              </Chip>
            )}
          </View>
        )}
        {message.correction && (
          <View style={styles.tutorBubble}>
            <Text style={styles.copy}>
              Nên viết:{' '}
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
            BÉ CU TÍT{message.mock ? ' · TRẢ LỜI MẪU (CHƯA NỐI AI)' : ''}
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
              <Text style={styles.shortcutText}>Nghe</Text>
            </Chip>
            <Chip shortcut onPress={() => onListen(message.text, true)}>
              <Text style={styles.shortcutText}>Nghe chậm</Text>
            </Chip>
          </View>
        )}
        {!message.pending &&
          message.blocks?.map(block => (
            <ActionCard
              key={block.id}
              block={block}
              answered={replies.get(block.id)}
              disabled={busy || noTurns}
              send={send}
            />
          ))}
      </View>
    </View>
  );
}

export function ChatScreen({
  onRoleplay,
  onCall,
  capturePhoto,
  onPhotoStudy,
  onListen = (text, slow) => void playSample(text, { slow, baseRate: 1 }),
}: ChatScreenProps = {}) {
  const reduceMotion = useReduceMotion();
  const { width } = useWindowDimensions();
  const narrow = width <= 380;
  const [draft, setDraft] = useState('');
  const [samples, setSamples] = useState(true);
  const [history, setHistory] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const photoPending = useRef(false);
  const log = useRef<ComponentRef<typeof ScrollView>>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const follow = useRef(true);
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
  for (const message of messages) {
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
    photoPending.current = true;
    setPhotoError('');
    try {
      const image = await capturePhoto();
      if (
        image &&
        followSend(draft.trim() || 'Đây là hình mình chụp.', { image })
      ) {
        setDraft('');
        voice.clearNote();
      }
    } catch {
      setPhotoError('Không chụp được ảnh. Thử lại nhé.');
    } finally {
      photoPending.current = false;
    }
  }

  return (
    <View style={styles.screen}>
      <View style={styles.heroEdge}>
        <View style={styles.hero}>
          <View style={styles.eyebrow}>
            <View style={styles.dot} />
            <Text style={styles.eyebrowText}>GÓC TRÒ CHUYỆN</Text>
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
            Nói chuyện với Bé Cu Tít
          </Text>
        </View>
      </View>
      <View style={styles.card}>
        {messages.some(message => message.mock) && (
          <Text style={[styles.note, styles.mock]}>
            Đang chạy chế độ giả lập: câu trả lời là câu mẫu, chưa nối AI.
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
                Còn {chat.remaining.turns} lượt hôm nay · Miễn phí trong thời
                gian đầu
              </Text>
            )}
            {noPhoto && <Text style={styles.note}>{noPhotoText}</Text>}
          </View>
          <View style={[styles.tools, narrow && { gap: 4 }]}>
            <IconButton
              icon="history"
              label="Lịch sử trò chuyện"
              narrow={narrow}
              onPress={() => setHistory(true)}
            />
            <IconButton
              icon="phone"
              label="Gọi thường"
              narrow={narrow}
              onPress={onCall && (() => onCall(false))}
            />
            <IconButton
              icon="video"
              label="Gọi video"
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
          onScroll={({ nativeEvent }) => {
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
              <Text style={styles.shortcutText}>Nhập vai</Text>
            </Chip>
            <Chip shortcut onPress={onCall && (() => onCall(false))}>
              <Text style={styles.shortcutText}>Gọi thoại</Text>
            </Chip>
            <Chip
              shortcut
              disabled={busy || noPhoto}
              onPress={capturePhoto && takePhoto}
            >
              <Text style={styles.shortcutText}>Gửi ảnh</Text>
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
                  <Text style={styles.overline}>HỘI THOẠI MẪU</Text>
                  <Text style={styles.sampleTitle}>Góc kể chuyện đầu ngõ</Text>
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
                        Chào bạn! Thử nói một câu tiếng Việt cùng mình nhé.
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.overline, styles.pick]}>
                    CHỌN MỘT CÂU ĐỂ HỎI CU TÍT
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
                      Bé Cu Tít sẵn sàng trò chuyện. Hãy chào một câu bằng tiếng
                      Việt (nói hoặc gõ) — gõ thiếu dấu cũng được, mình sẽ chỉ
                      cách viết đúng. Cần kết nối mạng.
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
              onListen={onListen}
              resend={() => followSend(message.text, { existing: message })}
              send={(text, uiAction) => followSend(text, { uiAction })}
            />
          ))}
        </ScrollView>

        <View style={styles.composer}>
          <View style={styles.form}>
            <IconButton
              icon="camera"
              label="Chụp ảnh gửi Cu Tít"
              narrow={narrow}
              disabled={busy || noPhoto}
              onPress={capturePhoto && takePhoto}
            />
            <TextInput
              ref={input}
              accessibilityLabel="Tin nhắn"
              autoComplete="off"
              maxLength={500}
              onChangeText={setDraft}
              onSubmitEditing={submit}
              placeholder={voice.recording ? 'Đang nghe…' : 'Nhắn…'}
              placeholderTextColor="#979F99"
              returnKeyType="send"
              style={styles.input}
              value={draft}
            />
            <IconButton
              icon="mic"
              label={voice.recording ? 'Dừng ghi âm' : 'Nói bằng giọng'}
              narrow={narrow}
              disabled={busy || noSpeech || voice.uploading}
              selected={voice.recording}
              onPress={voice.toggle}
            />
            {busy ? (
              <Chip shortcut onPress={chat.cancel}>
                <Text style={styles.shortcutText}>Dừng</Text>
              </Chip>
            ) : (
              <IconButton
                icon="send"
                label="Gửi"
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
              Học từ trong ảnh
            </Text>
          </Pressable>
          {busy && (
            <Text accessibilityLiveRegion="polite" style={styles.note}>
              {chat.phase === 'sending' ? 'Đang gửi…' : 'Đang trả lời…'}
            </Text>
          )}
          {voice.recording && (
            <Text style={[styles.note, styles.warning]}>Đang nghe…</Text>
          )}
          {voice.uploading && (
            <Text style={styles.note}>Đang chuyển giọng nói thành chữ…</Text>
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
                  Lịch sử trò chuyện
                </Text>
                <Chip shortcut onPress={() => setHistory(false)}>
                  <Text style={styles.shortcutText}>Đóng</Text>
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
                <Text style={styles.shortcutText}>Cuộc trò chuyện mới</Text>
              </Chip>
              <ScrollView contentContainerStyle={styles.sheetRows}>
                {chat.list().length === 0 && (
                  <Text style={styles.copy}>Chưa có cuộc trò chuyện nào.</Text>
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
                      {thread.messages[0]?.text || 'Cuộc trò chuyện'}
                    </Text>
                  </Chip>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
