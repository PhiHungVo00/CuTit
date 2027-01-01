/**
 * Màn đang gọi Cu Tít, dùng chung cho gọi trực tiếp và gọi theo lượt. Khớp `CallView` trong
 * `apps/mfe-conversation/src/call/CallParts.tsx` và `packages/ui/src/cu/cu-live.css`:
 * Cu Tít ở giữa, câu mới nhất chữ lớn, một thanh dưới cùng gồm camera, ô gõ, micro và gác máy.
 */
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Defs, Ellipse, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { convCallMessages, conversationMessages } from '../i18n/tools';
import { theme } from '../theme';
import { AppKeyboardAvoidingView } from '../ui/AppKeyboardAvoidingView';
import type { CameraOffReason } from './callMachine';
import { NativeCameraPreview } from './liveMedia';

const faces = {
  noi: require('../assets/cutit/cutit-noi.webp'),
  'suy-nghi': require('../assets/cutit/cutit-suy-nghi.webp'),
  nghe: require('../assets/cutit/cutit-nghe.webp'),
  chao: require('../assets/cutit/cutit-chao.webp'),
};
export type CallMood = keyof typeof faces;

const PATHS = {
  video: ['M5.5 6.5h7.5a2.5 2.5 0 012.5 2.5v6a2.5 2.5 0 01-2.5 2.5H5.5A2.5 2.5 0 013 15V9a2.5 2.5 0 012.5-2.5z', 'M15.5 10.8L21 7.8v8.4l-5.5-3'],
  micro: ['M12 3.5a2.8 2.8 0 012.8 2.8v5a2.8 2.8 0 01-5.6 0v-5A2.8 2.8 0 0112 3.5z', 'M5.5 11.2a6.5 6.5 0 0013 0', 'M12 17.7v2.8'],
  tatMicro: ['M9.2 9.2v2.1a2.8 2.8 0 004.6 2.1', 'M14.8 11.3v-5a2.8 2.8 0 00-5.4-1', 'M5.5 11.2a6.5 6.5 0 0010.8 4.9', 'M18.5 11.2a6.5 6.5 0 01-.5 2.5', 'M12 17.7v2.8', 'M4.5 4l15 16'],
  phuDe: ['M6 5.5h12A2.5 2.5 0 0120.5 8v8a2.5 2.5 0 01-2.5 2.5H6A2.5 2.5 0 013.5 16V8A2.5 2.5 0 016 5.5z', 'M7 11h3.5', 'M13.5 11H17', 'M7 14.5h1.5', 'M11.5 14.5H17'],
  them: ['M5.5 12h.01', 'M12 12h.01', 'M18.5 12h.01'],
  gui: ['M4.5 11.5L19.5 4.5l-5 15-3-6z'],
  dong: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'],
  xoayCamera: ['M4.5 10a8 8 0 0113.8-3.5l1.7 1.8', 'M20 4v4.3h-4.3', 'M19.5 14a8 8 0 01-13.8 3.5L4 15.7', 'M4 20v-4.3h4.3'],
  quayLai: ['M14.5 5.5L8 12l6.5 6.5'],
} as const;

export interface CallLine {
  id: number;
  role: 'user' | 'tutor';
  text: string;
  mock?: boolean;
  correction?: { corrected: string };
}

type IconButton = {
  icon: keyof typeof PATHS;
  label: string;
  onPress(): void;
  testID?: string;
  color?: string;
  disabled?: boolean;
  selected?: boolean;
  tone?: 'on' | 'off' | 'end' | 'overlay';
};

// Hàm trả phần tử, không phải component: mỗi testID chỉ xuất hiện một lần trong cây.
function iconButton({ icon, label, onPress, testID, color = theme.colors.heading, disabled, selected, tone }: IconButton) {
  const ink = tone === 'end' || tone === 'overlay' ? '#fff' : tone === 'off' ? theme.colors.danger : color;
  return (
    <Pressable
      key={icon + label}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled), selected: Boolean(selected) }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.iconButton,
        (selected || tone === 'on') && (color === '#fff' ? styles.iconSelectedOnVideo : styles.iconSelected),
        tone === 'off' && styles.iconOff,
        tone === 'end' && styles.iconEnd,
        tone === 'overlay' && styles.iconOverlay,
        disabled && styles.disabled,
      ]}
    >
      <Svg width={24} height={24} viewBox="0 0 24 24" accessible={false}>
        {PATHS[icon].map(d => (
          <Path key={d} d={d} fill="none" stroke={ink} strokeWidth={icon === 'them' ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </Svg>
    </Pressable>
  );
}

function Line({ line }: { line: CallLine }) {
  const t = conversationMessages.useT();
  return (
    <View style={line.role === 'user' && styles.mine}>
      <Text style={styles.speaker}>
        {line.role === 'user' ? t('you') : 'Bé Cu Tít'}
        {line.mock ? t('mockLabel') : ''}
      </Text>
      <Text style={styles.lineText}>{line.text}</Text>
      {line.correction ? (
        <Text style={styles.lineText}>
          {t('shouldSay')} <Text style={styles.strong}>{line.correction.corrected}</Text>
        </Text>
      ) : null}
    </View>
  );
}

export function CallView({
  testPrefix,
  mood,
  status,
  time,
  level = 0,
  messages,
  subtitles,
  onSubtitles,
  camera,
  mic,
  typing,
  onTyping,
  onSend,
  sendDisabled,
  onHangup,
  onBack,
  menu,
  children,
}: {
  testPrefix: 'live' | 'call';
  mood: CallMood;
  status: string;
  /** Thời gian hoặc số lượt còn lại, ở thanh trên. */
  time?: { text: string; label: string; testID: string } | null;
  /** Độ lớn giọng nói 0..1. */
  level?: number;
  messages: readonly CallLine[];
  subtitles: boolean;
  onSubtitles(): void;
  camera: {
    on: boolean;
    onToggle(): void;
    onFlip(): void;
    /** Bấm camera sẽ sang cuộc gọi video khác, không phải bật ngay. */
    switches?: boolean;
    disabled?: boolean;
    note?: CameraOffReason | null;
  };
  mic: { on: boolean; onToggle(): void; disabled?: boolean };
  typing: boolean;
  onTyping(typing: boolean): void;
  /** Trả về false nếu chưa gửi được: giữ lại chữ đang gõ. */
  onSend(text: string): boolean | void;
  sendDisabled?: boolean;
  onHangup(): void;
  onBack(): void;
  /** Mục riêng của từng kiểu gọi trong bảng "Thêm". */
  menu?: (close: () => void) => ReactNode;
  children?: ReactNode;
}) {
  const t = conversationMessages.useT();
  const tc = convCallMessages.useT();
  const { height } = useWindowDimensions();
  const [menuOpen, setMenuOpen] = useState(false);
  const [transcript, setTranscript] = useState(false);
  const [draft, setDraft] = useState('');
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const log = useRef<ComponentRef<typeof ScrollView>>(null);
  const focusInput = useRef(false);
  const said = messages.filter(m => m.text);
  const last = said[said.length - 1];
  const tutor = said.filter(m => m.role !== 'user').pop();
  const learner = said.filter(m => m.role === 'user').pop();
  const showLog = subtitles && transcript;
  const video = camera.on;
  const ink = video ? '#fff' : theme.colors.heading;
  const face = video ? Math.min(96, height * 0.16) : typing ? Math.min(128, height * 0.19) : Math.min(196, height * 0.27);
  const voice = Math.max(0, Math.min(1, level));
  const ring = 0.86 + 0.14 * (mood === 'noi' ? 1 : voice);

  useEffect(() => {
    if (typing && focusInput.current) input.current?.focus?.();
    focusInput.current = false;
  }, [typing]);

  const send = () => {
    const text = draft.trim().slice(0, 500);
    if (text && !sendDisabled && onSend(text) !== false) setDraft('');
  };
  const close = () => setMenuOpen(false);

  return (
    <View style={styles.screen}>
      {video ? (
        <View style={styles.fill}>
          {NativeCameraPreview ? <NativeCameraPreview style={styles.fill} accessibilityLabel={tc('videoPreview')} /> : null}
          <Svg style={styles.fill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
            <Defs>
              <LinearGradient id="call-shade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#000" stopOpacity={0.67} />
                <Stop offset="0.2" stopColor="#000" stopOpacity={0} />
                <Stop offset="0.48" stopColor="#000" stopOpacity={0} />
                <Stop offset="0.82" stopColor="#000" stopOpacity={0.8} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#call-shade)" />
          </Svg>
        </View>
      ) : (
        <Svg style={styles.fill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
          <Defs>
            <LinearGradient id="call-sky" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0.45" stopColor={theme.colors.canvas} />
              <Stop offset="0.72" stopColor="#e6f1e6" />
              <Stop offset="1" stopColor="#bfdfc9" />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#call-sky)" />
        </Svg>
      )}

      <AppKeyboardAvoidingView style={styles.column} iosPadding={false}>
        <View style={styles.top}>
          {iconButton({ icon: 'quayLai', label: tc('backToChat'), onPress: onBack, color: ink, testID: `${testPrefix}-back-btn` })}
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.name, { color: ink }]}>Cu Tít</Text>
          {time ? (
            <Text testID={time.testID} accessibilityLabel={time.label} style={[styles.time, video && styles.onVideo]}>{time.text}</Text>
          ) : null}
          {iconButton({ icon: 'phuDe', label: t('subtitles'), onPress: onSubtitles, color: ink, selected: subtitles, testID: `${testPrefix}-subtitles-btn` })}
          {iconButton({ icon: 'them', label: tc('more'), onPress: () => setMenuOpen(open => !open), color: ink, selected: menuOpen, testID: `${testPrefix}-more-btn` })}
        </View>

        <ScrollView
          style={[styles.middle, showLog && styles.middleShort]}
          contentContainerStyle={[styles.middleContent, video && styles.middleVideo]}
          keyboardShouldPersistTaps="handled"
        >
          {!showLog && (
            <View style={video ? { width: face, height: face } : [styles.face, { width: face * 1.34, height: face * 1.34 }]}>
              {!video && (
                <>
                  <View style={[styles.ring, { transform: [{ scale: ring }] }]} />
                  <View style={[styles.ring, styles.ringInner, { transform: [{ scale: ring }] }]} />
                </>
              )}
              <Image source={faces[mood]} style={{ width: face, height: face }} resizeMode="contain" accessible={false} />
            </View>
          )}
          <Text testID={`${testPrefix}-status`} accessibilityLiveRegion="polite" style={[styles.status, video && styles.onVideo]}>{status}</Text>
          {!showLog && (subtitles
            ? tutor && (
                <Text
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.say,
                    tutor.text.length > 90 && styles.sayLong,
                    tutor !== last && styles.old,
                    video && styles.onVideo,
                  ]}
                >
                  {tutor.text}
                </Text>
              )
            : <Text style={[styles.say, styles.sayLong, video && styles.onVideo]}>{t('subtitlesHidden')}</Text>)}
          {camera.note ? (
            <Text testID={`${testPrefix}-camera-note`} accessibilityLiveRegion="polite" style={styles.note}>
              {tc(camera.note === 'permission-denied' ? 'cameraDenied' : camera.note === 'user' ? 'cameraStopped' : 'cameraFailed')}
            </Text>
          ) : null}
          {children}
        </ScrollView>

        {showLog && (
          <ScrollView
            ref={log}
            testID={`${testPrefix}-log`}
            accessibilityLabel={t('subtitles')}
            style={styles.log}
            contentContainerStyle={styles.logContent}
            onContentSizeChange={() => log.current?.scrollToEnd?.({ animated: false })}
          >
            {said.length === 0 && <Text style={styles.lineText}>{tc('noTranscript')}</Text>}
            {said.map(m => <Line key={m.id} line={m} />)}
          </ScrollView>
        )}
        {subtitles && !showLog && learner && !(video && learner !== last && !learner.correction) && (
          <ScrollView style={[styles.learner, { maxHeight: height * 0.26 }]} contentContainerStyle={styles.learnerContent}>
            <Text style={styles.speaker}>{t('you')}</Text>
            <Text style={styles.learnerText}>{learner.text}</Text>
            {learner.correction ? (
              <Text style={styles.learnerText}>
                {t('shouldSay')} <Text style={styles.strong}>{learner.correction.corrected}</Text>
              </Text>
            ) : null}
          </ScrollView>
        )}

        <View style={[styles.pill, typing && styles.pillTyping]}>
          <View
            pointerEvents="none"
            style={[styles.wave, { opacity: mic.on ? 1 : 0.35, transform: [{ scaleY: 0.62 + 0.7 * (mood === 'noi' ? 0.6 : voice) }] }]}
          >
            <Svg width="100%" height="100%" viewBox="0 0 320 92" preserveAspectRatio="none">
              <Defs>
                <RadialGradient id="call-wave-a"><Stop offset="0.25" stopColor="#4fa57d" /><Stop offset="1" stopColor="#4fa57d" stopOpacity={0} /></RadialGradient>
                <RadialGradient id="call-wave-b"><Stop offset="0.15" stopColor="#7cc49a" /><Stop offset="1" stopColor="#7cc49a" stopOpacity={0} /></RadialGradient>
                <RadialGradient id="call-wave-c"><Stop offset="0.2" stopColor="#e9b949" /><Stop offset="1" stopColor="#e9b949" stopOpacity={0} /></RadialGradient>
              </Defs>
              <Ellipse cx={74} cy={92} rx={99} ry={46} fill="url(#call-wave-a)" />
              <Ellipse cx={195} cy={92} rx={99} ry={46} fill="url(#call-wave-b)" />
              <Ellipse cx={266} cy={92} rx={99} ry={46} fill="url(#call-wave-c)" />
            </Svg>
          </View>
          {typing && (
            <TextInput
              ref={input}
              testID={`${testPrefix}-input`}
              accessibilityLabel={t('messageLabel')}
              placeholder={t('chatPlaceholder')}
              placeholderTextColor={theme.colors.inkMuted}
              value={draft}
              onChangeText={setDraft}
              maxLength={500}
              returnKeyType="send"
              submitBehavior="submit"
              onSubmitEditing={send}
              onBlur={() => { if (!draft) onTyping(false); }}
              style={styles.input}
            />
          )}
          <View style={styles.row}>
            {iconButton({
              icon: 'video',
              label: tc(video ? 'cameraOff' : camera.switches ? 'toVideo' : 'cameraOn'),
              onPress: camera.onToggle,
              disabled: camera.disabled,
              tone: video ? 'on' : undefined,
              testID: `${testPrefix}-camera-btn`,
            })}
            {typing ? <View style={styles.gap} /> : (
              <Pressable
                testID={`${testPrefix}-type-btn`}
                accessibilityRole="button"
                disabled={sendDisabled}
                onPress={() => {
                  focusInput.current = true;
                  onTyping(true);
                }}
                style={[styles.type, sendDisabled && styles.disabled]}
              >
                <Text numberOfLines={2} style={styles.typeText}>{tc('typeToCuTit')}</Text>
              </Pressable>
            )}
            {iconButton({
              icon: mic.on ? 'micro' : 'tatMicro',
              label: tc(mic.on ? 'micMute' : 'micUnmute'),
              onPress: mic.onToggle,
              disabled: mic.disabled,
              tone: mic.on ? undefined : 'off',
              testID: `${testPrefix}-mute-btn`,
            })}
            {typing && iconButton({
              icon: 'gui', label: t('send'), onPress: send, tone: 'on',
              disabled: sendDisabled || !draft.trim(), testID: `${testPrefix}-send-btn`,
            })}
            {iconButton({ icon: 'dong', label: t('hangUp'), onPress: onHangup, tone: 'end', testID: `${testPrefix}-hangup-btn` })}
          </View>
        </View>
      </AppKeyboardAvoidingView>

      {video && (
        <View style={styles.flip}>
          {iconButton({ icon: 'xoayCamera', label: tc('switchCamera'), onPress: camera.onFlip, tone: 'overlay', testID: `${testPrefix}-flip-btn` })}
        </View>
      )}
      {menuOpen && (
        <>
          <Pressable style={styles.fill} accessible={false} onPress={close} />
          <View style={styles.menu} accessibilityViewIsModal>
            {menuItem(tc(showLog ? 'transcriptHide' : 'transcript'), () => {
              setTranscript(!showLog);
              if (!subtitles) onSubtitles();
              close();
            }, { testID: `${testPrefix}-transcript-btn` })}
            {menu?.(close)}
          </View>
        </>
      )}
    </View>
  );
}

/** Hiển thị phụ đề đã có (ví dụ khi gọi trực tiếp chuyển về gọi thường). */
export function CallCaptions({ messages }: { messages: readonly CallLine[] }) {
  if (!messages.length) return null;
  return (
    <View style={styles.captions}>
      {messages.map(line => (
        <Line key={line.id} line={line} />
      ))}
    </View>
  );
}

/** Một dòng bấm được trong bảng "Thêm". */
export function menuItem(label: string, onPress: () => void, opts: { testID?: string; disabled?: boolean; selected?: boolean } = {}) {
  return (
    <Pressable
      key={label}
      testID={opts.testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(opts.disabled), selected: Boolean(opts.selected) }}
      disabled={opts.disabled}
      onPress={onPress}
      style={[styles.menuItem, opts.disabled && styles.disabled]}
    >
      <Text style={styles.menuText}>{label}</Text>
    </Pressable>
  );
}

export const callViewStyles = StyleSheet.create({
  note: {
    alignSelf: 'stretch', marginTop: 12, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, overflow: 'hidden',
    fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.ink, backgroundColor: 'rgba(255,254,253,0.85)',
  },
  extra: { alignSelf: 'center', width: '100%', maxWidth: 420, gap: 8, marginTop: 12 },
  menuNote: { paddingHorizontal: 16, paddingVertical: 8, fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.inkMuted },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas, overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  column: { flex: 1, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 22 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 56 },
  name: { flex: 1, paddingLeft: 4, fontFamily: theme.fonts.display, fontSize: 20, lineHeight: 26 },
  time: { paddingHorizontal: 6, fontFamily: theme.fonts.bodyBold, fontSize: 14, fontVariant: ['tabular-nums'], color: theme.colors.inkSoft },
  iconButton: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  iconSelected: { backgroundColor: 'rgba(40,98,73,0.14)' },
  iconSelectedOnVideo: { backgroundColor: 'rgba(255,255,255,0.2)' },
  iconOff: { backgroundColor: 'rgba(184,58,40,0.12)' },
  iconEnd: { backgroundColor: theme.colors.danger },
  iconOverlay: { backgroundColor: 'rgba(0,0,0,0.53)' },
  disabled: { opacity: 0.45 },
  middle: { flex: 1 },
  middleShort: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto', maxHeight: '45%' },
  middleContent: { flexGrow: 1, alignItems: 'center' },
  middleVideo: { justifyContent: 'flex-end', paddingBottom: 10 },
  face: { alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  ring: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 999, backgroundColor: 'rgba(40,98,73,0.08)' },
  ringInner: { top: '8%', right: '8%', bottom: '8%', left: '8%' },
  status: { marginTop: 10, fontFamily: theme.fonts.bodyBold, fontSize: 15, textAlign: 'center', color: theme.colors.inkSoft },
  say: {
    maxWidth: 560, marginTop: 16, paddingHorizontal: 12, fontFamily: theme.fonts.bodyBold, fontSize: 23, lineHeight: 32,
    textAlign: 'center', color: theme.colors.heading,
  },
  sayLong: { fontSize: 19, lineHeight: 27 },
  old: { color: theme.colors.inkMuted },
  onVideo: { color: '#fff' },
  note: callViewStyles.note,
  learner: {
    flexGrow: 0, flexShrink: 0, alignSelf: 'center', width: '100%', maxWidth: 560, marginTop: 10, marginBottom: 12,
    borderRadius: 20, backgroundColor: 'rgba(255,254,253,0.85)',
  },
  learnerContent: { paddingHorizontal: 18, paddingVertical: 12 },
  learnerText: { fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 23, color: theme.colors.inkSoft },
  log: {
    flex: 1, alignSelf: 'center', width: '100%', maxWidth: 560, marginTop: 6, marginBottom: 12, borderRadius: 24,
    borderWidth: 1, borderColor: theme.colors.line, backgroundColor: theme.colors.surface,
  },
  logContent: { padding: 16, gap: 10 },
  captions: { alignSelf: 'stretch', gap: 10, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.line, padding: 12, backgroundColor: theme.colors.surface2 },
  mine: { alignSelf: 'flex-end', borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: theme.colors.surface2 },
  speaker: { fontFamily: theme.fonts.bodyBold, fontSize: 12, color: theme.colors.inkMuted },
  lineText: { fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 23, color: theme.colors.ink },
  strong: { fontFamily: theme.fonts.bodyBold },
  pill: {
    alignSelf: 'center', width: '100%', maxWidth: 560, borderRadius: 38, paddingHorizontal: 12, paddingVertical: 14, overflow: 'hidden',
    borderWidth: 1, borderColor: theme.colors.lineStrong, backgroundColor: theme.colors.surface,
  },
  pillTyping: { borderRadius: 30, paddingBottom: 10 },
  wave: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 92, transformOrigin: 'bottom' },
  input: { minHeight: 48, paddingHorizontal: 12, fontFamily: theme.fonts.body, fontSize: 17, color: theme.colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  gap: { flex: 1 },
  type: { flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 },
  typeText: { fontFamily: theme.fonts.body, fontSize: 16, lineHeight: 20, textAlign: 'center', color: theme.colors.inkSoft },
  flip: { position: 'absolute', top: 70, right: 14 },
  menu: {
    position: 'absolute', top: 62, right: 14, maxWidth: 300, gap: 2, borderRadius: 20, padding: 8,
    borderWidth: 1, borderColor: theme.colors.lineStrong, backgroundColor: theme.colors.surface,
    boxShadow: '0 10px 30px rgba(29,58,43,0.2)',
  },
  menuItem: { minHeight: 48, justifyContent: 'center', borderRadius: 14, paddingHorizontal: 16 },
  menuText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, lineHeight: 20, color: theme.colors.ink },
});
