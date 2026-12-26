import { playSample } from '../audio/playSample';
/**
 * Màn Phát âm (`/phat-am`) — dựng theo web `ToneLabScreen.tsx`
 * (`apps/mfe-speech-lab/src/components/`, `packages/ui/src/cu/cu-know.css`)
 * và ảnh mẫu `_ref/04-phat-am.png`.
 * Dùng lại `ContourChart` từ `src/lesson/ContourChart.tsx` và bộ ghi âm
 * `usePcmRecorder` từ `src/record/usePcmRecorder.ts`.
 */
import { useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ContourChart } from '../lesson/ContourChart';
import { SpeakerIcon } from '../lesson/LessonIcons';
import { usePcmRecorder } from '../record/usePcmRecorder';
import { analyzeRecording } from '../record/analyzeRecording';
import { toneVerdict } from '../../../../packages/audio-dsp/src/pitch/passing';
import { recordLearningAttempt } from '../lesson/learningStore';
import { theme } from '../theme';
import {
  TONE_REFERENCES,
  getToneReference,
  type ToneId,
} from './moreData';
import { MoreBackButton, MoreIcon, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';

const MAX_RECORD_MS = 2500;
const happy = require('../assets/cutit/cutit-an-mung.webp');
const coach = require('../assets/cutit/cutit-dong-vien.webp');

export function ToneLabSubScreen({ onBack }: SubRouteProps) {
  const [target, setTarget] = useState<ToneId>('sac');
  const recorder = usePcmRecorder({ discardAfterUse: true });
  const { state, result, error, start, stop } = recorder;
  const [analysis, setAnalysis] = useState<Awaited<ReturnType<typeof analyzeRecording>>>();
  const [analyzing, setAnalyzing] = useState(false);
  const [captureTone, setCaptureTone] = useState<ToneId>('sac');
  const recording = state === 'recording';
  const tone = getToneReference(target);
  const scored = target === captureTone && analysis?.ok ? analysis : undefined;
  const verdict = scored && toneVerdict(scored.targetScore.score, scored.bestMatch === target);

  useEffect(() => {
    if (state !== 'recording') return;
    const timer = setTimeout(() => {
      void stop();
    }, MAX_RECORD_MS);
    return () => clearTimeout(timer);
  }, [state, stop]);

  useEffect(() => {
    if (!result || result.durationMs < 300) return;
    let active = true;
    setAnalyzing(true);
    void analyzeRecording(result, captureTone).then(value => {
      if (!active) return;
      setAnalysis(value);
      if (!value.ok) return;
      const reference = getToneReference(captureTone);
      const score = value.targetScore.score;
      const verdict = toneVerdict(score, value.bestMatch === captureTone);
      recordLearningAttempt({
        skill: 'tone', itemRef: `tone:${captureTone}`, front: reference.syllable,
        back: reference.name, correct: verdict !== 'bad', quality: verdict === 'good' ? 5 : verdict === 'ok' ? 3 : 1,
        score, tone: captureTone,
      });
    }).catch(() => undefined).finally(() => { if (active) setAnalyzing(false); });
    return () => { active = false; };
  }, [result, captureTone]);

  const handleToggleRec = () => {
    if (!recording) {
      setAnalysis(undefined);
      setCaptureTone(target);
    }
    const action = recording ? stop : start;
    action().catch(() => undefined);
  };

  const statusText =
    analyzing ? 'Đang phân tích cao độ…' : state === 'idle'
      ? 'Bấm để ghi âm, đọc to một lần'
      : state === 'recording'
      ? `Đang nghe… (tự dừng sau ${MAX_RECORD_MS / 1000} giây, hoặc bấm để dừng)`
      : 'Bấm để thử lại';

  return (
    <ScrollView
      testID="tone-lab-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="practice"
        eyebrow="PHÒNG PHÁT ÂM"
        title="Phát âm"
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="tone-lab-back"
          label="← Luyện tập"
          onPress={onBack}
        />
      </View>

      {/* Thẻ 1: Chọn thanh */}
      <View style={styles.card}>
        <View style={styles.insetHead}>
          <View style={styles.insetCopy}>
            <Text style={styles.eyebrow}>PHÒNG THANH ĐIỆU</Text>
            <Text style={styles.insetTitle}>Chọn thanh</Text>
            <Text style={styles.caption}>
              Chọn một thanh, nghe mẫu rồi bấm nút micro và đọc to âm tiết.
            </Text>
          </View>
          <View style={styles.miniDetail}>
            <MoreIcon id="tone-staff-prop" width={62} height={53} />
          </View>
        </View>

        <View accessibilityRole="radiogroup" style={styles.toneOptions}>
          {[0, 3].map(startIdx => (
            <View key={startIdx} style={styles.toneRow}>
              {TONE_REFERENCES.slice(startIdx, startIdx + 3).map(tn => {
                const active = tn.id === target;
                const shortName = tn.name.replace('Thanh ', '').normalize('NFC');
                return (
                  <Pressable
                    key={tn.id}
                    testID={`tone-lab-opt-${tn.id}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active, disabled: recording || analyzing }}
                    disabled={recording || analyzing}
                    onPress={() => setTarget(tn.id)}
                    style={({ pressed }) => [
                      styles.toneChoice,
                      active && styles.toneChoiceActive,
                      recording && styles.disabled,
                      pressed && !recording && styles.pressedSoft,
                    ]}
                  >
                    <Text style={styles.toneSyllable}>
                      {tn.syllable.normalize('NFC')}
                    </Text>
                    <Text style={styles.toneName}>{shortName}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>

      {/* Thẻ 2: Biểu đồ cao độ + Ghi âm */}
      <View style={[styles.card, styles.cardGap]}>
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderCopy}>
            <Text style={styles.cardTitle}>
              {tone.name} · “{tone.syllable}”
            </Text>
            <Text style={styles.cardDesc}>
              {`${tone.mark} · ${tone.description}. Ví dụ: ${tone.meaning}.`}
            </Text>
          </View>
          <Pressable
            testID="tone-lab-sample"
            accessibilityRole="button"
            onPress={() => void playSample(tone.syllable, { baseRate: 0.8 })}
            style={({ pressed }) => [
              styles.sampleBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <SpeakerIcon size={18} color={theme.colors.ink} />
            <Text style={styles.sampleBtnText}>Nghe mẫu</Text>
          </Pressable>
        </View>

        <View style={styles.chartWrap}>
          <ContourChart
            reference={tone.contour}
            learner={scored?.contour ?? null}
            label={`Biểu đồ cao độ ${tone.name.toLowerCase()}`}
          />
        </View>

        <Pressable
          testID="tone-lab-mic"
          accessibilityRole="button"
          accessibilityLabel={recording ? 'Dừng ghi âm' : 'Bắt đầu ghi âm'}
          accessibilityState={{ selected: recording }}
          disabled={analyzing}
          onPress={handleToggleRec}
          style={({ pressed }) => [
            styles.micBtn,
            recording && styles.micBtnRecording,
            pressed && styles.pressedSoft,
          ]}
        >
          <Text style={styles.micBtnText}>
            {recording ? 'Dừng' : 'Ghi âm'}
          </Text>
        </Pressable>

        <Text accessibilityLiveRegion="polite" style={styles.statusText}>
          {statusText}
        </Text>

        {error ? (
          <View accessibilityRole="alert" style={styles.oops}>
            <Text style={styles.oopsText}>{error}</Text>
          </View>
        ) : null}

        {state === 'done' && result && !analyzing && target === captureTone ? (
          <View accessibilityLiveRegion="polite" style={styles.resultBox}>
            {result.durationMs < 300 ? (
              <Text style={styles.oopsText}>
                Bản ghi quá ngắn. Giữ nút lâu hơn một chút khi nói.
              </Text>
            ) : scored ? (
              <>
                <Image source={verdict === 'good' ? happy : coach} style={{ width: 60, height: 60 }} />
                <Text style={styles.resultTitle}>
                  {verdict === 'good' ? 'Rất tốt!' : verdict === 'ok' ? 'Gần đúng rồi' : 'Chưa đúng thanh'} · {scored.targetScore.score}/100
                </Text>
                <Text style={styles.resultDesc}>
                  {scored.bestMatch === target ? `Cao độ của bạn khớp nhất với ${tone.name.toLowerCase()}.`
                    : `Nghe giống ${getToneReference(scored.bestMatch).name.toLowerCase()} (“${getToneReference(scored.bestMatch).syllable}”) hơn. Mẹo: ${tone.description.toLowerCase()}.`}
                </Text>
                <Text style={styles.resultNote}>
                  Giọng của bạn ~{scored.medianHz} Hz · phân tích {scored.processingMs} ms
                </Text>
              </>
            ) : <Text style={styles.oopsText}>Chưa phân tích được giọng. Hãy thử nói lại.</Text>}
          </View>
        ) : null}
      </View>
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
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
  },
  cardGap: {
    marginTop: 14,
  },
  insetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    backgroundColor: theme.colors.zonePractice,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 13,
  },
  insetCopy: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  insetTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 23,
    lineHeight: 26,
    letterSpacing: -0.575,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 2,
    includeFontPadding: false,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  miniDetail: {
    width: 62,
    height: 53,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toneOptions: {
    gap: 8,
  },
  toneRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toneChoice: {
    flex: 1,
    minHeight: 68,
    paddingVertical: 7,
    paddingHorizontal: 2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toneChoiceActive: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
    boxShadow: `inset 0 -3px 0 ${theme.colors.accentText}`,
  },
  toneSyllable: {
    fontFamily: theme.fonts.display,
    fontSize: 30,
    lineHeight: 33,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  toneName: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 11,
    lineHeight: 13.2,
    color: theme.colors.inkMuted,
    marginTop: 2,
    includeFontPadding: false,
  },
  disabled: {
    opacity: 0.5,
  },
  pressedSoft: {
    opacity: 0.78,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 7,
  },
  cardHeaderCopy: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 23,
    lineHeight: 26,
    letterSpacing: -0.45,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  cardDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    marginTop: 4,
    includeFontPadding: false,
  },
  sampleBtn: {
    flexShrink: 0,
    minWidth: 44,
    minHeight: 45,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  sampleBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  chartWrap: {
    marginTop: 12,
  },
  micBtn: {
    alignSelf: 'center',
    width: 76,
    height: 76,
    borderRadius: 38,
    marginTop: 12,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnRecording: {
    backgroundColor: theme.colors.danger,
    boxShadow: `0 3px 0 ${theme.colors.dangerInk}`,
  },
  micBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  statusText: {
    minHeight: 24,
    marginTop: 9,
    textAlign: 'center',
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  oops: {
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: theme.colors.dangerSoft,
  },
  oopsText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  resultBox: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 11,
    backgroundColor: theme.colors.surface2,
    gap: 4,
  },
  resultTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  resultDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  resultNote: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    fontStyle: 'italic',
    includeFontPadding: false,
  },
});
