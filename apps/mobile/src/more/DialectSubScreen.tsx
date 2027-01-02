import { getSpeechPreferences, playSample, stopSample } from '../audio/playSample';
/**
 * Màn Phương ngữ (`/phuong-ngu`) — dựng theo web `DialectScreen.tsx` + `DialectCard.tsx`
 * (`apps/mfe-speech-lab/src/components/`, `packages/ui/src/cu/cu-lookup.css`)
 * và ảnh mẫu `_ref/02-phuong-ngu.png`.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getDialectEntries } from '../../../../packages/content/src/dialects/dialectMap';
import { getCourse } from '../../../../packages/content/src/source';
import { contentRevision, subscribeContent } from '../content/source';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SpeakerIcon } from '../lesson/LessonIcons';
import { addCard, useLearningState } from '../lesson/learningStore';
import { speechLabMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import {
  AppKeyboardAvoidingScrollView,
  KeyboardAwareTextInput,
} from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
import {
  foldVietnamese,
  type Dialect,
  type DialectEntry,
} from './moreData';
import { MoreBackButton, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';

const REGIONS: readonly Dialect[] = ['north', 'central', 'south'];

function meaningFor(meaning: string, lang: 'vi' | 'en'): string {
  if (lang === 'vi') return meaning;
  const m = /\(([^()]+)\)\s*$/.exec(meaning);
  return m ? m[1] : meaning;
}

export function DialectSubScreen({ onBack }: SubRouteProps) {
  const t = speechLabMessages.useT();
  const lang = useUiLanguage();
  const { srs } = useLearningState();
  // Như web: mở ở miền người học đã chọn; đã tự bấm miền khác thì giữ nguyên.
  const [mine, setMine] = useState<Dialect>('north');
  const [picked, setRegion] = useState<Dialect>();
  const region = picked ?? mine;
  useEffect(() => {
    let active = true;
    void getSpeechPreferences().then(prefs => { if (active) setMine(prefs.dialect); });
    return () => { active = false; };
  }, []);
  const [query, setQuery] = useState('');
  const [onlyDifferent, setOnlyDifferent] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const revision = useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  const dictionary = useMemo(getDialectEntries, [revision]);
  const chapters = useMemo(() => getCourse().units.filter(u => u.dialectNotes?.length), [revision]);
  const [chapterId, setChapterId] = useState('');
  const chapter = chapters.find(u => u.id === chapterId) ?? chapters[0];
  const featured = dictionary.find(e => e.id === 'd3') ?? dictionary[0];

  const entries = useMemo(() => {
    const q = foldVietnamese(query.trim());
    return dictionary.filter(
      e =>
        (!onlyDifferent ||
          new Set([e.north, e.central, e.south]).size === 3) &&
        (!q ||
          foldVietnamese(`${e.north} ${e.central} ${e.south} ${e.meaning}`).includes(q)),
    );
  }, [dictionary, query, onlyDifferent]);

  const chapterEntries = useMemo(() => {
    if (!chapter) return [];
    return (chapter.dialectNotes ?? [])
      .map(id => dictionary.find(e => e.id === id))
      .filter((e): e is DialectEntry => Boolean(e));
  }, [chapter, dictionary]);

  // Nút nghe có nhãn miền: chỉ phát bản thu đúng miền, thiếu thì báo ngay dưới từ đó, không thay bằng giọng máy.
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [audioFailed, setAudioFailed] = useState<string | null>(null);
  const audioTurn = useRef(0);
  useEffect(() => () => {
    audioTurn.current += 1;
    stopSample();
  }, []);
  const speak = async (key: string, word: string, dialect: Dialect) => {
    const turn = ++audioTurn.current;
    const current = () => audioTurn.current === turn;
    setSpeaking(key);
    setAudioFailed(null);
    await playSample(word, { dialect, pack: 'chung', onUnavailable: () => { if (current()) setAudioFailed(key); } });
    if (current()) setSpeaking(null);
  };

  const saveEntry = (e: DialectEntry) => {
    if (contentRevision() !== revision) return;
    addCard({
      itemRef: `dialect:${e.id}`,
      front: e[mine],
      back: `${t('region.north')}: ${e.north} · ${t('region.central')}: ${e.central} · ${t('region.south')}: ${e.south} — ${meaningFor(e.meaning, lang)}`,
      source: 'dialect',
    });
  };

  return (
    <AppKeyboardAvoidingScrollView
      iosPadding={false}
      testID="dialect-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <MoreZoneHeader
        zone="trail"
        eyebrow={t('dialectPageEyebrow')}
        title={t('dialectPageTitle')}
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="dialect-back"
          label={t('practiceBack')}
          onPress={onBack}
        />
      </View>

      <View style={styles.card}>
        {/* Header phụ (.inset-head) */}
        <View style={styles.insetHead}>
          <View style={styles.insetCopy}>
            <Text style={styles.eyebrow}>{t('dialectEyebrow')}</Text>
            <Text style={styles.insetTitle}>{t('dialectHero')}</Text>
            <Text style={styles.caption}>
              {t('dialectIntro')}
            </Text>
          </View>
          <View style={styles.miniDetail}>
            <CuIcon id="market-prop" width={62} height={53} />
          </View>
        </View>

        {/* Nút chọn miền (.region-tabs) */}
        <View
          accessibilityLabel={t('pickRegion')}
          style={styles.regionTabs}
        >
          {REGIONS.map(r => {
            const active = r === region;
            return (
              <Pressable
                key={r}
                testID={`dialect-region-${r}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setRegion(r)}
                style={({ pressed }) => [
                  styles.regionTab,
                  active && styles.quietPressed,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Text style={styles.quietText}>{t(`region.${r}`)}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Ví dụ nổi bật (.regional-example) */}
        {featured ? (
          <View
            accessibilityLiveRegion="polite"
            style={styles.regionalExample}
          >
            <Text style={styles.eyebrow}>
              {t('exampleTag', { region: t(`region.${region}`).toUpperCase() })}
            </Text>
            <Text style={styles.exampleWord}>{featured[region]}</Text>
            <Text style={styles.exampleLine}>
              {t('exampleLine', { region: t(`region.${region}`) })}
            </Text>
          </View>
        ) : null}

        {/* Thẻ gập "Miền khác nói thế nào?" */}
        {chapter ? (
          <View style={styles.compareBlock}>
            <Pressable
              testID="dialect-compare-toggle"
              accessibilityRole="button"
              accessibilityState={{ expanded: compareOpen }}
              onPress={() => setCompareOpen(open => !open)}
              style={styles.compareSummary}
            >
              <Text style={styles.compareSummaryText}>
                {compareOpen ? '▼' : '▶'} {t('dialectCard')}
              </Text>
            </Pressable>

            {compareOpen ? (
              <View style={styles.compareBody}>
                <Text style={styles.compareLabel}>{t('dialectChapter')}</Text>
                <View style={styles.chapterRow}>
                  {chapters.map(unit => {
                    const active = unit.id === chapter.id;
                    return (
                      <Pressable
                        key={unit.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setChapterId(unit.id)}
                        style={[
                          styles.chapterChip,
                          active && styles.quietPressed,
                        ]}
                      >
                        <Text style={styles.chapterChipText}>{lang === 'en' ? unit.titleEn : unit.title}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.compareTable}>
                  <View style={styles.tableHead}>
                    {REGIONS.map(r => (
                      <Text
                        key={r}
                        style={[
                          styles.tableHeadCell,
                          r === mine && styles.tableHeadActive,
                        ]}
                      >
                        {t(`region.${r}`).toUpperCase()}
                      </Text>
                    ))}
                  </View>
                  {chapterEntries.map(e => (
                    <View key={e.id} style={styles.tableRow}>
                      {REGIONS.map(r => (
                        <Pressable
                          key={r}
                          accessibilityRole="button"
                          accessibilityLabel={t('dialectPlay', { word: e[r], region: t(`region.${r}`) })}
                          testID={`dialect-compare-${e.id}-${r}`}
                          onPress={() => void speak(`compare:${e.id}:${r}`, e[r], r)}
                          style={({ pressed }) => [
                            styles.tableCell,
                            pressed && styles.pressedSoft,
                          ]}
                        >
                          <SpeakerIcon size={15} color={theme.colors.ink} />
                          <Text
                            style={[
                              styles.tableCellText,
                              r === mine && styles.tableCellActive,
                            ]}
                            numberOfLines={2}
                          >
                            {e[r]}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  ))}
                </View>
                {audioFailed?.startsWith('compare:') ? (
                  <View accessibilityLiveRegion="polite" style={styles.lookupNote}>
                    <Text style={styles.lookupNoteText}>{t('regionalAudioUnavailable')}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Tra cứu */}
        <Text style={styles.moreWords}>{t('moreWords')}</Text>
        <View style={styles.lookupTools}>
          <KeyboardAwareTextInput
            testID="dialect-search"
            accessibilityLabel={t('search')}
            value={query}
            onChangeText={setQuery}
            placeholder={t('searchPlaceholder')}
            placeholderTextColor={theme.colors.inkMuted}
            returnKeyType="search"
            clearButtonMode="while-editing"
            style={styles.lookupSearch}
          />
          <Pressable
            testID="dialect-only-different"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: onlyDifferent }}
            onPress={() => setOnlyDifferent(v => !v)}
            style={styles.lookupCheck}
          >
            <View
              style={[
                styles.checkbox,
                onlyDifferent && styles.checkboxChecked,
              ]}
            >
              {onlyDifferent ? <Text style={styles.checkboxMark}>✓</Text> : null}
            </View>
            <Text style={styles.lookupCheckText}>
              {t('onlyDifferent')}
            </Text>
          </Pressable>
        </View>

        <Text accessibilityLiveRegion="polite" style={styles.countCaption}>
          {t('count', { n: entries.length })}
        </Text>

        {entries.length === 0 ? (
          <View style={styles.lookupNote}>
            <Text style={styles.lookupNoteText}>
              {t('noResults')}
            </Text>
          </View>
        ) : null}

        <View style={styles.lookupList}>
          {entries.map(e => {
            const saved = Boolean(srs[`dialect:${e.id}`]);
            return (
              <View key={e.id} style={styles.lookupItem}>
                <View>
                  <Text style={styles.eyebrow}>
                    {meaningFor(e.meaning, lang)}
                    {!e.reviewed ? ` · ${t('unreviewed')}` : ''}
                  </Text>
                  <Text style={styles.itemWord}>{e[region]}</Text>
                </View>
                <View style={styles.others}>
                  {REGIONS.map(r => (
                    <Pressable
                      key={r}
                      accessibilityRole="button"
                      accessibilityState={{ selected: r === region }}
                      accessibilityLabel={`${t(`region.${r}`)} · ${e[r]}${t('listenTo')}`}
                      testID={`dialect-play-${e.id}-${r}`}
                      onPress={() => void speak(`${e.id}:${r}`, e[r], r)}
                      style={({ pressed }) => [
                        styles.otherBtn,
                        r === region && styles.quietPressed,
                        speaking === `${e.id}:${r}` && styles.speaking,
                        pressed && styles.pressedSoft,
                      ]}
                    >
                      <Text style={styles.otherBtnText}>
                        {t(`region.${r}`)} · {e[r]}
                      </Text>
                    </Pressable>
                  ))}
                  <Pressable
                    testID={`dialect-save-${e.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: saved }}
                    disabled={saved}
                    onPress={() => saveEntry(e)}
                    style={({ pressed }) => [
                      styles.otherBtn,
                      saved && styles.otherBtnDisabled,
                      pressed && !saved && styles.pressedSoft,
                    ]}
                  >
                    <Text style={styles.otherBtnText}>
                      {t(saved ? 'saved' : 'save')}
                    </Text>
                  </Pressable>
                </View>
                {audioFailed?.startsWith(`${e.id}:`) ? (
                  <View accessibilityLiveRegion="polite" style={styles.lookupNote}>
                    <Text style={styles.lookupNoteText}>{t('regionalAudioUnavailable')}</Text>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        <Text style={[styles.caption, styles.footerNote]}>
          {t('oneVoice')}
        </Text>
      </View>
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
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
  },
  insetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: theme.colors.zoneStory,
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
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  insetTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 23,
    lineHeight: 24.15,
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
  regionTabs: {
    flexDirection: 'row',
    gap: 7,
    marginBottom: 12,
  },
  regionTab: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: 'transparent',
  },
  quietPressed: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
  },
  pressedSoft: {
    opacity: 0.75,
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  regionalExample: {
    backgroundColor: theme.colors.zoneStory,
    borderRadius: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginBottom: 16,
  },
  exampleWord: {
    fontFamily: theme.fonts.display,
    fontSize: 24,
    lineHeight: 27.6,
    color: theme.colors.ink,
    marginTop: 3,
    marginBottom: 1,
    includeFontPadding: false,
  },
  exampleLine: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  compareBlock: {
    marginBottom: 16,
  },
  compareSummary: {
    minHeight: 44,
    justifyContent: 'center',
  },
  compareSummaryText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  compareBody: {
    paddingTop: 4,
    gap: 8,
  },
  compareLabel: {
    fontFamily: theme.fonts.bodySemiBold,
    fontSize: 13,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  chapterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chapterChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  chapterChipText: {
    fontFamily: theme.fonts.bodySemiBold,
    fontSize: 13,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  compareTable: {
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 12,
    overflow: 'hidden',
  },
  tableHead: {
    flexDirection: 'row',
    backgroundColor: theme.colors.sunken,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  tableHeadCell: {
    flex: 1,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 11,
    letterSpacing: 0.6,
    color: theme.colors.inkMuted,
    paddingHorizontal: 4,
    includeFontPadding: false,
  },
  tableHeadActive: {
    color: theme.colors.heading,
  },
  tableRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  tableCell: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 6,
  },
  tableCellText: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  tableCellActive: {
    fontFamily: theme.fonts.bodyExtraBold,
    color: theme.colors.heading,
  },
  moreWords: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 8,
    includeFontPadding: false,
  },
  lookupTools: {
    gap: 6,
    marginBottom: 10,
  },
  lookupSearch: {
    width: '100%',
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 13,
    backgroundColor: theme.colors.surface,
    fontFamily: theme.fonts.body,
    fontSize: 16,
    color: theme.colors.ink,
  },
  lookupCheck: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
  },
  checkboxMark: {
    color: theme.colors.accentInk,
    fontSize: 12,
    lineHeight: 13,
    fontFamily: theme.fonts.bodyBold,
  },
  lookupCheckText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  countCaption: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    marginBottom: 8,
    includeFontPadding: false,
  },
  lookupNote: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  lookupNoteText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  lookupList: {
    gap: 10,
  },
  lookupItem: {
    gap: 8,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  itemWord: {
    fontFamily: theme.fonts.display,
    fontSize: 24,
    lineHeight: 27.6,
    color: theme.colors.ink,
    marginTop: 2,
    includeFontPadding: false,
  },
  others: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  otherBtn: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: 'transparent',
  },
  otherBtnDisabled: {
    opacity: 0.5,
  },
  otherBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  speaking: { outlineWidth: 2, outlineColor: theme.colors.accent, outlineStyle: 'solid' },
  footerNote: {
    marginTop: 12,
  },
});
