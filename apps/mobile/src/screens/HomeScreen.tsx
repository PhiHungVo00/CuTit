/**
 * Màn Học — dựng lại giống `_ref/01-hoc.png` và bản web
 * (`apps/host-shell/src/screens/hoc/Home.tsx` + `apps/mfe-path/src/screens/PathHome.tsx`).
 */
import { useState, type ReactNode } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { BadgeNotice } from '../lesson/BadgeNotice';
import { dayKey, getDueCards, useLearningState } from '../lesson/learningStore';
import { pathFullMessages } from '../i18n/lesson';
import { pathMessages, shellMessages } from '../i18n/messages';
import { useUiLanguage } from '../i18n';
import { BubbleIntro } from '../shell/BubbleIntro';
import { getCourseUnits, type CourseLesson, type CourseUnit } from '../shell/courseData';
import { lessonSupported } from '../lesson/contentData';
import { theme } from '../theme';
import { useDeviceSettings, useReduceMotion } from '../more/deviceSettings';
import { CuIcon } from '../ui/CuIcon';

export type SubScreen = 'login' | 'remote' | 'record' | 'call';

export interface HomeScreenProps {
  onOpen?: (screen: SubScreen) => void;
  onOpenRoute?: (route: string) => void;
  showBubble?: boolean;
  onDismissBubble?(): void;
  onAskCuTit?: () => void;
}

const baNamImage = require('../assets/ba-nam.webp');
const maiImage = require('../assets/mai.webp');

const STOP_POSITIONS = [18, 65, 24, 67] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function GoalRing({ ratio = 0, met = false, label }: { ratio?: number; met?: boolean; label: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(ratio)));
  const r = 13;
  const circumference = 2 * Math.PI * r;
  const dash = (clamped / 100) * circumference;

  return (
    <View
      style={styles.goalRing}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: clamped }}
    >
      <Svg width={30} height={30} viewBox="0 0 32 32" style={StyleSheet.absoluteFill}>
        <Circle
          cx={16}
          cy={16}
          r={r}
          fill="none"
          stroke={theme.colors.line}
          strokeWidth={3}
        />
        {clamped > 0 && (
          <Circle
            cx={16}
            cy={16}
            r={r}
            fill="none"
            stroke={theme.colors.accentText}
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference}`}
            rotation={-90}
            origin="16, 16"
          />
        )}
      </Svg>
      <CuIcon id={met ? 'checkmark' : 'sun'} size={15} />
    </View>
  );
}

interface TrailSegmentProps {
  fromPct: number;
  xPct: number;
  toPct?: number;
  end?: boolean;
  width: number;
  height: number;
}

function TrailSegment({
  fromPct,
  xPct,
  toPct = xPct,
  end = false,
  width,
  height,
}: TrailSegmentProps) {
  if (width <= 0 || height <= 0) {
    return null;
  }
  const fx = (fromPct / 100) * width;
  const cx = (xPct / 100) * width;
  const tx = (toPct / 100) * width;

  // Cùng độ cong và điểm nối tại mép hàng như hàm Trail() trên web
  const edge = 4;
  const start =
    fromPct === xPct
      ? `M ${cx} ${height * 0.2}`
      : `M ${fx} 0 C ${(fx + cx) / 2} ${edge} ${cx} ${height * 0.09} ${cx} ${height * 0.18}`;
  const d = end
    ? `${start} L ${cx} ${height * 0.5}`
    : `${start} L ${cx} ${height * 0.82} C ${cx} ${height * 0.91} ${(cx + tx) / 2} ${height - edge} ${tx} ${height}`;

  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      <Path
        d={d}
        fill="none"
        stroke={theme.colors.mapPath}
        strokeWidth={20}
        strokeLinecap="round"
      />
      <Path
        d={d}
        fill="none"
        stroke={theme.colors.mapPathInk}
        strokeWidth={2}
        strokeDasharray="2 6"
        strokeLinecap="round"
      />
    </Svg>
  );
}

interface MeasuredTrailRowProps {
  fromPct: number;
  xPct: number;
  toPct?: number;
  end?: boolean;
  minHeight?: number;
  paddingTop?: number;
  paddingBottom?: number;
  onRowWidth?: (width: number) => void;
  children: ReactNode;
}

function MeasuredTrailRow({
  fromPct,
  xPct,
  toPct,
  end,
  minHeight = 52,
  paddingTop = 4,
  paddingBottom = 4,
  onRowWidth,
  children,
}: MeasuredTrailRowProps) {
  const [size, setSize] = useState({ width: 380, height: minHeight });

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setSize(prev =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
      onRowWidth?.(width);
    }
  };

  return (
    <View
      onLayout={handleLayout}
      style={[
        styles.trailRow,
        { minHeight, paddingTop, paddingBottom },
      ]}
    >
      <TrailSegment
        fromPct={fromPct}
        xPct={xPct}
        toPct={toPct}
        end={end}
        width={size.width}
        height={size.height}
      />
      {children}
    </View>
  );
}

function MissionKicker({ text }: { text: string }) {
  const [width, setWidth] = useState(0);
  return (
    <View style={styles.missionKickerWrap}>
      <Text
        style={styles.missionKicker}
        onLayout={event => {
          const next = Math.ceil(event.nativeEvent.layout.width);
          setWidth(prev => (prev === next ? prev : next));
        }}
      >
        {text}
      </Text>
      {width > 0 && (
        <Svg width={width} height={2} style={styles.missionKickerDash}>
          <Line
            x1={0}
            y1={1}
            x2={width}
            y2={1}
            stroke={theme.colors.missionDash}
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        </Svg>
      )}
    </View>
  );
}

export function HomeScreen({ onAskCuTit, onOpenRoute, showBubble = true, onDismissBubble }: HomeScreenProps) {
  const reduceMotion = useReduceMotion();
  const ts = shellMessages.useT();
  const tp = pathMessages.useT();
  const tpf = pathFullMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  const [pickedChapter, setChapterIndex] = useState<number>();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [bubbleVisible, setBubbleVisible] = useState(true);
  const [mapWidth, setMapWidth] = useState(380);

  const courseUnits = getCourseUnits();
  const hasUnsupportedLessons = courseUnits.some(unit =>
    unit.lessons.some(lesson => !lessonSupported(lesson.id)),
  );
  const visibleUnits = courseUnits.filter(
    unit => unit.lessons.length === 0 || unit.lessons.some(lesson => lessonSupported(lesson.id)),
  );
  const skipIntro = learning.onboarding?.skipIntro || visibleUnits.some(unit => !unit.group &&
    (learning.testedOut[unit.id] || unit.lessons.some(lesson => lessonSupported(lesson.id) && learning.lessons[lesson.id])));
  const nextChapter = visibleUnits.findIndex(unit => !(skipIntro && unit.group === 'intro') && !learning.testedOut[unit.id] &&
    unit.lessons.some(lesson => lessonSupported(lesson.id) && !learning.lessons[lesson.id]));
  const currentChapter = nextChapter < 0 ? Math.max(0, visibleUnits.length - 1) : nextChapter;
  const chapterIndex = Math.min(pickedChapter ?? currentChapter, Math.max(0, visibleUnits.length - 1));
  const chapter: CourseUnit = visibleUnits[chapterIndex] ?? courseUnits[0] ?? {
    id: '', level: 'A1', title: '', titleEn: '', hasTestOut: false, lessons: [],
  };
  const unitName = (u: CourseUnit) => (lang === 'en' ? u.titleEn : u.title);
  const lessonName = (l: CourseLesson) => (lang === 'en' ? l.titleEn : l.title);
  const chapterNo = chapterIndex + 1;
  const stops = chapter.lessons.filter(lesson => lessonSupported(lesson.id));
  const doneCount = stops.filter(lesson => Boolean(learning.lessons[lesson.id])).length;
  const firstOpenIdx = stops.findIndex(lesson => !learning.lessons[lesson.id]);
  const isCurrentChapter = chapterIndex === currentChapter;
  const activeIdx = firstOpenIdx >= 0 ? firstOpenIdx : 0;
  const isElder = chapterNo % 2 === 1;
  const castName = isElder ? 'Bà Năm' : 'Mai';
  const castSource = isElder ? baNamImage : maiImage;
  const sceneProp =
    chapterNo % 3 === 1
      ? 'village-prop'
      : chapterNo % 3 === 2
        ? 'market-prop'
        : 'river-prop';

  const positionAt = (i: number) => {
    const x = STOP_POSITIONS[i % STOP_POSITIONS.length];
    const isMission = isCurrentChapter && i === activeIdx;
    return isMission ? (x > 50 ? 84 : 16) : x;
  };

  const { dailyGoal } = useDeviceSettings();
  const todaySeconds = learning.studySecondsByDay[dayKey()] ?? 0;
  const goalMinutes = Math.floor(todaySeconds / 60);
  const goalPercent = Math.max(0, Math.min(100, Math.round((todaySeconds / (dailyGoal * 60)) * 100)));
  const goalMet = todaySeconds >= dailyGoal * 60;
  const goalLabel = tpf('goalToday', { m: goalMinutes, goal: dailyGoal });
  const dueCount = getDueCards(learning.srs).length;
  const levelLabel = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'][(learning.onboarding?.level ?? 0) - 1];
  const activeLesson: CourseLesson = stops[activeIdx];
  const dotWidth = stops.length >= 10 ? 7 : stops.length >= 7 ? 10 : 15;
  const dotGap = stops.length >= 10 ? 2 : 4;

  const notifyUnavailable = (title: string, message: string) => {
    Alert.alert(title, message, [{ text: tp('closeInfo') }]);
  };

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          showBubble && bubbleVisible && styles.contentWithBubble,
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Thẻ chào (.app-head.home-head) */}
        <View style={styles.headShadow}>
          <View style={styles.head}>
            <View style={styles.headLeft}>
              <View style={styles.eyebrowRow}>
                <View style={styles.eyebrowMark} />
                <Text style={styles.eyebrowText}>
                  {ts('homeEyebrow')}
                  {levelLabel ? ` · ${ts('homeLevel', { level: levelLabel })}` : ''}
                </Text>
              </View>
              <Text style={styles.heroTitle}>{ts('homeTitle')}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={goalLabel}
              onPress={() => onOpenRoute?.('/muc-tieu')} style={styles.goalButton}>
              <GoalRing ratio={goalPercent} met={goalMet} label={goalLabel} />
            </Pressable>
          </View>
        </View>

        {/* Huy hiệu mới (như BadgeNotice trên web) */}
        <BadgeNotice />

        {/* Tiêu đề nhóm chương (.ct-intro-title) */}
        {chapter.group === 'intro' && (
          <Text style={styles.introTitle}>{tp('introTitle')}</Text>
        )}

        {/* Thẻ chương (.world) với đáy sách 2 lớp */}
        <View style={styles.worldOuterEdge}>
          <View style={styles.worldInnerEdge}>
            <View style={styles.worldCard}>
              {/* Đầu chương (.world-hud) */}
              <View style={styles.worldHud}>
                <View style={styles.dashedInset} pointerEvents="none" />
                <View style={styles.worldHeading}>
                  <View style={styles.stickerWrap}>
                    <View style={styles.stickerShadow} />
                    <View style={styles.sticker}>
                      <CuIcon id="book" size={23} />
                    </View>
                    <View style={styles.stickerBadge}>
                      <Text style={styles.stickerBadgeText}>{pad2(chapterNo)}</Text>
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${tp('chapterPicker', { n: chapterNo, total: visibleUnits.length })}: ${unitName(chapter)}`}
                    onPress={() => setPickerOpen(true)}
                    style={styles.chapterButton}
                  >
                    <View style={styles.chapterPill}>
                      <Text style={styles.chapterPillText}>
                        {tp('chapterPicker', { n: chapterNo, total: visibleUnits.length })}
                      </Text>
                      <CuIcon
                        id="chevron-down"
                        size={12}
                        color={theme.colors.accentText}
                      />
                    </View>
                    <Text style={styles.chapterTitle} numberOfLines={2}>
                      {unitName(chapter)}
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.worldMeta}>
                  <View style={styles.metaBoxShadow}>
                    <View style={styles.metaBox}>
                      <Text style={styles.metaCount}>
                        {tp('stepsCount', { done: doneCount, total: stops.length })}
                      </Text>
                      <View style={[styles.dotsRow, { gap: dotGap }]}>
                        {stops.map(lesson => (
                          <View
                            key={lesson.id}
                            style={[
                              styles.dot,
                              { width: dotWidth },
                              Boolean(learning.lessons[lesson.id]) && styles.dotDone,
                            ]}
                          />
                        ))}
                      </View>
                    </View>
                  </View>

                  {chapter.hasTestOut && (
                    <View style={styles.metaBoxShadow}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={tp('testOut')}
                        onPress={() => onOpenRoute?.(`/kiem-tra/${chapter.id}`)}
                        style={({ pressed }) => [
                          styles.testOutBtn,
                          pressed && styles.pressedSoft,
                        ]}
                      >
                        <Text style={styles.testOutText}>{tp('testOut')}</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              </View>

              {/* Bản đồ chặng (.map.ct-map) */}
              <View style={styles.map}>
                {/* Cảnh làng quê phía sau góc phải trên */}
                <View style={styles.diorama} pointerEvents="none">
                  {chapterNo === 1 ? (
                    <CuIcon id="home-scene" width={122} height={79} />
                  ) : (
                    <CuIcon id={sceneProp} width={96} height={78} />
                  )}
                </View>

                {/* Bà Năm / Mai + nhãn tên */}
                <View style={styles.mapCast} pointerEvents="none">
                  <View style={styles.villageIsland} />
                  <Image
                    source={castSource}
                    style={styles.castImage}
                    resizeMode="contain"
                  />
                  <View style={styles.castTagShadow}>
                    <View style={styles.castTag}>
                      <Text style={styles.castTagText}>{castName}</Text>
                    </View>
                  </View>
                </View>

                {/* Bông sen góc dưới phải */}
                <View style={styles.pondCorner} pointerEvents="none">
                  <CuIcon id="lotus-prop" width={56} height={44} />
                </View>

                {/* Danh sách hàng chặng + đường đi */}
                <View
                  style={[
                    styles.mapRows,
                    isCurrentChapter && styles.mapRowsWithFirstMission,
                  ]}
                >
                  {stops.map((lesson, i) => {
                    const x = positionAt(i);
                    const from = i === 0 ? x : (positionAt(i - 1) + x) / 2;
                    const to = (x + positionAt(i + 1)) / 2;
                    const isMission = isCurrentChapter && i === activeIdx;

                    if (isMission) {
                      return (
                        <MeasuredTrailRow
                          key={lesson.id}
                          fromPct={from}
                          xPct={x}
                          toPct={to}
                          minHeight={132}
                          paddingTop={4}
                          paddingBottom={10}
                          onRowWidth={setMapWidth}
                        >
                          <View style={styles.missionShadow}>
                            <View style={styles.mission}>
                              <MissionKicker
                                text={tp('stopEyebrow', { n: pad2(i + 1), q: Math.max(activeLesson.questionCount, 1) })}
                              />
                              <Text style={styles.missionTitle}>
                                {lessonName(activeLesson)}
                              </Text>
                              <Text style={styles.missionSub}>
                                {unitName(chapter)}
                              </Text>

                              <Pressable
                                testID="start-first-lesson"
                                accessibilityRole="button"
                                accessibilityLabel={
                                  learning.lessonsDone > 0
                                    ? tp('continue')
                                    : tp('startFirst')
                                }
                                onPress={() => {
                                  onOpenRoute?.(`/bai-hoc/${activeLesson.id}`);
                                }}
                                style={styles.ctaWrap}
                              >
                                {({ pressed }) => (
                                  <View style={styles.ctaEdge}>
                                    <View
                                      style={[
                                        styles.ctaBtn,
                                        pressed && styles.ctaBtnPressed,
                                      ]}
                                    >
                                      <CuIcon id="play" size={18} />
                                      <Text style={styles.ctaText}>
                                        {learning.lessonsDone > 0
                                          ? tp('continue')
                                          : tp('startFirst')}
                                      </Text>
                                      <View style={styles.ctaArrow}>
                                        <CuIcon
                                          id="back"
                                          size={16}
                                          color={theme.colors.accentInk}
                                        />
                                      </View>
                                    </View>
                                  </View>
                                )}
                              </Pressable>
                            </View>
                          </View>
                        </MeasuredTrailRow>
                      );
                    }

                    const isRight = x > 50;
                    const xPx = (x / 100) * mapWidth;
                    const stopPositionStyle = isRight
                      ? { right: Math.max(8, mapWidth - xPx - 20) }
                      : { left: Math.max(8, xPx - 20) };

                    return (
                      <MeasuredTrailRow
                        key={lesson.id}
                        fromPct={from}
                        xPct={x}
                        toPct={to}
                        minHeight={i === 0 ? 84 : 58}
                        onRowWidth={setMapWidth}
                      >
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={lessonName(lesson)}
                          onPress={() => {
                            if (!onOpenRoute) {
                              notifyUnavailable(
                                tp('studyEarly'),
                                lang === 'en' ? `“${lessonName(lesson)}” will open once the lesson screen is ready.` : `Chặng “${lessonName(lesson)}” sẽ mở khi màn bài học sẵn sàng.`,
                              );
                              return;
                            }
                            if (learning.lessons[lesson.id] || i === activeIdx) {
                              onOpenRoute(`/bai-hoc/${lesson.id}`);
                              return;
                            }
                            Alert.alert(
                              tp('studyEarly'),
                              lang === 'en' ? `“${lessonName(lesson)}” is ahead of your current lesson.` : `Chặng “${lessonName(lesson)}” nằm sau bài bạn đang học.`,
                              [
                                { text: tp('studyLater'), style: 'cancel' },
                                {
                                  text: tp('studyAnyway'),
                                  onPress: () => onOpenRoute(`/bai-hoc/${lesson.id}`),
                                },
                              ],
                            );
                          }}
                          style={[
                            styles.stopBtn,
                            isRight && styles.stopBtnRight,
                            stopPositionStyle,
                          ]}
                        >
                          <View style={styles.pinShadow}>
                            <View style={styles.pin}>
                              <Text style={styles.pinNumber}>{i + 1}</Text>
                            </View>
                          </View>
                          <View style={styles.pinCopy}>
                            <Text
                              style={[
                                styles.pinTitle,
                                isRight && styles.textRight,
                              ]}
                              numberOfLines={2}
                            >
                              {lessonName(lesson)}
                            </Text>
                          </View>
                        </Pressable>
                      </MeasuredTrailRow>
                    );
                  })}

                  {/* Điểm cuối: Bưu thiếp chương */}
                  {(() => {
                    const lastIdx = stops.length;
                    const x = positionAt(lastIdx);
                    const from =
                      (positionAt(Math.max(0, lastIdx - 1)) + x) / 2;
                    const isRight = x > 50;
                    const xPx = (x / 100) * mapWidth;
                    const stopPositionStyle = isRight
                      ? { right: Math.max(8, mapWidth - xPx - 20) }
                      : { left: Math.max(8, xPx - 20) };

                    return (
                      <MeasuredTrailRow
                        fromPct={from}
                        xPct={x}
                        end
                        minHeight={72}
                        paddingTop={14}
                        paddingBottom={16}
                        onRowWidth={setMapWidth}
                      >
                        <View
                          style={[
                            styles.stopBtn,
                            isRight && styles.stopBtnRight,
                            stopPositionStyle,
                          ]}
                        >
                          <View style={styles.rewardPinShadow}>
                            <View style={styles.rewardPin}>
                              <CuIcon id="stamp" size={22} />
                            </View>
                          </View>
                          <View style={styles.pinCopy}>
                            <Text
                              style={[
                                styles.pinTitle,
                                isRight && styles.textRight,
                              ]}
                            >
                              {tp('rewardTitle', { n: pad2(chapterNo) })}
                            </Text>
                            <Text
                              style={[
                                styles.rewardSub,
                                isRight && styles.textRight,
                              ]}
                            >
                              {tp('rewardLocked')}
                            </Text>
                          </View>
                        </View>
                      </MeasuredTrailRow>
                    );
                  })()}
                </View>
              </View>

              {/* Thanh lối tắt cuối thẻ (.ct-shortcuts) */}
              <View style={styles.shortcuts}>
                <View style={styles.dashedInset} pointerEvents="none" />
                <View style={styles.shortcutRow}>
                  <View style={styles.metaBoxShadow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        dueCount > 0
                          ? `${tp('reviewShortcut')}, ${tpf(dueCount === 1 ? 'reviewCountOne' : 'reviewCount', { n: dueCount })}`
                          : tp('reviewShortcut')
                      }
                      onPress={() => {
                        onOpenRoute?.('/on-tap');
                      }}
                      style={({ pressed }) => [
                        styles.shortcutBtn,
                        pressed && styles.pressedSoft,
                      ]}
                    >
                      <CuIcon id="repeat" size={20} />
                      <Text style={styles.shortcutText}>{tp('reviewShortcut')}</Text>
                      {dueCount > 0 ? (
                        <View style={styles.dueBadge}>
                          <Text style={styles.dueBadgeText}>{dueCount}</Text>
                        </View>
                      ) : null}
                    </Pressable>
                  </View>
                  <View style={styles.metaBoxShadow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={tp('more')}
                      onPress={() => onOpenRoute?.('/hoc/them')}
                      style={({ pressed }) => [
                        styles.shortcutBtn,
                        pressed && styles.pressedSoft,
                      ]}
                    >
                      <CuIcon
                        id="dots"
                        size={20}
                        color={theme.colors.inkMuted}
                      />
                      <Text style={styles.shortcutText}>{tp('more')}</Text>
                    </Pressable>
                  </View>
                </View>

                {!isCurrentChapter && (
                  <View style={styles.backToCurrentWrap}>
                    <View style={styles.metaBoxShadow}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={tp('backToLesson')}
                          onPress={() => setChapterIndex(undefined)}
                        style={({ pressed }) => [
                          styles.backToCurrentBtn,
                          pressed && styles.pressedSoft,
                        ]}
                      >
                        <Text style={styles.shortcutText}>{tp('backToLesson')}</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
                {hasUnsupportedLessons ? (
                  <Text style={styles.unsupportedNote}>
                    {tpf('updateForLessons')}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Bong bóng nhắc của Bé Cu Tít */}
      {showBubble && bubbleVisible && (
        <BubbleIntro
          onClose={() => { setBubbleVisible(false); onDismissBubble?.(); }}
          onAsk={onAskCuTit}
        />
      )}

      {/* Bảng chọn chương */}
      <Modal
        visible={pickerOpen}
        transparent
        animationType={reduceMotion ? 'none' : 'fade'}
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPickerOpen(false)}
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{tp('chapters')}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={tp('closeInfo')}
                onPress={() => setPickerOpen(false)}
                style={styles.sheetClose}
              >
                <Text style={styles.sheetCloseText}>{tp('closeInfo')}</Text>
              </Pressable>
            </View>
            <ScrollView style={styles.sheetList}>
              {visibleUnits.map((unit, idx) => {
                const selected = idx === chapterIndex;
                const supportedCount = unit.lessons.filter(l => lessonSupported(l.id)).length;
                return (
                  <Pressable
                    key={unit.id}
                    accessibilityRole="button"
                    onPress={() => {
                      setChapterIndex(idx);
                      setPickerOpen(false);
                    }}
                    style={[
                      styles.sheetRow,
                      selected && styles.sheetRowSelected,
                    ]}
                  >
                    <View style={styles.sheetRowBadge}>
                      <Text style={styles.sheetRowBadgeText}>
                        {pad2(idx + 1)}
                      </Text>
                    </View>
                    <View style={styles.sheetRowBody}>
                      <Text style={styles.sheetRowTitle}>{unitName(unit)}</Text>
                      <Text style={styles.sheetRowMeta}>
                        {tp('stopsCount', { n: supportedCount })}
                        {idx === currentChapter ? ` · ${tp('currentChapter')}` : ''}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  unsupportedNote: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    marginTop: 8,
  },
  root: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 24,
  },
  contentWithBubble: {
    paddingBottom: 156,
  },
  // Thẻ chào đầu trang
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
    marginBottom: 12,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: theme.colors.zoneTrail,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  headLeft: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
  },
  eyebrowMark: {
    width: 6,
    height: 6,
    borderRadius: 2,
    backgroundColor: theme.colors.headerInk,
    transform: [{ rotate: '17deg' }],
  },
  eyebrowText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 0.7,
    color: theme.colors.headerInk,
  },
  heroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.3,
    color: theme.colors.ink,
  },
  goalButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  goalRing: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  // Tiêu đề "Nhập môn"
  introTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 18,
    lineHeight: 24,
    color: theme.colors.ink,
    marginBottom: 12,
  },
  // Thẻ chương 2 lớp đáy sách
  worldOuterEdge: {
    backgroundColor: theme.colors.bookRim,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
  },
  worldInnerEdge: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 3,
  },
  worldCard: {
    backgroundColor: theme.colors.mapPaper,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  // Đầu chương
  worldHud: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 74,
    backgroundColor: theme.colors.zoneTrail,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.bookRim,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },
  dashedInset: {
    position: 'absolute',
    top: 4,
    right: 4,
    bottom: 4,
    left: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.dashedEdge,
  },
  worldHeading: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stickerWrap: {
    width: 37,
    height: 37,
    flexShrink: 0,
    transform: [{ rotate: '-6deg' }],
  },
  stickerShadow: {
    position: 'absolute',
    left: 0,
    right: 2,
    bottom: 0,
    height: 34,
    borderRadius: 12,
    backgroundColor: theme.colors.bookLayer,
  },
  sticker: {
    width: 35,
    height: 35,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickerBadge: {
    position: 'absolute',
    right: -5,
    bottom: -5,
    minWidth: 19,
    paddingHorizontal: 2,
    borderRadius: 5,
    backgroundColor: theme.colors.bookTape,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '6deg' }],
  },
  stickerBadgeText: {
    fontFamily: theme.fonts.display,
    fontSize: 10,
    lineHeight: 13,
    color: theme.colors.ink,
  },
  chapterButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    justifyContent: 'center',
    gap: 2,
  },
  chapterPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  chapterPillText: {
    fontFamily: theme.fonts.display,
    fontSize: 11.5,
    lineHeight: 16,
    color: theme.colors.accentText,
  },
  chapterTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.3,
    color: theme.colors.ink,
  },
  worldMeta: {
    alignItems: 'flex-end',
    gap: 5,
    flexShrink: 0,
  },
  metaBoxShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.chip,
    paddingBottom: 2,
  },
  metaBox: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    borderRadius: theme.radius.chip,
    paddingHorizontal: 9,
    paddingVertical: 4,
    alignItems: 'flex-end',
  },
  metaCount: {
    fontFamily: theme.fonts.display,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.ink,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  dot: {
    height: 6,
    borderRadius: 4,
    backgroundColor: theme.colors.line,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
  },
  dotDone: {
    backgroundColor: theme.colors.accentText,
    borderColor: theme.colors.accentText,
  },
  testOutBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    borderRadius: theme.radius.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  testOutText: {
    fontFamily: theme.fonts.display,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.ink,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  // Bản đồ chặng
  map: {
    position: 'relative',
    backgroundColor: theme.colors.mapPaper,
    overflow: 'hidden',
  },
  diorama: {
    position: 'absolute',
    top: 10,
    right: 22,
    opacity: 0.72,
  },
  mapCast: {
    position: 'absolute',
    top: 6,
    right: 12,
    width: 72,
    alignItems: 'center',
  },
  villageIsland: {
    position: 'absolute',
    bottom: 16,
    left: 2,
    width: 66,
    height: 30,
    borderRadius: 16,
    backgroundColor: theme.colors.island,
    opacity: 0.85,
    transform: [{ rotate: '-9deg' }],
  },
  castImage: {
    width: 67,
    height: 76,
  },
  castTagShadow: {
    marginTop: -2,
    backgroundColor: theme.colors.castTagEdge,
    borderRadius: 11,
    paddingBottom: 2,
  },
  castTag: {
    backgroundColor: theme.colors.castTagBg,
    borderWidth: 1,
    borderColor: theme.colors.castTagBorder,
    borderRadius: 11,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  castTagText: {
    fontFamily: theme.fonts.display,
    fontSize: 11.5,
    lineHeight: 15,
    color: theme.colors.castTagInk,
  },
  pondCorner: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    opacity: 0.64,
  },
  mapRows: {
    position: 'relative',
  },
  mapRowsWithFirstMission: {
    paddingTop: 100,
  },
  trailRow: {
    position: 'relative',
    justifyContent: 'center',
  },
  // Thẻ nhiệm vụ chặng 01
  missionShadow: {
    marginLeft: 42,
    marginRight: 22,
    backgroundColor: theme.colors.missionEdge,
    borderRadius: theme.radius.lg,
    paddingBottom: 3,
  },
  mission: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.accentText,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 13,
    paddingTop: 10,
    paddingBottom: 11,
  },
  missionKickerWrap: {
    alignSelf: 'flex-start',
    paddingBottom: 2,
  },
  missionKickerDash: {
    marginTop: 2,
  },
  missionKicker: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.2,
    color: theme.colors.accentText,
  },
  missionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 24,
    lineHeight: 29,
    color: theme.colors.ink,
    marginTop: 4,
  },
  missionSub: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    marginTop: 1,
  },
  ctaWrap: {
    marginTop: 10,
  },
  ctaEdge: {
    backgroundColor: theme.colors.btnEdge,
    borderRadius: theme.radius.md,
    paddingBottom: 3,
  },
  ctaBtn: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
  },
  ctaBtnPressed: {
    transform: [{ translateY: 2 }],
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 16.5,
    lineHeight: 21,
    color: theme.colors.accentInk,
  },
  ctaArrow: {
    transform: [{ rotate: '180deg' }],
  },
  // Các chặng phụ trên bản đồ
  stopBtn: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 2,
  },
  stopBtnRight: {
    flexDirection: 'row-reverse',
  },
  pinShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: 20,
    paddingBottom: 2,
  },
  pin: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinNumber: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.inkSoft,
  },
  rewardPinShadow: {
    backgroundColor: theme.colors.rewardEdge,
    borderRadius: 20,
    paddingBottom: 2,
  },
  rewardPin: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.rewardBg,
    borderWidth: 1,
    borderColor: theme.colors.rewardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCopy: {
    maxWidth: 150,
    backgroundColor: theme.colors.mapPaper,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  pinTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 17,
    color: theme.colors.ink,
  },
  rewardSub: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
  },
  textRight: {
    textAlign: 'right',
  },
  // Lối tắt cuối thẻ
  shortcuts: {
    position: 'relative',
    backgroundColor: theme.colors.zoneTrail,
    borderTopWidth: 1,
    borderTopColor: theme.colors.bookRim,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  shortcutRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  shortcutBtn: {
    width: 118,
    minHeight: 46,
    borderRadius: theme.radius.chip,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  shortcutText: {
    fontFamily: theme.fonts.display,
    fontSize: 13,
    lineHeight: 17,
    color: theme.colors.ink,
  },
  dueBadge: {
    paddingHorizontal: 5,
    borderRadius: theme.radius.chip,
    backgroundColor: theme.colors.accent,
  },
  dueBadgeText: {
    fontFamily: theme.fonts.display,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.accentInk,
  },
  backToCurrentWrap: {
    alignSelf: 'center',
  },
  backToCurrentBtn: {
    minHeight: 40,
    borderRadius: theme.radius.chip,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Modal chọn chương
  modalBackdrop: {
    flex: 1,
    backgroundColor: theme.colors.backdrop,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '75%',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  sheetTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: theme.colors.ink,
  },
  sheetClose: {
    minHeight: 40,
    minWidth: 44,
    paddingHorizontal: 10,
    borderRadius: theme.radius.chip,
    borderWidth: 1,
    borderColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCloseText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    color: theme.colors.ink,
  },
  sheetList: {
    paddingHorizontal: 8,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  sheetRowSelected: {
    backgroundColor: theme.colors.surface2,
  },
  sheetRowBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: theme.colors.bookTape,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetRowBadgeText: {
    fontFamily: theme.fonts.display,
    fontSize: 12,
    color: theme.colors.ink,
  },
  sheetRowBody: {
    flex: 1,
    minWidth: 0,
  },
  sheetRowTitle: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 19,
    color: theme.colors.ink,
  },
  sheetRowMeta: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
  },
});
