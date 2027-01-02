import { contentRevision } from '../content/source';
/**
 * Màn Thêm trên lộ trình (`/hoc/them`) và Huy hiệu & nhắc học (`/muc-tieu`).
 * Dựng theo web `apps/mfe-path/src/screens/PathInfo.tsx`, `GoalPanel.tsx`,
 * `apps/mfe-path/src/motivation/Motivation.tsx` và `apps/mfe-path/src/screens/path.css`.
 */
import { useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useUiLanguage } from '../i18n';
import { motivationMessages, pathFullMessages } from '../i18n/lesson';
import { shellMessages } from '../i18n/messages';
import { getCourse, TONES, getTone, type ToneId } from '../lesson/contentData';
import { dayKey, lessonCountLabel, useLearningState, weeklySummary } from '../lesson/learningStore';
import {
  canPickStudyReminderTime,
  canScheduleStudyReminders,
  pickStudyReminderTime,
  requestStudyReminderPermission,
  syncStudyReminders,
} from '../lesson/studyReminders';
import { ChatIcon } from '../chat/ChatIcon';
import { theme } from '../theme';
import { useRevealFocusedInput } from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
import { DetailPage } from './DetailParts';
import {
  dailyGoalOptions,
  updateDeviceSettings,
  useDeviceSettings,
} from './deviceSettings';
import type { SubRouteProps } from './index';
import { MoreBackButton, MoreIcon } from './MoreParts';

const pad2 = (n: number) => String(n).padStart(2, '0');
const clampHour = (h: number) => Math.max(7, Math.min(21, Math.floor(h)));

function startOfWeek(date: Date): Date {
  const offset = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset);
}

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

export function PathMorePage({ onBack, open }: SubRouteProps) {
  const tp = pathFullMessages.useT();
  const ts = shellMessages.useT();
  const { onboarding } = useLearningState();

  const rows = [
    { key: 'progress', route: '/tien-do', icon: 'train-flag' as const, label: tp('progressShortcut') },
    ...(!onboarding
      ? [{ key: 'placement', route: '/bat-dau', icon: 'book' as const, label: tp('pathPlacement') }]
      : []),
    { key: 'badges', route: '/muc-tieu', icon: 'sparkle' as const, label: tp('badgesShortcut') },
  ];

  return (
    <DetailPage
      zone="trail"
      eyebrow={ts('homeEyebrow')}
      title={tp('more')}
      back={tp('back')}
      onBack={onBack}
    >
      <View style={styles.sheetCard}>
        {rows.map((row, idx) => (
          <Pressable
            key={row.key}
            accessibilityRole="button"
            accessibilityLabel={row.label}
            onPress={() => open(row.route)}
            style={({ pressed }) => [
              styles.sheetRow,
              idx === rows.length - 1 && styles.sheetRowLast,
              pressed && styles.pressedSoft,
            ]}
          >
            <View style={styles.sheetRowIcon}>
              {row.icon === 'sparkle' ? (
                <MoreIcon id="sparkle" size={20} />
              ) : (
                <CuIcon id={row.icon} size={20} />
              )}
            </View>
            <Text style={styles.sheetRowLabel}>{row.label}</Text>
            <View style={styles.sheetRowArrow}>
              <CuIcon id="back" size={16} color={theme.colors.accentText} />
            </View>
          </Pressable>
        ))}
      </View>
      <Text style={styles.fine}>{tp('pathNote')}</Text>
    </DetailPage>
  );
}

interface BadgeStatusItem {
  key: string;
  name: string;
  desc: string;
  current: number;
  target: number;
  earned: boolean;
}

/** `sheet`: phần trong bảng Thêm của lộ trình, bảng ngoài đã có tiêu đề và nút Đóng như web. */
export function DailyGoalPage({ onBack, sheet }: SubRouteProps & { sheet?: boolean }) {
  const tp = pathFullMessages.useT();
  const ts = shellMessages.useT();

  if (sheet) return <>
    <MoreBackButton withArrowIcon label={tp('back')} onPress={onBack} />
    <WeekCard />
    <MotivationSection />
    <GoalPanel />
  </>;

  return (
    <DetailPage
      zone="trail"
      eyebrow={ts('homeEyebrow')}
      title={tp('badgesShortcut')}
      back={tp('back')}
      onBack={onBack}
    >
      <WeekCard />
      <MotivationSection />
      <GoalPanel expanded />
    </DetailPage>
  );
}

function WeekCard() {
  const tp = pathFullMessages.useT();
  const { xpByDay, frozenDays, freezes } = useLearningState();
  const now = new Date();
  const todayKey = dayKey(now);
  const monday = startOfWeek(now);
  const week = Array.from({ length: 7 }, (_, offset) => {
    const date = addDays(monday, offset);
    const key = dayKey(date);
    const wd = date.getDay();
    const status: 'done' | 'frozen' | 'today' | 'missed' | 'future' =
      (xpByDay[key] ?? 0) > 0
        ? 'done'
        : frozenDays.includes(key)
          ? 'frozen'
          : key === todayKey
            ? 'today'
            : key < todayKey
              ? 'missed'
              : 'future';
    return { key, wd, status };
  });

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.weekTitle}>
        {tp('weekTitle')}
      </Text>
      <View
        accessible
        accessibilityLabel={tp('freezesLabel', { n: freezes })}
        style={styles.freezePill}
      >
        <Text style={styles.freezePillText}>{tp('freezes', { n: freezes })}</Text>
      </View>
      <View style={styles.weekGrid}>
        {week.map(({ key, wd, status }) => {
          const wdLabel = tp(`wd.${wd}` as Parameters<typeof tp>[0]);
          const dayLabel = tp(`day.${status}` as Parameters<typeof tp>[0]);
          return (
            <View
              key={key}
              accessible
              accessibilityLabel={`${wdLabel} ${dayLabel}`.trim()}
              style={styles.weekCol}
            >
              <Text style={styles.wdText}>{wdLabel}</Text>
              <View
                style={[
                  styles.dayCircle,
                  status === 'done' && styles.dayDone,
                  status === 'today' && styles.dayToday,
                ]}
              >
                {status === 'done' ? (
                  <Text style={styles.dayDoneMark}>✓</Text>
                ) : status === 'frozen' ? (
                  <Text style={styles.dayFrozenMark}>❄</Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function MotivationSection() {
  const tm = motivationMessages.useT();
  const en = useUiLanguage() === 'en';
  const learning = useLearningState();
  const [badgesOpen, setBadgesOpen] = useState(false);

  const summary = useMemo(() => {
    return weeklySummary({
      activity: learning.studySecondsByDay,
      lessonsByDay: learning.lessonsByDay ?? {},
      knownAt: learning.knownAt,
      xpByDay: learning.xpByDay,
      toneStats: learning.toneStats,
      toneWeek: learning.toneWeek,
    });
  }, [
    learning.knownAt,
    learning.lessonsByDay,
    learning.studySecondsByDay,
    learning.toneStats,
    learning.toneWeek,
    learning.xpByDay,
  ]);
  const thisWeekLessons = lessonCountLabel(learning, summary.thisWeek.lessons, summary.weekStart);
  const lastWeekLessons = lessonCountLabel(learning, summary.lastWeek.lessons, dayKey(addDays(startOfWeek(new Date()), -7)));
  const incompleteLessonHistory = thisWeekLessons.startsWith('≥') || thisWeekLessons === '—' ||
    lastWeekLessons.startsWith('≥') || lastWeekLessons === '—';
  const bestToneRef = summary.bestTone
    ? getTone(summary.bestTone.tone as ToneId)
    : undefined;

  const revision = contentRevision();
  const badgeItems = useMemo<BadgeStatusItem[]>(() => {
    const longTerm = Object.values(learning.srs).filter(card => card.intervalDays >= 21).length;
    const solidTones = TONES.filter(tone => {
      const st = learning.toneStats[tone.id];
      return st && st.n >= 3 && st.sum / st.n >= 80;
    }).length;
    const contentUnits = getCourse().units.filter(unit => unit.group !== 'intro');
    const roleplayPassed = contentUnits.some(unit =>
      unit.lessons.some(lesson => lesson.roleplay && (learning.lessons[lesson.id]?.best ?? 0) >= 0.6),
    );
    const testOutPassed = Object.keys(learning.testedOut).length > 0;

    const list: BadgeStatusItem[] = [
      {
        key: 'tones80',
        name: tm('badge.tones80'),
        desc: tm('badge.tones80.desc'),
        current: Math.min(solidTones, 6),
        target: 6,
        earned: learning.badges.includes('tones80') || solidTones >= 6,
      },
      {
        key: 'cards25',
        name: tm('badge.cards25'),
        desc: tm('badge.cards25.desc'),
        current: Math.min(longTerm, 25),
        target: 25,
        earned: learning.badges.includes('cards25') || longTerm >= 25,
      },
      {
        key: 'cards100',
        name: tm('badge.cards100'),
        desc: tm('badge.cards100.desc'),
        current: Math.min(longTerm, 100),
        target: 100,
        earned: learning.badges.includes('cards100') || longTerm >= 100,
      },
      ...contentUnits.map((unit, idx) => {
        const core = unit.lessons.filter(lesson => !lesson.roleplay);
        const done = core.filter(lesson => Boolean(learning.lessons[lesson.id])).length;
        const passed = Boolean(learning.testedOut[unit.id]);
        const target = Math.max(1, core.length);
        const current = passed ? target : Math.min(done, target);
        const unitKey = `unit:${unit.id}`;
        return {
          key: unitKey,
          name: tm('badge.unit', { n: idx + 1 }),
          desc: tm('badge.unit.desc', { unit: en ? unit.titleEn : unit.title }),
          current,
          target,
          earned: learning.badges.includes(unitKey) || passed || (core.length > 0 && done >= core.length),
        };
      }),
      {
        key: 'roleplay',
        name: tm('badge.roleplay'),
        desc: tm('badge.roleplay.desc'),
        current: roleplayPassed ? 1 : 0,
        target: 1,
        earned: learning.badges.includes('roleplay') || roleplayPassed,
      },
      {
        key: 'testout',
        name: tm('badge.testout'),
        desc: tm('badge.testout.desc'),
        current: testOutPassed ? 1 : 0,
        target: 1,
        earned: learning.badges.includes('testout') || testOutPassed,
      },
    ];
    return list;
  }, [revision, en, learning.badges, learning.lessons, learning.srs, learning.testedOut, learning.toneStats, tm]);

  const got = badgeItems.filter(item => item.earned).length;

  return (
    <>
      <View style={[styles.card, styles.cardShadow, styles.summaryCard]}>
        <View>
          <Text accessibilityRole="header" style={styles.summaryTitle}>
            {tm('weekSummary')}
          </Text>
          <Text style={styles.summaryNote}>{tm('weekNote')}</Text>
        </View>
        <View style={styles.statGrid}>
          <View style={styles.statTile}>
            <Text style={styles.statLabel}>{tm('statTime')}</Text>
            <Text style={styles.statValue}>
              {summary.thisWeek.minutes} <Text style={styles.statUnit}>{tm('minutes')}</Text>
            </Text>
            {summary.hasLastWeek ? (
              <Text style={styles.statLast}>
                {tm('lastWeek', { n: `${summary.lastWeek.minutes} ${tm('minutes')}` })}
              </Text>
            ) : null}
          </View>
          <View style={styles.statTile}>
            <Text style={styles.statLabel}>{tm('statLessons')}</Text>
            <Text style={styles.statValue}>
              {thisWeekLessons} <Text style={styles.statUnit}>{tm('lessons')}</Text>
            </Text>
            {summary.hasLastWeek ? (
              <Text style={styles.statLast}>
                {tm('lastWeek', { n: `${lastWeekLessons} ${tm('lessons')}` })}
              </Text>
            ) : null}
          </View>
          <View style={styles.statTile}>
            <Text style={styles.statLabel}>{tm('statWords')}</Text>
            <Text style={styles.statValue}>
              {summary.thisWeek.words} <Text style={styles.statUnit}>{tm('words')}</Text>
            </Text>
            {summary.hasLastWeek ? (
              <Text style={styles.statLast}>
                {tm('lastWeek', { n: `${summary.lastWeek.words} ${tm('words')}` })}
              </Text>
            ) : null}
          </View>
        </View>
        {bestToneRef && summary.bestTone ? (
          <Text style={styles.bestToneText}>
            {tm('bestTone', {
              tone: en ? bestToneRef.nameEn : bestToneRef.name,
              avg: summary.bestTone.avg,
              delta: `+${summary.bestTone.delta}`,
            })}
          </Text>
        ) : null}
        {!summary.hasLastWeek ? <Text style={styles.noLastWeek}>{tm('noLastWeek')}</Text> : null}
        {incompleteLessonHistory ? <Text style={styles.summaryNote}>
          {en ? 'Earlier daily lesson counts are incomplete; only recorded completions are shown.'
            : 'Số bài theo ngày trước đây chưa đầy đủ; chỉ hiện lượt đã ghi nhận.'}
        </Text> : null}
        <Text style={styles.summaryNote}>{tm('wordsHint')}</Text>
      </View>

      <View style={[styles.accordion, styles.cardShadow]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: badgesOpen }}
          onPress={() => setBadgesOpen(open => !open)}
          style={styles.accordionSummary}
        >
          <Text style={styles.accordionTitle}>
            🏅 {tm('badges', { got, total: badgeItems.length })}
          </Text>
        </Pressable>
        {badgesOpen ? (
          <View style={styles.accordionBody}>
            <Text style={styles.summaryNote}>{tm('badgesNote')}</Text>
            <View accessibilityLabel={tm('badgesList')} style={styles.badgeList}>
              {badgeItems.map(item => (
                <View
                  key={item.key}
                  style={[styles.badgeRow, item.earned ? styles.badgeEarned : styles.badgeTodo]}
                >
                  <View style={styles.badgeTop}>
                    <Text style={styles.badgeName}>
                      {item.earned ? '🏅 ' : '○ '}
                      {item.name}
                    </Text>
                    <Text style={styles.badgeStatus}>
                      {item.earned
                        ? tm('got')
                        : tm('progress', {
                            current: item.current,
                            target: item.target,
                            left: item.target - item.current,
                          })}
                    </Text>
                  </View>
                  <Text style={styles.badgeDesc}>{item.desc}</Text>
                  {!item.earned ? (
                    <View style={styles.progressTrack}>
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${(item.current / item.target) * 100}%` },
                        ]}
                      />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </>
  );
}

function GoalPanel({ expanded = false }: { expanded?: boolean }) {
  const tp = pathFullMessages.useT();
  const en = useUiLanguage() === 'en';
  const revealFocusedInput = useRevealFocusedInput();
  const { dailyGoal, studyReminder } = useDeviceSettings();
  const [open, setOpen] = useState(expanded);
  const [time, setTime] = useState(() => {
    const minutes = studyReminder ?? 19 * 60;
    return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
  });
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const displayTime =
    studyReminder !== null
      ? `${pad2(Math.floor(studyReminder / 60))}:${pad2(studyReminder % 60)}`
      : time;

  const chooseGoal = (goal: (typeof dailyGoalOptions)[number]) => {
    setError(false);
    void updateDeviceSettings({ dailyGoal: goal })
      .then(() => syncStudyReminders())
      .catch(() => setError(true));
  };

  const turnOn = async () => {
    if (busy) return;
    setBusy(true);
    setDenied(false);
    setError(false);
    try {
      const ok = await requestStudyReminderPermission();
      if (!ok) {
        setDenied(true);
        return;
      }
      const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
      const hour = match ? clampHour(Number(match[1])) : 19;
      const minute = match ? Math.max(0, Math.min(59, Number(match[2]))) : 0;
      setTime(`${pad2(hour)}:${pad2(minute)}`);
      await updateDeviceSettings({ studyReminder: hour * 60 + minute });
      await syncStudyReminders();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    void updateDeviceSettings({ studyReminder: null })
      .then(() => syncStudyReminders())
      .catch(() => setError(true))
      .finally(() => setBusy(false));
  };

  const openTimePicker = async () => {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const currentMinutes = studyReminder ?? 19 * 60;
      const picked = await pickStudyReminderTime(
        Math.floor(currentMinutes / 60),
        currentMinutes % 60,
      );
      if (!picked) return;
      setTime(`${pad2(picked.hour)}:${pad2(picked.minute)}`);
      await updateDeviceSettings({ studyReminder: picked.hour * 60 + picked.minute });
      await syncStudyReminders();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const applyTimeText = (value: string, clampOnBlur = false) => {
    setTime(value);
    const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
    if (!match) {
      if (clampOnBlur && studyReminder !== null) {
        setTime(displayTime);
      }
      return;
    }
    const rawHour = Number(match[1]);
    const rawMinute = Number(match[2]);
    if (!Number.isFinite(rawHour) || !Number.isFinite(rawMinute)) return;
    const hour = clampHour(rawHour);
    const minute = Math.max(0, Math.min(59, rawMinute));
    const normalized = `${pad2(hour)}:${pad2(minute)}`;
    if (clampOnBlur || (rawHour === hour && rawMinute === minute)) {
      if (clampOnBlur) setTime(normalized);
      void updateDeviceSettings({ studyReminder: hour * 60 + minute })
        .then(() => syncStudyReminders())
        .catch(() => setError(true));
    }
  };

  return (
    <View style={[styles.accordion, styles.cardShadow]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(v => !v)}
        style={styles.goalSummary}
      >
        <ChatIcon name="cai-dat" size={20} color={theme.colors.ink} />
        <Text style={styles.goalSummaryText}>{tp('goalSettings')}</Text>
      </Pressable>
      {open ? (
        <View style={styles.goalBody}>
          <Text style={styles.goalLegend}>{tp('goalPick')}</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={tp('goalPick')} style={styles.goalGrid}>
            {dailyGoalOptions.map(goal => {
              const selected = dailyGoal === goal;
              return (
                <Pressable
                  key={goal}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => chooseGoal(goal)}
                  style={[styles.goalChip, selected && styles.goalChipSelected]}
                >
                  <Text style={[styles.goalChipText, selected && styles.goalChipTextSelected]}>
                    {tp('goalMinutes', { n: goal })}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {canScheduleStudyReminders ? (
            <View style={styles.reminderSection}>
              <Text style={styles.goalLegend}>{tp('reminderTitle')}</Text>
              <Text style={styles.reminderHint}>{tp('reminderHint')}</Text>
              {studyReminder !== null ? (
                <>
                  <Text style={styles.reminderOn}>{tp('reminderOn', { time: displayTime })}</Text>
                  <View style={styles.reminderTimeRow}>
                    <Text style={styles.reminderTimeLabel}>{tp('reminderTime')}</Text>
                    {canPickStudyReminderTime ? (
                      <Pressable
                        testID="reminder-time-picker"
                        accessibilityRole="button"
                        accessibilityLabel={`${tp('reminderTime')}: ${displayTime}`}
                        disabled={busy}
                        onPress={() => void openTimePicker()}
                        style={({ pressed }) => [
                          styles.timeButton,
                          busy && styles.dimmed,
                          pressed && !busy && styles.pressedSoft,
                        ]}
                      >
                        <Text style={styles.timeButtonText}>{displayTime}</Text>
                      </Pressable>
                    ) : (
                      <TextInput
                        accessibilityLabel={tp('reminderTime')}
                        value={time}
                        onChangeText={value => applyTimeText(value, false)}
                        onFocus={revealFocusedInput}
                        onBlur={() => applyTimeText(time, true)}
                        editable={!busy}
                        maxLength={5}
                        keyboardType="numbers-and-punctuation"
                        placeholder="19:00"
                        placeholderTextColor={theme.colors.inkMuted}
                        style={styles.timeInput}
                      />
                    )}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={turnOff}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      busy && styles.dimmed,
                      pressed && !busy && styles.pressedSoft,
                    ]}
                  >
                    <Text style={styles.secondaryBtnText}>{tp('reminderDisable')}</Text>
                  </Pressable>
                </>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => void turnOn()}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    busy && styles.dimmed,
                    pressed && !busy && styles.primaryBtnPressed,
                  ]}
                >
                  <Text style={styles.primaryBtnText}>{tp('reminderEnable')}</Text>
                </Pressable>
              )}
              {denied ? (
                <Text accessibilityRole="alert" style={styles.errorText}>
                  {tp('reminderDenied')}
                </Text>
              ) : null}
            </View>
          ) : null}

          {error ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {en ? 'Could not update settings.' : 'Chưa lưu được cài đặt.'}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheetCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 13,
    paddingVertical: 4,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  sheetRowLast: {
    borderBottomWidth: 0,
  },
  sheetRowIcon: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetRowLabel: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  sheetRowArrow: {
    transform: [{ rotate: '180deg' }],
  },
  fine: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    gap: 6,
  },
  cardShadow: {
    boxShadow: '0 2px 0 rgba(40, 98, 73, 0.07)',
  },
  weekTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  freezePill: {
    alignSelf: 'flex-start',
    minHeight: 25,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 16,
    backgroundColor: theme.colors.surface2,
    justifyContent: 'center',
  },
  freezePillText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    lineHeight: 15,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  weekGrid: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 4,
  },
  weekCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  wdText: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  dayCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayDone: {
    backgroundColor: theme.colors.accent,
  },
  dayToday: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: theme.colors.accent,
  },
  dayDoneMark: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  dayFrozenMark: {
    fontSize: 13,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  summaryCard: {
    gap: 10,
  },
  summaryTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 16,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  summaryNote: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
  },
  statGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  statTile: {
    flex: 1,
    minWidth: 0,
    borderRadius: 12,
    backgroundColor: theme.colors.surface2,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 2,
  },
  statLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkSoft,
  },
  statValue: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 18,
    lineHeight: 24,
    color: theme.colors.heading,
  },
  statUnit: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.heading,
  },
  statLast: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
  },
  bestToneText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  noLastWeek: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  accordion: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 16,
  },
  accordionSummary: {
    minHeight: 48,
    justifyContent: 'center',
  },
  accordionTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 16,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  accordionBody: {
    gap: 8,
    paddingBottom: 14,
  },
  badgeList: {
    gap: 8,
    paddingTop: 4,
  },
  badgeRow: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  badgeEarned: {
    backgroundColor: theme.colors.accentSoft,
  },
  badgeTodo: {
    backgroundColor: theme.colors.surface2,
  },
  badgeTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgeName: {
    flex: 1,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  badgeStatus: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  badgeDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkSoft,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    marginTop: 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: theme.colors.accent,
  },
  goalSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
  },
  goalSummaryText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  goalBody: {
    paddingTop: 4,
    paddingBottom: 16,
    gap: 12,
  },
  goalLegend: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  goalGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  goalChip: {
    flexGrow: 1,
    flexBasis: '22%',
    minWidth: 72,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  goalChipSelected: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accentSoft,
  },
  goalChipText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 18,
    color: theme.colors.ink,
  },
  goalChipTextSelected: {
    color: theme.colors.heading,
  },
  reminderSection: {
    gap: 8,
    paddingTop: 4,
  },
  reminderHint: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  reminderOn: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.heading,
  },
  reminderTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 48,
  },
  reminderTimeLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.ink,
  },
  timeButton: {
    minHeight: theme.spacing.touchMin,
    minWidth: 88,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeButtonText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.ink,
  },
  timeInput: {
    minHeight: 44,
    minWidth: 88,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
    paddingHorizontal: 12,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnPressed: {
    opacity: 0.9,
  },
  primaryBtnText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    color: theme.colors.accentInk,
  },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.ink,
  },
  errorText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  dimmed: {
    opacity: 0.5,
  },
});
