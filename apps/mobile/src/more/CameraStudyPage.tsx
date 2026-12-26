import { request } from '@vietlearning/api-client';
import { VisionLabelRequestSchema, VisionLabelResponseSchema } from '@vietlearning/contracts/api/endpoints';
import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { playSample } from '../audio/playSample';
import { pickStudyPhoto, studyPhotoMessages } from '../chat/studyPhoto';
import { addCard, useLearningState } from '../lesson/learningStore';
import { DetailPage, DetailText } from './DetailParts';
import { PrimaryButton, QuietButton, SettingPaper } from './WebControls';

type Label = { vi: string; en: string };

export function CameraStudyPage({ onBack }: { onBack(): void }) {
  const t = studyPhotoMessages.useT();
  const learning = useLearningState();
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [preview, setPreview] = useState<string>();
  const [result, setResult] = useState<{ items: Label[]; mock: boolean }>();

  useEffect(() => () => active.current?.abort(), []);

  async function analyze(camera: boolean) {
    if (active.current) return;
    const task = new AbortController();
    active.current = task;
    setBusy(true);
    setError(false);
    try {
      const image = await pickStudyPhoto(camera, task.signal);
      if (!image) return;
      setPreview(image.uri);
      setResult(undefined);
      const body = VisionLabelRequestSchema.parse({ imageBase64: image.base64 });
      const response = await request('/v1/vision/label', {
        method: 'POST', body, schema: VisionLabelResponseSchema, signal: task.signal,
      });
      if (!task.signal.aborted) setResult(response);
    } catch {
      if (!task.signal.aborted) setError(true);
    } finally {
      active.current = null;
      if (!task.signal.aborted) setBusy(false);
    }
  }

  return (
    <DetailPage zone="trail" title={t('title')} onBack={onBack}>
      <SettingPaper>
        {preview && <Image source={{ uri: preview }} accessibilityLabel={t('title')}
          style={styles.preview} resizeMode="contain" />}
        <PrimaryButton fullWidth label={busy ? t('busy') : t('camera')} disabled={busy} onPress={() => void analyze(true)} />
        <QuietButton fullWidth label={t('gallery')} disabled={busy} onPress={() => void analyze(false)} />
        {error && <DetailText>{t('error')}</DetailText>}
      </SettingPaper>
      {result && <SettingPaper>
        {result.mock && <DetailText>{t('mock')}</DetailText>}
        {!result.items.length && <DetailText>{t('empty')}</DetailText>}
        {result.items.map(({ vi, en }, index) => {
          const itemRef = `vision:${vi.toLowerCase()}`;
          const saved = Boolean(learning.srs[itemRef]);
          return <View key={`${itemRef}:${index}`} style={styles.row}>
            <DetailText title>{vi}</DetailText>
            <DetailText>{en}</DetailText>
            <View style={styles.actions}>
              <QuietButton label={t('listen')} onPress={() => void playSample(vi).catch(() => undefined)} />
              <QuietButton label={t(saved ? 'saved' : 'save')} disabled={saved}
                onPress={() => addCard({ itemRef, front: vi, back: en, source: 'vision' })} />
            </View>
          </View>;
        })}
      </SettingPaper>}
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', aspectRatio: 4 / 3 },
  row: { gap: 8, paddingVertical: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
