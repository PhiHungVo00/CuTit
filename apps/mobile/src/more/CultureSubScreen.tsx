import { useReduceMotion } from './deviceSettings';
import { playSample } from '../audio/playSample';
/**
 * Màn Cẩm nang văn hóa (`/van-hoa`) — dựng theo web `CultureGuideScreen.tsx`
 * (`apps/mfe-knowledge/src/components/culture/`, `packages/ui/src/cu/cu-know.css`)
 * và ảnh mẫu `_ref/04-van-hoa.png`.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import {
  foldVietnamese,
  getCultureCards,
  searchCulture,
} from '../../../../packages/content/src/culture/culture';
import { contentRevision, subscribeContent } from '../content/source';
import {
  GatewayRequestError,
  describeGatewayError,
  request,
} from '@vietlearning/api-client';
import { CultureAskResponseSchema } from '@vietlearning/contracts/api/endpoints';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { knowledgeMessages } from '../i18n/tools';
import { pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import {
  AppKeyboardAvoidingScrollView,
  KeyboardAwareTextInput,
} from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
import { CAST_IMAGES } from './moreData';
import { MoreBackButton, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';

const ALL = '*';

type AskState =
  | { status: 'idle' }
  | { status: 'loading' }
  | {
      status: 'done';
      answer: string;
      sources: string[];
      offline: boolean;
      mock: boolean;
    }
  | { status: 'error'; message: string };

async function askCulture(question: string, lang: 'vi' | 'en', noMatch: string): Promise<AskState> {
  try {
    const r = await request('/v1/culture/ask', {
      body: { question, language: lang },
      schema: CultureAskResponseSchema,
    });
    return {
      status: 'done',
      answer: r.answer,
      sources: r.sources,
      offline: false,
      mock: r.mock,
    };
  } catch (err) {
    if (
      err instanceof GatewayRequestError &&
      (err.kind === 'offline' || err.kind === 'timeout')
    ) {
      const cards = searchCulture(question, 2, getCultureCards());
      return {
        status: 'done',
        answer: cards.length
          ? cards.map(c => `${lang === 'en' ? c.titleEn || c.title : c.title}: ${lang === 'en' ? c.contentEn || c.content : c.content}`).join('\n\n')
          : noMatch,
        sources: cards.map(c => c.id),
        offline: true,
        mock: false,
      };
    }
    return { status: 'error', message: describeGatewayError(err, lang) };
  }
}

export function CultureSubScreen({ onBack, open }: SubRouteProps) {
  const t = knowledgeMessages.useT();
  const tp = pathFullMessages.useT();
  const lang = useUiLanguage();
  const reduceMotion = useReduceMotion();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL);
  const [question, setQuestion] = useState('');
  const [askState, setAskState] = useState<AskState>({ status: 'idle' });
  const [highlight, setHighlight] = useState<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(scrollTimer.current), []);
  const cardOffsets = useRef<Record<string, number>>({});
  const listOffsetY = useRef(0);

  const revision = useSyncExternalStore(subscribeContent, contentRevision);
  const allCards = useMemo(() => getCultureCards(), [revision]);
  const cardsById = useMemo(() => new Map(allCards.map(card => [card.id, card])), [allCards]);
  const categories = useMemo(() => new Map(allCards.map(card => [card.category, card.categoryEn])), [allCards]);
  const activeCategory = categories.has(category) ? category : ALL;
  const sourceCards = askState.status === 'done'
    ? askState.sources.flatMap(id => {
        const card = cardsById.get(id);
        return card ? [card] : [];
      })
    : [];

  const cards = useMemo(() => {
    const q = foldVietnamese(query.trim());
    return allCards.filter(
      c =>
        (activeCategory === ALL || c.category === activeCategory) &&
        (!q ||
          foldVietnamese(
            `${c.title} ${c.content} ${c.category} ${c.titleEn} ${c.contentEn} ${c.categoryEn}`,
          ).includes(q)),
    );
  }, [query, activeCategory, allCards]);

  const handleAsk = async () => {
    const trimmed = question.trim();
    if (trimmed.length < 3 || askState.status === 'loading') return;
    setAskState({ status: 'loading' });
    const next = await askCulture(trimmed, lang, t('noOfflineMatch'));
    setAskState(next);
  };

  const jumpTo = (id: string) => {
    setQuery('');
    setCategory(ALL);
    setHighlight(id);
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      const y = cardOffsets.current[id];
      if (y !== undefined) {
        scrollRef.current?.scrollTo({
          y: Math.max(0, listOffsetY.current + y - 80),
          animated: !reduceMotion,
        });
      }
    }, 60);
  };

  const drawRandomCard = () => {
    const picked =
      allCards[Math.floor(Math.random() * allCards.length)];
    if (picked) jumpTo(picked.id);
  };

  const canAsk =
    askState.status !== 'loading' && question.trim().length >= 3;

  return (
    <AppKeyboardAvoidingScrollView
      iosPadding={false}
      ref={scrollRef}
      testID="culture-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <MoreZoneHeader
        zone="trail"
        eyebrow={t('cultureEyebrow')}
        title={t('cultureTitle')}
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="culture-back"
          label={tp('practiceBack')}
          onPress={onBack}
        />
      </View>

      {/* Thẻ Hỏi Bé Cu Tít (.card.route-mock) */}
      <View style={styles.heroShadow}>
        <View style={styles.heroCard}>
          <View style={styles.mockHero}>
            <View style={styles.mockHeroCopy}>
              <Text style={styles.heroEyebrow}>{t('cultureKicker')}</Text>
              <Text style={styles.heroTitle}>{t('askTitle')}</Text>
              <Text style={styles.heroDesc}>
                {t('cultureIntro')}
              </Text>
            </View>
            <View style={styles.mockArt} pointerEvents="none">
              <View style={styles.artCircle} />
              <Image
                source={CAST_IMAGES.elder}
                style={styles.artCast}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
              <View style={styles.artProp}>
                <CuIcon id="village-prop" width={54} height={44} />
              </View>
            </View>
          </View>

          <View style={styles.mockBody}>
            <KeyboardAwareTextInput
              testID="culture-question"
              accessibilityLabel={t('askLabel')}
              value={question}
              onChangeText={setQuestion}
              maxLength={300}
              multiline
              numberOfLines={2}
              placeholder={t('askPlaceholder')}
              placeholderTextColor={theme.colors.inkMuted}
              textAlignVertical="top"
              style={styles.textarea}
            />
            <View style={styles.mockActions}>
              <Pressable
                testID="culture-ask-btn"
                accessibilityRole="button"
                accessibilityState={{
                  disabled: !canAsk,
                  busy: askState.status === 'loading',
                }}
                disabled={!canAsk}
                onPress={() => void handleAsk()}
                style={({ pressed }) => [
                  styles.ctaBtn,
                  !canAsk && styles.ctaBtnDisabled,
                  pressed && canAsk && styles.ctaBtnPressed,
                ]}
              >
                <Text
                  style={[
                    styles.ctaText,
                    !canAsk && styles.ctaTextDisabled,
                  ]}
                >
                  {askState.status === 'loading' ? t('searching') : `${t('ask')} →`}
                </Text>
              </Pressable>

              <Pressable
                testID="culture-draw-btn"
                accessibilityRole="button"
                onPress={drawRandomCard}
                style={({ pressed }) => [
                  styles.quietBtn,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Text style={styles.quietText}>{t('drawCard')}</Text>
              </Pressable>
            </View>
          </View>

          {askState.status === 'done' ? (
            <View accessibilityLiveRegion="polite" style={styles.answerWrap}>
              <View style={styles.quoteBox}>
                {askState.offline ? (
                  <Text style={styles.caption}>
                    {t('offlineAnswer')}
                  </Text>
                ) : null}
                {askState.mock ? (
                  <Text style={styles.caption}>
                    {t('sampleAnswer')}
                  </Text>
                ) : null}
                <Text style={styles.answerText}>{askState.answer}</Text>
              </View>
              {sourceCards.length > 0 ? (
                <View style={styles.sourcesRow}>
                  <Text style={styles.caption}>{t('sources')}</Text>
                  {sourceCards.map(card => (
                    <Pressable
                      key={card.id}
                      accessibilityRole="button"
                      onPress={() => jumpTo(card.id)}
                      style={styles.sourceBtn}
                    >
                      <Text style={styles.sourceBtnText}>{lang === 'en' ? card.titleEn || card.title : card.title}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {askState.status === 'error' ? (
            <View accessibilityRole="alert" style={styles.answerWrap}>
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{askState.message}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </View>

      {/* Danh sách thẻ văn hóa */}
      <View
        style={styles.cardsSection}
        onLayout={e => {
          listOffsetY.current = e.nativeEvent.layout.y;
        }}
      >
        <KeyboardAwareTextInput
          testID="culture-search"
          accessibilityLabel={t('searchCards')}
          value={query}
          onChangeText={setQuery}
          placeholder={t('searchCardsPlaceholder')}
          placeholderTextColor={theme.colors.inkMuted}
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={styles.searchInput}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scroller}
        >
          {[ALL, ...categories.keys()].map(cat => {
            const active = activeCategory === cat;
            const catLabel = cat === ALL
              ? t('all')
              : lang === 'en'
                ? categories.get(cat) || cat
                : cat;
            return (
              <Pressable
                key={cat}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setCategory(cat)}
                style={({ pressed }) => [
                  styles.filterChip,
                  active && styles.quietPressed,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Text style={styles.quietText}>
                  {catLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Text accessibilityLiveRegion="polite" style={styles.cardCount}>
          {t('cardCount', { n: cards.length })}
        </Text>

        {cards.length === 0 ? (
          <View style={styles.emptyState}>
            <Image
              source={CAST_IMAGES.think}
              style={styles.emptyCast}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            <Text style={styles.emptyText}>
              {t('noCards')}
            </Text>
          </View>
        ) : null}

        <View style={styles.cardList}>
          {cards.map(c => {
            const isHit = highlight === c.id;
            return (
              <View
                key={c.id}
                onLayout={e => {
                  cardOffsets.current[c.id] = e.nativeEvent.layout.y;
                }}
                style={[styles.cultureCard, isHit && styles.cultureCardHit]}
              >
                <View style={styles.cultureCardHead}>
                  <Text style={styles.cultureCardTitle}>{lang === 'en' ? c.titleEn || c.title : c.title}</Text>
                  <View style={styles.pill}>
                    <Text style={styles.pillText}>{lang === 'en' ? c.categoryEn || c.category : c.category}</Text>
                  </View>
                </View>
                <Text style={styles.cultureCardBody}>{lang === 'en' ? c.contentEn || c.content : c.content}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void playSample(c.content)}
                  style={styles.matrixLink}
                >
                  <Text style={styles.quietText}>{lang === 'en' ? 'Listen' : 'Nghe'}</Text>
                </Pressable>
                {c.id === 'c18' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => open('/xung-ho')}
                    style={styles.matrixLink}
                  >
                    <Text style={styles.quietText}>{t('openHonorificMatrix')}</Text>
                  </Pressable>
                ) : null}
                {!c.reviewed ? (
                  <Text style={styles.draftText}>
                    {t('draft')}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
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
  heroShadow: {
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.bookLayer,
    paddingBottom: 3,
  },
  heroCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  mockHero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 137,
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: theme.colors.zoneTrail,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: theme.colors.bookRim,
  },
  mockHeroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  heroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 29,
    letterSpacing: -0.7,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 6,
    includeFontPadding: false,
  },
  heroDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  mockArt: {
    width: 92,
    height: 104,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  artCircle: {
    position: 'absolute',
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    top: 4,
  },
  artCast: {
    width: 64,
    height: 64,
    position: 'absolute',
    left: 2,
    top: 6,
  },
  artProp: {
    position: 'absolute',
    right: -4,
    bottom: 0,
  },
  mockBody: {
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  textarea: {
    width: '100%',
    minHeight: 68,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  mockActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 13,
  },
  ctaBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  ctaBtnDisabled: {
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.line,
    boxShadow: 'none',
    marginBottom: 0,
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
  ctaTextDisabled: {
    color: theme.colors.inkMuted,
  },
  quietBtn: {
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
  answerWrap: {
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  quoteBox: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 9,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    gap: 4,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  answerText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  sourcesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
    marginTop: 10,
  },
  sourceBtn: {
    minHeight: 40,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
  },
  sourceBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 13,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  errorBox: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: theme.colors.dangerSoft,
  },
  errorText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  cardsSection: {
    marginTop: 16,
  },
  searchInput: {
    width: '100%',
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    backgroundColor: theme.colors.surface,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
  },
  scroller: {
    gap: 7,
    marginTop: 12,
    paddingHorizontal: 2,
    paddingBottom: 6,
  },
  filterChip: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardCount: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    marginTop: 6,
    marginBottom: 10,
    includeFontPadding: false,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 18,
    gap: 10,
  },
  emptyCast: {
    width: 96,
    height: 96,
  },
  emptyText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  cardList: {
    gap: 10,
  },
  cultureCard: {
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  cultureCardHit: {
    borderColor: theme.colors.accentText,
    boxShadow: `0 0 0 2px ${theme.colors.surface2}`,
  },
  cultureCardHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  cultureCardTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21.25,
    color: theme.colors.ink,
    flexShrink: 1,
    includeFontPadding: false,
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
  cultureCardBody: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21.5,
    color: theme.colors.inkMuted,
    marginTop: 5,
    includeFontPadding: false,
  },
  matrixLink: {
    alignSelf: 'flex-start',
    minHeight: 44,
    marginTop: 9,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
  },
  draftText: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    fontStyle: 'italic',
    color: theme.colors.inkMuted,
    marginTop: 6,
    includeFontPadding: false,
  },
});
