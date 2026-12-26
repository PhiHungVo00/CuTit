import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { playSample, stopSample } from '../audio/playSample';
import { LiveTutorCall } from '../call/LiveTutorCall';
import { useChatVoice } from '../chat/useChatVoice';
import { useConversation } from '../chat/useConversation';
import { liveCallMessages } from '../i18n/messages';
import { convCallMessages, conversationMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { DetailButton, DetailField } from '../more/DetailParts';
import { theme } from '../theme';

const mascot = require('../assets/cutit/cutit-noi.webp');

/** Gọi trực tiếp (Gemini Live) mặc định như web; tự chuyển sang gọi theo lượt nếu từ chối/không hỗ trợ/hết lượt. */
export function TutorCallScreen({ video, onBack }: { video: boolean; onBack(): void }) {
  const [live, setLive] = useState(true);
  if (live) {
    return <LiveTutorCall video={video} onBack={onBack} onFallback={() => setLive(false)} />;
  }
  return <TurnBasedTutorCall video={video} onBack={onBack} />;
}

/** Chế độ gọi theo lượt: một bản ghi gửi STT, một lượt hội thoại, rồi đọc câu trả lời. */
function TurnBasedTutorCall({ video, onBack }: { video: boolean; onBack(): void }) {
  const t = liveCallMessages.useT();
  const tcc = convCallMessages.useT();
  const tcv = conversationMessages.useT();
  const lang = useUiLanguage();
  const chat = useConversation();
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const spoken = useRef<number>(0);
  const voice = useChatVoice(message => { chat.send(message); });
  const messages = chat.conversation.messages;
  const reply = [...messages].reverse().find(message => message.role === 'tutor' && !message.pending);
  const failed = messages.at(-1)?.failure;
  const busy = Boolean(chat.phase || voice.uploading);

  useEffect(() => {
    if (!reply?.text || reply.mock || spoken.current === reply.id) return;
    spoken.current = reply.id;
    let active = true;
    setSpeaking(true);
    void playSample(reply.text).finally(() => { if (active) setSpeaking(false); });
    return () => { active = false; stopSample(); };
  }, [reply?.id]);

  const status = voice.recording ? t('listening') : busy ? t('thinking')
    : speaking ? t('speaking') : t('turnBasedHint');

  return <View style={styles.screen}>
    <View style={styles.header}>
      <DetailButton label={t('backToChat')} onPress={onBack} />
      {chat.remaining && <Text style={styles.caption}>{tcc('turnsRemaining', { n: chat.remaining.turns })}</Text>}
    </View>
    <View style={styles.stage}>
      <Image source={mascot} style={styles.mascot} />
      <Text style={styles.title}>{t('turnBasedTitle')}</Text>
      <Text accessibilityLiveRegion="polite" style={styles.caption}>{status}</Text>
      {video && <Text style={styles.caption}>{lang === 'en' ? 'The call continues with voice.' : 'Cuộc gọi tiếp tục bằng giọng nói.'}</Text>}
      {(failed?.text || reply?.text || (typing ? '' : voice.note)) ? <Text style={styles.reply} numberOfLines={6}>
        {failed?.text || reply?.text || voice.note}
      </Text> : null}
    </View>
    {typing && <DetailField accessibilityLabel={t('typeToTutor')} placeholder={t('typeToTutor')} value={text}
      onChangeText={setText} maxLength={500} editable={!busy} returnKeyType="send"
      onSubmitEditing={() => { if (chat.send(text)) setText(''); }} />}
    <View style={styles.controls}>
      <DetailButton label={typing ? t('hideKeyboard') : t('typeToTutor')} onPress={() => setTyping(!typing)} />
      <DetailButton primary label={voice.recording ? tcv('stop') : lang === 'en' ? 'Mic' : 'Micro'} disabled={busy} onPress={voice.toggle} />
      <DetailButton label={t('hangUp')} onPress={onBack} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas, padding: 16, gap: 12 },
  header: { gap: 8, alignItems: 'flex-start' },
  stage: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 8 },
  mascot: { width: 148, height: 148, resizeMode: 'contain' },
  title: { fontFamily: theme.fonts.display, fontSize: 32, color: theme.colors.heading },
  caption: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.inkMuted, textAlign: 'center' },
  reply: { fontFamily: theme.fonts.display, fontSize: 20, color: theme.colors.ink, textAlign: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8 },
});
