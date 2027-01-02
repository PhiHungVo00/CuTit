import { useReduceMotion } from './deviceSettings';
import { playSample, stopSample } from '../audio/playSample';
/**
 * Màn Cách xưng hô (`/xung-ho`) — dựng theo web `HonorificMatrixScreen.tsx`
 * + `ControlPanel.tsx` + `SentencePanel.tsx` + `CuTitWisdomCard.tsx`
 * + `HonorificExplorerDrawer.tsx` (`packages/ui/src/cu/cu-know.css`)
 * và ảnh mẫu `_ref/03-xung-ho.png`.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getHonorificPairs } from '../../../../packages/content/src/honorifics/HonorificInterpreter';
import { contentRevision, subscribeContent } from '../content/source';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SpeakerIcon } from '../lesson/LessonIcons';
import { knowledgeMessages } from '../i18n/tools';
import { speechLabMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { AppKeyboardAvoidingView } from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
import {
  AGE_STEPS,
  CONTEXT_STEPS,
  HONORIFIC_LABELS,
  PARTNER_GENDERS,
  RELATIONS,
  SPEEDS,
  USER_GENDERS,
  useHonorificPlayground,
  type HonorificPreset,
} from './honorificModel';
import {
  CAST_IMAGES,
  foldVietnamese,
  type HonorificPairItem,
} from './moreData';
import { MoreBackButton, MoreIcon, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';

const WHO: (HonorificPreset & { id: 'grandma' | 'aunt' | 'friend'; label: string })[] = [
  { id: 'grandma', label: 'Bà', relation: 'kin', age: 0, ctx: 2, partner: 'female', pairId: 'h2' },
  { id: 'aunt', label: 'Cô', relation: 'kin', age: 0, ctx: 1, partner: 'female' },
  { id: 'friend', label: 'Bạn', relation: 'social', age: 2, ctx: 2, partner: 'neutral' },
];

const DRAWER_CATEGORIES = [
  { id: 'all', label: 'Tất cả' },
  { id: 'traditional', label: 'Sân đình' },
  { id: 'kin', label: 'Gia tộc' },
  { id: 'social', label: 'Xã hội' },
  { id: 'teacher_student', label: 'Thầy trò' },
  { id: 'civic', label: 'Công sở' },
] as const;

const pairSearchIndex = (pairs: readonly HonorificPairItem[]) => pairs.map(pair => ({
  pair,
  haystack: foldVietnamese(
    [
      pair.relationName,
      pair.relationNameEn ?? '',
      pair.speaker,
      pair.listener,
      pair.example,
      pair.explanation,
      pair.explanationEn ?? '',
      pair.politeParticle,
    ].join(' | '),
  ),
}));

function ChoiceGroup<T extends string | number>({
  label,
  value,
  options,
  onChange,
  columns = 3,
  align = 'center',
  hint,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (v: T) => void;
  columns?: 2 | 3;
  align?: 'center' | 'start';
  hint?: string;
}) {
  const rows: (readonly { id: T; label: string }[])[] = [];
  for (let i = 0; i < options.length; i += columns) {
    rows.push(options.slice(i, i + columns));
  }

  return (
    <View style={styles.choiceGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.choiceGrid}>
        {rows.map((row, rowIdx) => (
          <View key={rowIdx} style={styles.choiceRow}>
            {row.map(opt => {
              const active = opt.id === value;
              return (
                <Pressable
                  key={String(opt.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => onChange(opt.id)}
                  style={({ pressed }) => [
                    styles.choiceBtn,
                    align === 'start' && styles.choiceBtnStart,
                    active && styles.quietPressed,
                    pressed && styles.pressedSoft,
                  ]}
                >
                  <Text
                    style={[
                      styles.choiceBtnText,
                      align === 'start' && styles.textLeft,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
            {row.length < columns &&
              Array.from({ length: columns - row.length }).map((_, emptyIdx) => (
                <View key={`empty-${emptyIdx}`} style={styles.choiceSpacer} />
              ))}
          </View>
        ))}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function HonorificSubScreen({ onBack }: SubRouteProps) {
  const t = knowledgeMessages.useT();
  const tourScroll = useTourScroll(['honorific-table', 'honorific-people', 'honorific-example']);
  const ts = speechLabMessages.useT();
  const lang = useUiLanguage();
  const reduceMotion = useReduceMotion();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [speed, setSpeed] = useState<number>(1.0);
  const [speaking, setSpeaking] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const playTurn = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      playTurn.current++;
      stopSample();
    };
  }, []);
  const closeDrawer = () => {
    if (playingId) {
      playTurn.current++;
      stopSample();
      setPlayingId(null);
    }
    setDrawerOpen(false);
  };
  const toggleSpeak = () => {
    if (speaking) {
      playTurn.current++;
      stopSample();
      setSpeaking(false);
      return;
    }
    const turn = ++playTurn.current;
    setSpeechError(null);
    setPlayingId(null);
    setSpeaking(true);
    void playSample(result.sampleSentence, {
      baseRate: speed,
      onUnavailable: () => {
        if (mounted.current && playTurn.current === turn) {
          setSpeaking(false);
          setSpeechError(t('speech.playback'));
        }
      },
    }).finally(() => {
      if (mounted.current && playTurn.current === turn) setSpeaking(false);
    });
  };
  const togglePair = (item: HonorificPairItem) => {
    if (playingId === item.id) {
      playTurn.current++;
      stopSample();
      setPlayingId(null);
      return;
    }
    const turn = ++playTurn.current;
    setSpeaking(false);
    setPlayingId(item.id);
    void playSample(item.example, {
      onUnavailable: () => {
        if (mounted.current && playTurn.current === turn) setPlayingId(null);
      },
    }).finally(() => {
      if (mounted.current && playTurn.current === turn) setPlayingId(null);
    });
  };
  const [pairQuery, setPairQuery] = useState('');
  const [pairCategory, setPairCategory] =
    useState<(typeof DRAWER_CATEGORIES)[number]['id']>('all');

  const revision = useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  const pairs = useMemo(getHonorificPairs, [revision]);
  const searchIndex = useMemo(() => pairSearchIndex(pairs), [pairs]);
  const pg = useHonorificPlayground(WHO[0], pairs);
  const { state, result } = pg;

  const applyWho = (w: (typeof WHO)[number]) => {
    const pair = w.pairId
      ? pairs.find(p => p.id === w.pairId)
      : undefined;
    if (pair) {
      pg.applyPair(pair, w.partner);
      return;
    }
    pg.setRelation(w.relation);
    pg.setAgeStep(w.age);
    pg.setContextStep(w.ctx);
    pg.setPartnerGender(w.partner);
  };

  const activeWho = WHO.find(
    w =>
      (state.explicitPair?.id ?? null) === (w.pairId ?? null) &&
      w.relation === state.relation &&
      w.age === state.ageStep &&
      w.ctx === state.contextStep &&
      w.partner === state.partnerGender,
  );

  const castById = {
    grandma: CAST_IMAGES.elder,
    aunt: CAST_IMAGES.wave,
    friend: CAST_IMAGES.mai,
  };
  const cast = activeWho
    ? castById[activeWho.id]
    : state.ageStep === 0
    ? CAST_IMAGES.elder
    : state.ageStep === 1
    ? CAST_IMAGES.wave
    : CAST_IMAGES.mai;

  const relationName = t(`relation.${state.relation}`);
  const ageLabel = t(`age.${state.ageStep}`);
  const ageDesc = t(`age.${state.ageStep}.desc`);
  const contextStepLabel = t(`context.${state.contextStep}`);
  const contextStepDesc = t(`context.${state.contextStep}.desc`);
  const contextLabel = `${contextStepLabel} • ${ageLabel}`;

  const drawerPairs = useMemo(() => {
    const q = foldVietnamese(pairQuery.trim());
    return searchIndex.filter(
      ({ pair, haystack }) =>
        (pairCategory === 'all' ||
          pair.category === pairCategory ||
          pair.relation === pairCategory) &&
        (!q || haystack.includes(q)),
    ).map(x => x.pair);
  }, [pairQuery, pairCategory, searchIndex]);

  const selectPairFromDrawer = (pair: HonorificPairItem) => {
    if (contentRevision() !== revision) return;
    pg.applyPair(pair);
    setDrawerOpen(false);
  };

  return (
    <>
      <ScrollView
        ref={tourScroll.scrollRef}
        onScroll={tourScroll.onScroll}
        scrollEventThrottle={32}
        testID="honorific-scroll"
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <MoreZoneHeader
          zone="trail"
          eyebrow={t('matrixEyebrow')}
          title={t('matrixTitle')}
          marginBottom={12}
        />

        {/* Hàng nút quay lại + Bảng 20 cặp chuẩn */}
        <View style={styles.topRow}>
          <MoreBackButton
            testID="honorific-back"
            label={ts('practiceBack')}
            onPress={onBack}
          />
          <Pressable
            ref={tourTarget('honorific-table')}
            testID="honorific-open-drawer"
            accessibilityRole="button"
            onPress={() => setDrawerOpen(true)}
            style={({ pressed }) => [
              styles.pairsBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietText}>{t('pairsButton')}</Text>
          </Pressable>
        </View>

        {/* Thẻ 1: Tra cứu nhanh */}
        <View style={styles.card}>
          <View style={styles.insetHead}>
            <View style={styles.insetCopy}>
              <Text style={styles.eyebrow}>{t('quickLookup')}</Text>
              <Text style={styles.insetTitle}>{t('whoTitle')}</Text>
              <Text style={styles.caption}>
                {t('whoHint')}
              </Text>
            </View>
            <View style={styles.miniDetail}>
              <MoreIcon id="card-book-prop" width={62} height={53} />
            </View>
          </View>

          <View ref={tourTarget('honorific-people')} collapsable={false} accessibilityLabel={t('whoLabel')} style={styles.peopleTabs}>
            {WHO.map(w => {
              const active = activeWho?.id === w.id;
              return (
                <Pressable
                  key={w.id}
                  testID={`honorific-who-${w.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => applyWho(w)}
                  style={({ pressed }) => [
                    styles.peopleBtn,
                    active && styles.quietPressed,
                    pressed && styles.pressedSoft,
                  ]}
                >
                  <CuIcon id="user" size={20} />
                  <Text style={styles.quietText}>{t(`who.${w.id}`)}</Text>
                </Pressable>
              );
            })}
          </View>

          <View
            ref={tourTarget('honorific-example')}
            collapsable={false}
            accessibilityLiveRegion="polite"
            style={styles.lookupNote}
          >
            <Image
              source={cast}
              style={styles.noteCast}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            <View style={styles.noteCopy}>
              <Text style={styles.eyebrow}>
                {`${t('sampleTag')} · ${result.speaker.toUpperCase()} → ${result.listener.toUpperCase()}`}
              </Text>
              <Text
                style={[
                  styles.noteQuote,
                  result.sampleSentence.length > 26 && styles.noteQuoteCompact,
                ]}
              >
                “{result.sampleSentence}”
              </Text>
              <Text style={styles.noteFits}>
                {t('fits')} {contextLabel}
                {state.explicitPair !== null && !activeWho
                  ? ` · ${t('fromTable')}`
                  : ''}
              </Text>
            </View>
          </View>
        </View>

        {/* Thẻ 2: Bàn điều khiển ngữ cảnh */}
        <View style={[styles.card, styles.cardGap]}>
          <View style={styles.insetHead}>
            <View style={styles.insetCopy}>
              <Text style={styles.eyebrow}>{t('detailEyebrow')}</Text>
              <Text style={styles.insetTitle}>{t('controls')}</Text>
              <Text style={styles.caption}>
                {t('matrixIntro')}
              </Text>
            </View>
            <View style={styles.miniDetail}>
              <MoreIcon id="dial-control-prop" width={62} height={53} />
            </View>
          </View>

          <ChoiceGroup
            label={t('relationLabel')}
            value={state.relation}
            options={RELATIONS.map(r => ({
              id: r.id,
              label: t(`relation.${r.id}`),
            }))}
            onChange={pg.setRelation}
            columns={2}
            align="start"
          />

          <ChoiceGroup
            label={t('ageLabel')}
            value={state.ageStep}
            options={AGE_STEPS.map(a => ({
              id: a,
              label: t(`age.${a}`),
            }))}
            onChange={pg.setAgeStep}
            columns={2}
            hint={ageDesc}
          />

          <ChoiceGroup
            label={t('contextLabel')}
            value={state.contextStep}
            options={CONTEXT_STEPS.map(c => ({
              id: c,
              label: t(`context.${c}`),
            }))}
            onChange={pg.setContextStep}
            columns={3}
            hint={contextStepDesc}
          />

          <View style={styles.genderSection}>
            <ChoiceGroup
              label={t('me', { role: t(state.isReversed ? 'listener' : 'speaker') })}
              value={state.userGender}
              options={USER_GENDERS.map(g => ({
                id: g,
                label: t(`gender.${g}`),
              }))}
              onChange={pg.setUserGender}
              columns={2}
            />
            <ChoiceGroup
              label={t('them', { role: t(state.isReversed ? 'speaker' : 'listener') })}
              value={state.partnerGender}
              options={PARTNER_GENDERS.map(g => ({
                id: g,
                label: t(`gender.${g}`),
              }))}
              onChange={pg.setPartnerGender}
              columns={3}
            />
            <Pressable
              testID="honorific-reverse"
              accessibilityRole="button"
              accessibilityState={{ selected: state.isReversed }}
              onPress={pg.toggleReversed}
              style={({ pressed }) => [
                styles.reverseBtn,
                state.isReversed && styles.quietPressed,
                pressed && styles.pressedSoft,
              ]}
            >
              <Text style={styles.quietText}>
                {t(state.isReversed ? 'theyTalk' : 'iTalk')}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Thẻ 3: 3 thành tố ngữ pháp */}
        <View style={[styles.card, styles.cardGap]}>
          <View style={styles.sentenceHead}>
            <Text style={[styles.eyebrow, styles.sentenceEyebrow]}>
              {t('grammar').toUpperCase()}
            </Text>
            <View style={styles.pill}>
              <Text style={styles.pillText}>
                {result.speaker} → {result.listener}
              </Text>
            </View>
          </View>

          <View style={styles.chips}>
            <View style={styles.chipRow}>
              <View style={styles.chip}>
                <Text style={styles.chipLabel}>{t('firstPerson')}</Text>
                <Text style={styles.chipValue}>{result.speaker}</Text>
              </View>
              <View style={styles.chip}>
                <Text style={styles.chipLabel}>{t('secondPerson')}</Text>
                <Text style={styles.chipValue}>{result.listener}</Text>
              </View>
            </View>
            <View style={styles.chipWide}>
              <Text style={styles.chipLabel}>{t('particle')}</Text>
              <Text style={styles.chipValue}>{result.politeParticle}</Text>
            </View>
          </View>

          <Pressable
            testID="honorific-listen"
            accessibilityRole="button"
            accessibilityState={{ selected: speaking }}
            onPress={toggleSpeak}
            style={({ pressed }) => [
              styles.ctaBtn,
              pressed && styles.ctaBtnPressed,
            ]}
          >
            <SpeakerIcon size={20} color={theme.colors.accentInk} />
            <Text style={styles.ctaText}>{t(speaking ? 'speaking' : 'listenSample')}</Text>
          </Pressable>

          <View style={styles.speedRow} accessibilityLabel={t('speedGroup')}>
            <Text style={styles.speedLabel}>{t('speedLabel')}</Text>
            {SPEEDS.map(s => (
              <Pressable
                key={s}
                accessibilityRole="button"
                accessibilityState={{ selected: speed === s }}
                onPress={() => setSpeed(s)}
                style={[
                  styles.speedBtn,
                  speed === s && styles.quietPressed,
                ]}
              >
                <Text style={styles.quietText}>{s}x</Text>
              </Pressable>
            ))}
          </View>
          {speechError ? (
            <View accessibilityRole="alert" style={styles.speechErrorBox}>
              <Text style={styles.speechErrorText}>{speechError}</Text>
            </View>
          ) : null}
        </View>

        {/* Thẻ 4: Bé Cu Tít mách nước */}
        <View style={[styles.card, styles.cardGap]}>
          <View style={styles.wisdomHead}>
            <Image
              source={CAST_IMAGES.coach}
              style={styles.wisdomCast}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            <View style={styles.wisdomCopy}>
              <Text style={styles.wisdomTitle}>{t('wisdomTitle')}</Text>
              <Text style={styles.wisdomRule}>
                {t('rule')} <Text style={styles.bold}>{relationName}</Text>
              </Text>
            </View>
          </View>

          <View style={styles.quoteBox}>
            <Text style={styles.eyebrow}>{t('oldSaying').toUpperCase()}</Text>
            <Text style={styles.quoteText}>“{lang === 'en' ? (pairs.find(p => p.id === result.pairId)?.wisdomEn || result.wisdomTip) : result.wisdomTip}”</Text>
          </View>

          <Text style={styles.meaningText}>
            <Text style={styles.meaningLabel}>{t('meaning')}</Text>
            {lang === 'en' ? (pairs.find(p => p.id === result.pairId)?.explanationEn || result.explanation) : result.explanation}
          </Text>
        </View>
      </ScrollView>

      {/* Drawer Modal: Bảng 20 cặp xưng hô chuẩn */}
      <Modal
        visible={drawerOpen}
        animationType={reduceMotion ? 'none' : 'slide'}
        transparent
        onRequestClose={closeDrawer}
      >
        <View style={styles.modalBackdrop}>
          <AppKeyboardAvoidingView iosPadding={false} style={styles.drawer}>
            <View style={styles.drawerHeader}>
              <View style={styles.drawerHeaderCopy}>
                <Text style={styles.drawerTitle}>{t('drawerTitle')}</Text>
                <Text style={styles.drawerHint}>
                  {t('drawerHint')}
                </Text>
              </View>
              <Pressable
                testID="honorific-close-drawer"
                accessibilityRole="button"
                onPress={closeDrawer}
                style={styles.drawerClose}
              >
                <Text style={styles.drawerCloseText}>{t('close')}</Text>
              </Pressable>
            </View>

            <View style={styles.drawerFilters}>
              <TextInput
                testID="honorific-drawer-search"
                accessibilityLabel={t('searchPairs')}
                value={pairQuery}
                onChangeText={setPairQuery}
                placeholder={t('searchPairsPlaceholder')}
                placeholderTextColor={theme.colors.inkMuted}
                returnKeyType="search"
                style={styles.drawerSearch}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.drawerCatRow}
              >
                {DRAWER_CATEGORIES.map(c => {
                  const active = pairCategory === c.id;
                  return (
                    <Pressable
                      key={c.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setPairCategory(c.id)}
                      style={[
                        styles.drawerCatBtn,
                        active && styles.drawerCatBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.drawerCatText,
                          active && styles.drawerCatTextActive,
                        ]}
                      >
                        {c.id === 'all' ? t('all') : t(`drawer.${c.id}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <ScrollView
              contentContainerStyle={styles.drawerList}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {drawerPairs.length === 0 ? (
                <Text style={styles.drawerEmpty}>
                  {t('noPairs', { q: pairQuery })}
                </Text>
              ) : null}
              {drawerPairs.map(item => (
                <View key={item.id} style={styles.pairCard}>
                  <View style={styles.pairTop}>
                    <Text style={styles.pairName}>{lang === 'en' ? item.relationNameEn || item.relationName : item.relationName}</Text>
                    {lang !== 'en' ? (
                      <View style={styles.pairBadge}>
                        <Text style={styles.pairBadgeText}>
                          {item.ageRelationText}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.pairTerms}>
                    <View style={styles.termChip}>
                      <Text style={styles.termChipText}>
                        {t('selfTerm', { w: item.speaker })}
                      </Text>
                    </View>
                    <Text style={styles.termArrow}>→</Text>
                    <View style={styles.termChip}>
                      <Text style={styles.termChipText}>
                        {t('callTerm', { w: item.listener })}
                      </Text>
                    </View>
                    <View style={styles.termChip}>
                      <Text style={styles.termChipText}>
                        {item.politeParticle}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.pairExample}>“{item.example}”</Text>
                  <View style={styles.pairActions}>
                    <Pressable
                      testID={`honorific-play-${item.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: playingId === item.id }}
                      onPress={() => togglePair(item)}
                      style={styles.pairPlayBtn}
                    >
                      <Text style={styles.pairPlayText}>
                        {t(playingId === item.id ? 'playing' : 'playPair')}
                      </Text>
                    </Pressable>
                    <Pressable
                      testID={`honorific-apply-${item.id}`}
                      accessibilityRole="button"
                      onPress={() => selectPairFromDrawer(item)}
                      style={styles.pairApplyBtn}
                    >
                      <Text style={styles.pairApplyText}>{t('apply')}</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </ScrollView>
          </AppKeyboardAvoidingView>
        </View>
      </Modal>
    </>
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 13,
  },
  pairsBtn: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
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
    textTransform: 'uppercase',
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
  peopleTabs: {
    flexDirection: 'row',
    gap: 7,
  },
  peopleBtn: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 4,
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
  lookupNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 119,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: theme.colors.surface2,
  },
  noteCast: {
    width: 57,
    height: 60,
    flexShrink: 0,
  },
  noteCopy: {
    flex: 1,
    minWidth: 0,
  },
  noteQuote: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26.4,
    color: theme.colors.ink,
    marginTop: 3,
    marginBottom: 1,
    includeFontPadding: false,
  },
  noteQuoteCompact: {
    fontSize: 17,
    lineHeight: 21,
  },
  noteFits: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    marginTop: 2,
    includeFontPadding: false,
  },
  choiceGroup: {
    marginTop: 0,
  },
  fieldLabel: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    marginTop: 15,
    marginBottom: 7,
    includeFontPadding: false,
  },
  choiceGrid: {
    gap: 7,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 7,
  },
  choiceBtn: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceBtnStart: {
    alignItems: 'flex-start',
  },
  choiceSpacer: {
    flex: 1,
  },
  choiceBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17.5,
    color: theme.colors.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  textLeft: {
    textAlign: 'left',
  },
  hint: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    fontStyle: 'italic',
    color: theme.colors.inkSoft,
    marginTop: 6,
    minHeight: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    includeFontPadding: false,
  },
  genderSection: {
    marginTop: 16,
    paddingTop: 2,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderTopColor: theme.colors.line,
  },
  reverseBtn: {
    marginTop: 14,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sentenceHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sentenceEyebrow: {
    fontSize: 11,
  },
  pill: {
    minHeight: 25,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 11,
    lineHeight: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  chips: {
    gap: 7,
    marginTop: 12,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 7,
  },
  chip: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
  },
  chipWide: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
  },
  chipLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  chipValue: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 21.6,
    color: theme.colors.ink,
    marginTop: 2,
    includeFontPadding: false,
  },
  ctaBtn: {
    marginTop: 14,
    minHeight: 47,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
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
  speedRow: {
    marginTop: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  speedLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  speedBtn: {
    minHeight: 44,
    minWidth: 52,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wisdomHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  wisdomCast: {
    width: 60,
    height: 60,
    flexShrink: 0,
  },
  wisdomCopy: {
    flex: 1,
    minWidth: 0,
  },
  wisdomTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  wisdomRule: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    marginTop: 2,
    includeFontPadding: false,
  },
  bold: {
    fontFamily: theme.fonts.bodyExtraBold,
    color: theme.colors.inkMuted,
  },
  quoteBox: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
  },
  quoteText: {
    fontFamily: theme.fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 22,
    fontStyle: 'italic',
    color: theme.colors.ink,
    marginTop: 3,
    includeFontPadding: false,
  },
  meaningText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    marginTop: 12,
    includeFontPadding: false,
  },
  meaningLabel: {
    fontFamily: theme.fonts.bodyExtraBold,
    color: theme.colors.ink,
  },
  // Modal Drawer
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  drawer: {
    flex: 1,
    marginTop: 32,
    backgroundColor: theme.colors.canvas,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  drawerHeaderCopy: {
    flex: 1,
    minWidth: 0,
  },
  drawerTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 18,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  drawerHint: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  drawerClose: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerCloseText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  drawerFilters: {
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: theme.colors.surface2,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  drawerSearch: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    fontFamily: theme.fonts.body,
    fontSize: 16,
    color: theme.colors.ink,
  },
  drawerCatRow: {
    gap: 8,
    paddingBottom: 2,
  },
  drawerCatBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerCatBtnActive: {
    backgroundColor: theme.colors.accent,
  },
  drawerCatText: {
    fontFamily: theme.fonts.bodyMedium,
    fontSize: 14,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  drawerCatTextActive: {
    fontFamily: theme.fonts.bodyBold,
    color: theme.colors.accentInk,
  },
  drawerList: {
    padding: 16,
    gap: 12,
    paddingBottom: 28,
  },
  drawerEmpty: {
    textAlign: 'center',
    paddingVertical: 32,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.inkSoft,
  },
  pairCard: {
    gap: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    padding: 16,
  },
  pairTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pairName: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 16,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pairBadge: {
    borderRadius: 6,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pairBadgeText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.heading,
    includeFontPadding: false,
  },
  pairTerms: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: theme.colors.sunken,
    padding: 8,
  },
  termChip: {
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  termChipText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  termArrow: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.inkMuted,
  },
  pairExample: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    fontStyle: 'italic',
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  pairActions: {
    flexDirection: 'row',
    gap: 8,
  },
  pairPlayBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pairPlayText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pairApplyBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pairApplyText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  speechErrorBox: {
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: theme.colors.dangerSoft,
  },
  speechErrorText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
});
