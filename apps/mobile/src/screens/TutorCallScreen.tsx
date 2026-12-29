/**
 * Màn gọi Cu Tít. Khớp `apps/mfe-conversation/src/call/CallScreen.tsx`: màn chờ có giới thiệu và số lượt còn lại,
 * gọi trực tiếp (Gemini Live) trước, rồi tự chuyển sang gọi theo lượt khi quản trị tắt, hết giờ, từ chối hoặc lỗi nối.
 */
import { useEffect, useRef, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { CallPage } from '../call/CallPage';
import { CallView, callViewStyles, menuItem } from '../call/CallView';
import { LiveTutorCall } from '../call/LiveTutorCall';
import { useTurnCall } from '../call/useTurnCall';
import { ChatIcon } from '../chat/ChatIcon';
import { beginVoiceAccess, confirmVoice, flushVoiceGrant, voiceCurrent, voiceIdentityCurrent, type VoiceAccess } from '../chat/voiceConsent';
import { SessionSummary } from '../chat/SessionSummary';
import { buildSummary } from '../chat/summaryItems';
import { convCallMessages, conversationMessages } from '../i18n/tools';
import { DetailButton } from '../more/DetailParts';
import { getDeviceSettings, updateDeviceSettings } from '../more/deviceSettings';
import { serviceMessages } from '../shell/serviceStatus';
import { theme } from '../theme';
import { appAlert } from '../ui/appAlert';

const mascotWave = require('../assets/cutit/cutit-chao.webp');

/** Đã chọn "Gọi cách cũ" thì cả lần mở app này không hỏi lại gọi trực tiếp, như web. */
let regularCallThisSession = false;

export function TutorCallScreen({ video: initialVideo, onBack, onHome }: { video: boolean; onBack(): void; onHome(): void }) {
  const [video, setVideo] = useState(initialVideo);
  const [round, setRound] = useState(0);
  return (
    <Call
      key={`${round}:${video}`}
      video={video}
      onBack={onBack}
      onHome={onHome}
      onAgain={() => setRound(n => n + 1)}
      onSwitchToVideo={() => setVideo(true)}
    />
  );
}

type Fallback = 'quota' | 'failed' | 'silent';

function Call({ video, onBack, onHome, onAgain, onSwitchToVideo }: {
  video: boolean; onBack(): void; onHome(): void; onAgain(): void; onSwitchToVideo(): void;
}) {
  const t = conversationMessages.useT();
  const tc = convCallMessages.useT();
  const call = useTurnCall();
  const { state, dispatch, voice, voiceError, words, turnsLeft, slow, setSlow, replaySlow, messages } = call;
  const [live, setLive] = useState(false);
  const [fallback, setFallback] = useState<Fallback>();
  const [subtitles, setSubtitles] = useState(true);
  const [notice, setNotice] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const voicePending = useRef<AbortController | null>(null);
  useEffect(() => () => voicePending.current?.abort(), []);
  const askConsent = (onAgree: (access: VoiceAccess) => void) => {
    if (voicePending.current) return;
    const task = new AbortController();
    voicePending.current = task;
    const finish = () => { if (voicePending.current === task) voicePending.current = null; };
    const fail = () => { if (mounted.current && !task.signal.aborted) setNotice(t('voice.failed')); };
    const dismiss = () => { task.abort(); finish(); };
    void (async () => {
      const access = await beginVoiceAccess(task.signal);
      if (!access) { fail(); finish(); return; }
      const agree = async () => {
        if (await confirmVoice(access, task.signal) && voiceCurrent(access, task.signal) && mounted.current) {
          voice.bind(access);
          onAgree(access);
        } else fail();
      };
      if (getDeviceSettings().voiceConsent) { await agree(); finish(); return; }
      appAlert(t('voicePrivacyTitle'), t('voicePrivacyShort'), [
        { text: t('notNow'), style: 'cancel', onPress: dismiss },
        { text: t('agreeRecord'), onPress: () => {
          void (async () => {
            if (voicePending.current !== task || !voiceIdentityCurrent(access, task.signal) || !mounted.current) return;
            await updateDeviceSettings({ voiceConsent: true }, () => mounted.current && voiceIdentityCurrent(access, task.signal));
            if (await flushVoiceGrant(access, task.signal)) await agree(); else fail();
          })().catch(fail).finally(finish);
        } },
      ], {
        cancelable: true, onDismiss: dismiss, lockIcon: true,
        details: { label: t('consentDetails'), text: t('voicePrivacyCall') },
        link: { label: t('privacyPolicy'), route: '/quyen-rieng-tu' },
      });
    })().catch(() => { fail(); finish(); });
  };
  const startRegular = (input: 'voice' | 'text', withVideo: boolean) => {
    const go = () => {
      dispatch({ type: 'START', video: input === 'voice' && withVideo });
      if (input === 'text') dispatch({ type: 'USE_TEXT' });
    };
    if (input === 'voice') askConsent(go);
    else go();
  };
  const startVoice = () => {
    if (fallback || regularCallThisSession) startRegular('voice', video);
    else setLive(true);
  };
  const leaveLive = (reason: string) => {
    setLive(false);
    if (reason === 'declined') regularCallThisSession = true;
    setFallback(reason === 'quota_exceeded' ? 'quota'
      : reason === 'declined' || reason === 'live_disabled' || reason === 'mic' ? 'silent' : 'failed');
    if (reason === 'mic') {
      dispatch({ type: 'START' });
      dispatch({ type: 'MIC_FAILED', error: 'permission-denied' });
    } else {
      startRegular('voice', video);
    }
  };

  const fallbackNote = fallback === 'quota' || fallback === 'failed'
    ? tc(fallback === 'quota' ? 'liveQuota' : 'liveFailed') : null;

  if (live) {
    return <LiveTutorCall video={video} onBack={onBack} onHome={onHome} onFallback={leaveLive} />;
  }

  if (state.phase === 'idle') {
    return (
      <CallPage onBack={onBack}>
        <View style={[styles.card, styles.center]}>
          <Image source={mascotWave} style={styles.mascot} accessible={false} />
          {fallbackNote ? <Text testID="live-fallback" accessibilityLiveRegion="polite" style={styles.small}>{fallbackNote}</Text> : null}
          <Text style={styles.intro}>{video ? tc('videoIntro') : t('callIntro')}</Text>
          {notice ? <Text accessibilityLiveRegion="polite" style={styles.small}>{notice}</Text> : null}
          <Pressable testID="call-start-btn" accessibilityRole="button" onPress={startVoice} style={styles.primary}>
            <ChatIcon name={video ? 'camera' : 'phone'} size={22} color={theme.colors.accentInk} />
            <Text style={styles.primaryText}>{video ? tc('videoStart') : t('callStart')}</Text>
          </Pressable>
          <Pressable testID="call-type-instead-btn" accessibilityRole="button" onPress={() => startRegular('text', false)} style={styles.secondary}>
            <Text style={styles.secondaryText}>{t('typeInstead')}</Text>
          </Pressable>
          <Text testID="call-turn-rule" style={styles.rule}>{tc(video ? 'turnRuleVideo' : 'turnRule')}</Text>
          {turnsLeft !== null ? <Text testID="call-turns-left" style={styles.left}>{t('turnsLeft', { n: turnsLeft })}</Text> : null}
        </View>
      </CallPage>
    );
  }

  if (state.phase === 'ended') {
    const corrections = messages.flatMap(m => (m.correction ? [m.correction] : []));
    const items = buildSummary(corrections, words, text => t('youSaid', { text }));
    return (
      <CallPage onBack={onBack}>
        <View style={styles.card}>
          <Text testID="call-summary" accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.summaryTitle}>
            {t('callSummary', { n: state.turns })}
          </Text>
          {state.reason === 'quota' ? (
            <View accessibilityRole="alert" style={styles.alert}>
              <Text style={[styles.alertText, styles.bold]}>{state.error}</Text>
              <Text style={styles.alertText}>{t('quotaStillFree')}</Text>
            </View>
          ) : null}
          {state.reason === 'max-turns' ? <Text style={styles.small}>{t('callMaxTurns')}</Text> : null}
          <SessionSummary items={items} />
          {state.reason !== 'quota' ? (
            <Pressable testID="call-again-btn" accessibilityRole="button" onPress={onAgain} style={styles.primary}>
              <ChatIcon name="phone" size={20} color={theme.colors.accentInk} />
              <Text style={styles.primaryText}>{t('callAgain')}</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={onHome} style={styles.secondary}>
            <Text style={styles.secondaryText}>{t('backHome')}</Text>
          </Pressable>
        </View>
      </CallPage>
    );
  }

  const { phase } = state;
  const status =
    phase === 'listening' ? (voice.transcribing ? t('callHearing') : tc('statusListening'))
      : phase === 'thinking' ? tc(state.video ? 'statusWatching' : 'statusThinking')
        : phase === 'speaking' ? tc('statusSpeaking')
          : phase === 'typing' ? t('callTyping')
            : state.error ?? (voiceError && voiceError !== 'paused' ? t(`voice.${voiceError}`) : t('callPaused'));
  const byText = state.input === 'text';
  const busy = phase === 'thinking' || phase === 'speaking';
  const toText = () => {
    voice.cancel();
    dispatch({ type: 'USE_TEXT' });
  };
  const toVoice = () => {
    askConsent(() => dispatch({ type: 'USE_VOICE' }));
  };

  return (
    <CallView
      testPrefix="call"
      mood={phase === 'speaking' ? 'noi' : phase === 'thinking' ? 'suy-nghi' : phase === 'listening' ? 'nghe' : 'chao'}
      status={status}
      time={turnsLeft === null ? null : {
        text: tc('turnsShort', { n: turnsLeft }), label: t('turnsLeft', { n: turnsLeft }), testID: 'call-turns-left',
      }}
      level={voice.recording ? 0.4 : 0}
      messages={messages}
      subtitles={subtitles}
      onSubtitles={() => setSubtitles(on => !on)}
      camera={{
        on: state.video,
        onToggle: () => {
          if (state.video) call.cameraOff('user');
          else if (video) dispatch({ type: 'CAMERA_ON' });
          else onSwitchToVideo();
        },
        onFlip: call.flipCamera,
        switches: !video,
        note: state.cameraNote,
      }}
      mic={{ on: !byText, onToggle: byText ? toVoice : toText, disabled: busy }}
      typing={byText}
      onTyping={open => { if (open) toText(); }}
      onSend={text => {
        voice.cancel();
        dispatch({ type: 'SEND_TYPED', text });
      }}
      sendDisabled={busy}
      onHangup={() => dispatch({ type: 'HANG_UP' })}
      onBack={onBack}
      menu={close => (
        <>
          {menuItem(t(slow ? 'slowOn' : 'slowDown'), () => {
            if (slow) setSlow(false);
            else replaySlow();
            close();
          }, { testID: 'call-slow-btn', disabled: phase === 'thinking', selected: slow })}
          <Text style={callViewStyles.menuNote}>{tc(state.video ? 'turnRuleVideo' : 'turnRule')}</Text>
        </>
      )}
    >
      {fallbackNote ? <Text testID="live-fallback" style={callViewStyles.note}>{fallbackNote}</Text> : null}
      {state.micError ? (
        <View accessibilityRole="alert" style={[styles.alert, callViewStyles.extra]}>
          <Text testID="call-mic-error" style={styles.alertText}>
            {state.micError === 'paused' ? serviceMessages.t('aiPaused') : t(`voice.${state.micError as 'failed'}`)} {t('micToText')}
          </Text>
          {state.micError === 'permission-denied' ? (
            <DetailButton label={t('openSettings')} onPress={() => { void Linking.openSettings(); }} />
          ) : null}
        </View>
      ) : null}
      {phase === 'paused' ? (
        <View style={callViewStyles.extra}>
          <Pressable
            testID={state.error && state.pendingText ? 'call-retry-btn' : 'call-resume-btn'}
            accessibilityRole="button"
            onPress={() => dispatch({ type: state.error && state.pendingText ? 'RETRY' : 'RESUME' })}
            style={styles.primary}
          >
            <Text style={styles.primaryText}>{t(state.error && state.pendingText ? 'retry' : 'callResume')}</Text>
          </Pressable>
        </View>
      ) : null}
    </CallView>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12, borderRadius: 16, borderWidth: 1, borderColor: theme.colors.lineStrong, padding: 18,
    backgroundColor: theme.colors.surface,
  },
  center: { alignItems: 'center' },
  mascot: { width: 112, height: 112, resizeMode: 'contain' },
  intro: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 23, textAlign: 'center', color: theme.colors.inkSoft },
  small: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.inkSoft },
  primary: {
    alignSelf: 'stretch', minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: 14, paddingHorizontal: 16, backgroundColor: theme.colors.accent, boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
  },
  primaryText: { fontFamily: theme.fonts.display, fontSize: 17, color: theme.colors.accentInk },
  secondary: {
    alignSelf: 'stretch', minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1,
    borderColor: theme.colors.lineStrong, paddingHorizontal: 16, backgroundColor: theme.colors.surface2,
  },
  secondaryText: { fontFamily: theme.fonts.display, fontSize: 16, color: theme.colors.ink },
  rule: { fontFamily: theme.fonts.bodyBold, fontSize: 14, textAlign: 'center', color: theme.colors.inkMuted },
  left: { marginTop: -8, fontFamily: theme.fonts.body, fontSize: 14, textAlign: 'center', color: theme.colors.inkMuted },
  summaryTitle: { fontFamily: theme.fonts.display, fontSize: 20, lineHeight: 27, color: theme.colors.ink },
  alert: { gap: 8, borderRadius: 12, padding: 12, backgroundColor: theme.colors.dangerSoft },
  alertText: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.dangerInk },
  bold: { fontFamily: theme.fonts.bodyBold, fontSize: 15 },
});
