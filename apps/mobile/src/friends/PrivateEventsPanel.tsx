/**
 * Sự kiện nhóm riêng — chuyển từ `apps/mfe-learner/src/friends/PrivateEventsPanel.tsx`
 * với đúng mã màu CSS từ `packages/ui/src/cu/cu-base.css` và `cu-social.css`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { request } from '@vietlearning/api-client';
import {
  LearnerEventSchema,
  LearnerEventsSchema,
  type EventAction,
  type LearnerEvent,
} from '@vietlearning/contracts/api/private-event';
import { privateEventsMessages } from '../i18n/social';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { EventBoard } from './EventBoard';
import { EventStandings } from './EventStandings';
import { VocabularyQuiz } from './VocabularyQuiz';

const path = '/v1/private-events';

/** Đường kẻ đứt 1px màu `--book-rim` (#c4ccb7) khớp `1px dashed var(--book-rim)` trên web. */
function DashedRule() {
  return (
    <Svg width="100%" height={1} accessible={false}>
      <Line
        x1="0"
        y1="0.5"
        x2="100%"
        y2="0.5"
        stroke={theme.colors.bookRim}
        strokeWidth={1}
        strokeDasharray="4 4"
      />
    </Svg>
  );
}

/** Icon `cu-card-book-prop` lấy nguyên path từ `packages/ui/src/cu/sprite.ts`. */
function CardBookProp() {
  return (
    <Svg width={36} height={30} viewBox="0 0 100 82">
      <Path
        d="M20 14h58q6 0 6 6v45q0 6-6 6H20q-5 0-5-6V20q0-6 5-6z"
        fill="#dfd4eb"
        stroke="#68545f"
        strokeWidth={2.5}
      />
      <Path
        d="M25 16v53M36 56h33M36 60h23"
        fill="none"
        stroke="#9a87a9"
        strokeWidth={2}
      />
      <Path
        d="M42 31H69v16H42z"
        fill="#fff6db"
        stroke="#68545f"
        strokeWidth={2}
      />
      <Path
        d="M15 25h8m-8 10h8m-8 10h8m-8 10h8"
        stroke="#68545f"
        strokeWidth={2.5}
        fill="none"
      />
    </Svg>
  );
}

function EventSchedule({
  startsAt,
  endsAt,
}: Pick<LearnerEvent, 'startsAt' | 'endsAt'>) {
  const t = privateEventsMessages.useT();
  const locale = useUiLanguage() === 'vi' ? 'vi-VN' : 'en-US';
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const day = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: start.getFullYear() !== end.getFullYear() ? 'numeric' : undefined,
  });
  const clock = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const firstDay = day.format(start).replace(/-/g, '/');
  const lastDay = day.format(end).replace(/-/g, '/');
  const startText = `${firstDay} · ${clock.format(start)}`;
  const endText = `${lastDay !== firstDay ? `${lastDay} · ` : ''}${clock.format(end)}`;

  return (
    <Text
      accessibilityLabel={`${t('begin')} ${startText}, ${t('end')} ${endText}`}
      style={styles.schedule}
    >
      {`${startText} → ${endText}`}
    </Text>
  );
}

function nextBoundary(events: LearnerEvent[], after: number) {
  return Math.min(
    ...events
      .flatMap(e => [
        Date.parse(e.startsAt),
        Date.parse(e.endsAt),
        Date.parse(e.endsAt) + 86_400_000,
      ])
      .filter(at => at > after),
  );
}

export interface PrivateEventsPanelProps {
  sharingEnabled?: boolean;
}

export function PrivateEventsPanel({
  sharingEnabled = false,
}: PrivateEventsPanelProps) {
  const t = privateEventsMessages.useT();
  const [events, setEvents] = useState<LearnerEvent[]>([]);
  const [consent, setConsent] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const eventsRef = useRef<LearnerEvent[]>([]);
  eventsRef.current = events;
  const pending = useRef<{
    controller: AbortController;
    startedAt: number;
    reread: boolean;
  } | null>(null);

  const load = useCallback(async (id?: string, body?: EventAction) => {
    if (pending.current) {
      // Gộp các lần hẹn giờ/hiện lại trang thành một GET. Không bao giờ xếp lại thao tác ghi.
      if (!body) pending.current.reread = true;
      return;
    }
    const task = {
      controller: new AbortController(),
      startedAt: Date.now(),
      reread: false,
    };
    pending.current = task;
    const { signal } = task.controller;
    function fresh(rows: LearnerEvent[]) {
      if (signal.aborted || AppState.currentState !== 'active') return false;
      // Có thể đã qua mốc ngay lần tải đầu hoặc trong 200 ms trước khi bộ hẹn giờ chạy.
      if (nextBoundary(rows, task.startedAt) <= Date.now()) {
        task.reread = true;
      }
      return !task.reread;
    }
    setBusy(true);
    setFailed(false);
    setConfirm('');
    try {
      if (id && body) {
        const next = await request(`${path}/${id}`, {
          signal,
          body,
          schema: LearnerEventSchema,
        });
        if (fresh(eventsRef.current)) {
          setEvents(all => all.map(e => (e.id === id ? next : e)));
        }
      } else {
        const response = await request(path, {
          signal,
          schema: LearnerEventsSchema,
        });
        if (fresh(response.events)) setEvents(response.events);
      }
    } catch (err) {
      if (signal.aborted) return;
      const { status } = (err ?? {}) as { status?: number };
      if (status === 401 || status === 403 || status === 404) {
        task.reread = false;
        setConsent('');
        setEvents([]);
      } else {
        setFailed(true);
        setEvents(all => all.filter(e => e.state !== 'finalized'));
      }
    } finally {
      if (pending.current === task) {
        pending.current = null;
        if (task.reread) void load();
        else setBusy(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const appSub = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        setEvents(all => all.filter(e => e.state !== 'finalized'));
      } else {
        void load();
      }
    });
    return () => {
      appSub.remove();
      pending.current?.controller.abort();
      pending.current = null;
    };
  }, [load]);

  useEffect(() => {
    const now = Date.now();
    const next = nextBoundary(events, now);
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => {
      setEvents(all =>
        all.filter(e => Date.parse(e.endsAt) + 86_400_000 > Date.now()),
      );
      // Nếu đã có GET sau mốc thì không xếp thêm một lần đọc cho cùng mốc đó.
      if (!pending.current || pending.current.startedAt < next) void load();
      // Đồng hồ thiết bị có thể lệch nhiều năm. Timer vượt 2^31 ms sẽ chạy lặp tức thì.
    }, Math.min(next - now + 200, 86_400_000));
    return () => clearTimeout(timer);
  }, [events, load]);

  // Chỉ khi bảng điểm đang hiển thị: rút điểm, đổi quyền hay tắt cổng không chờ đến hết 24 giờ.
  // Không thăm dò màn hình ẩn hoặc lúc đang làm bài; không thử lại thao tác ghi.
  useEffect(() => {
    if (!events.some(e => e.state === 'finalized')) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active' && !pending.current) void load();
    }, 30_000);
    return () => clearInterval(timer);
  }, [events, load]);

  if (!failed && !events.length) return null;

  return (
    <View
      style={styles.notebook}
      accessibilityLabel={t('group')}
      accessibilityState={{ busy }}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>{t('vocabulary').toUpperCase()}</Text>
          <Text accessibilityRole="header" style={styles.heading}>
            {t('group')}
          </Text>
        </View>
        <View style={styles.sticker} accessible={false}>
          <CardBookProp />
        </View>
      </View>
      <DashedRule />

      <View style={styles.content}>
        <Text style={styles.rules}>{t('rules')}</Text>
        {failed ? (
          <View accessibilityRole="alert" style={styles.errorBox}>
            <Text style={styles.errorText}>{t('error')}</Text>
          </View>
        ) : null}

        {events.map(e => (
          <View key={e.id} style={styles.page}>
            <DashedRule />
            <View>
              <Text accessibilityRole="header" style={styles.title}>
                {e.title}
              </Text>
              <EventSchedule startsAt={e.startsAt} endsAt={e.endsAt} />
            </View>

            {e.state === 'invited' ? (
              <>
                <Pressable
                  testID={`event-consent-${e.id}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: consent === e.id, disabled: busy }}
                  disabled={busy}
                  onPress={() => setConsent(consent === e.id ? '' : e.id)}
                  style={styles.checkpref}
                >
                  <View
                    style={[
                      styles.checkbox,
                      consent === e.id && styles.checkboxOn,
                    ]}
                  >
                    {consent === e.id ? (
                      <Text style={styles.checkMark}>✓</Text>
                    ) : null}
                  </View>
                  <Text style={styles.checkLabel}>{t('consent')}</Text>
                </Pressable>
                <Pressable
                  testID={`event-join-${e.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy || consent !== e.id }}
                  disabled={busy || consent !== e.id}
                  onPress={() =>
                    void load(e.id, { action: 'join', consent: true })
                  }
                  style={({ pressed }) => [
                    styles.ctaBlock,
                    (busy || consent !== e.id) && styles.ctaDisabled,
                    pressed && !busy && consent === e.id && styles.ctaPressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.ctaText,
                      (busy || consent !== e.id) && styles.ctaTextDisabled,
                    ]}
                  >
                    {t('join')}
                  </Text>
                </Pressable>
              </>
            ) : null}

            {e.state === 'play' ? (
              <VocabularyQuiz
                round={e}
                busy={busy}
                submit={answers =>
                  void load(e.id, { action: 'submit', answers })
                }
              />
            ) : null}

            {e.state === 'waiting' ||
            e.state === 'submitted' ||
            e.state === 'withdrawn' ? (
              <View accessibilityLiveRegion="polite" style={styles.statusBox}>
                <Text style={styles.statusText}>{t(e.state)}</Text>
              </View>
            ) : null}

            {e.state === 'finalized' ? (
              sharingEnabled ? (
                <EventBoard id={e.id} />
              ) : (
                <View>
                  <EventStandings rows={e.standings} />
                </View>
              )
            ) : null}

            {e.state !== 'invited' && e.state !== 'withdrawn' ? (
              confirm === e.id ? (
                <View style={styles.confirmRow}>
                  <Pressable
                    testID={`event-confirm-withdraw-${e.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: busy }}
                    disabled={busy}
                    onPress={() => void load(e.id, { action: 'withdraw' })}
                    style={({ pressed }) => [
                      styles.quietBtn,
                      busy && styles.disabled,
                      pressed && !busy && styles.pressedSoft,
                    ]}
                  >
                    <Text style={styles.quietBtnText}>{t('confirm')}</Text>
                  </Pressable>
                  <Pressable
                    testID={`event-cancel-withdraw-${e.id}`}
                    accessibilityRole="button"
                    onPress={() => setConfirm('')}
                    style={({ pressed }) => [
                      styles.quietBtn,
                      pressed && styles.pressedSoft,
                    ]}
                  >
                    <Text style={styles.quietBtnText}>{t('cancel')}</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  testID={`event-leave-${e.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy }}
                  disabled={busy}
                  onPress={() => setConfirm(e.id)}
                  style={({ pressed }) => [
                    styles.leaveBtn,
                    busy && styles.disabled,
                    pressed && !busy && styles.pressedSoft,
                  ]}
                >
                  <Text style={styles.quietBtnText}>{t('leave')}</Text>
                </Pressable>
              )
            ) : null}
          </View>
        ))}

        <DashedRule />
        <View style={styles.footer}>
          <Pressable
            testID="events-refresh-btn"
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => void load()}
            style={({ pressed }) => [
              styles.quietBtn,
              busy && styles.disabled,
              pressed && !busy && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>{t('update')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // .card.route-mock + styles.notebook
  notebook: {
    backgroundColor: theme.colors.mapPaper,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    borderRadius: theme.radius.lg,
    boxShadow: `0 3px 0 ${theme.colors.bookLayer}`,
    overflow: 'hidden',
  },
  // .mock-hero + styles.header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: theme.colors.zonePassport,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1.08,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  heading: {
    fontFamily: theme.fonts.display,
    fontSize: 26,
    lineHeight: 32.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  // styles.sticker: --violet (#f3eff8), --card (#fffefd), --book-rim (#c4ccb7)
  sticker: {
    width: 48,
    height: 48,
    flexShrink: 0,
    padding: 4,
    borderWidth: 2,
    borderColor: theme.colors.surface,
    borderRadius: 12,
    backgroundColor: '#f3eff8',
    boxShadow: `0 2px 0 ${theme.colors.bookRim}`,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '7deg' }],
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 12,
  },
  page: {
    gap: 12,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  rules: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  schedule: {
    marginTop: 4,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  statusBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  statusText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  errorBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  errorText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  checkpref: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 47,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxOn: {
    borderColor: theme.colors.accentText,
    backgroundColor: theme.colors.accentText,
  },
  checkMark: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 15,
    color: theme.colors.surface,
    includeFontPadding: false,
  },
  checkLabel: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  ctaBlock: {
    width: '100%',
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaDisabled: {
    backgroundColor: theme.colors.line,
    borderColor: theme.colors.line,
    boxShadow: 'none',
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  ctaTextDisabled: {
    color: theme.colors.inkMuted,
  },
  leaveBtn: {
    minWidth: 44,
    minHeight: 44,
    alignSelf: 'flex-start',
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
    paddingHorizontal: 11,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  quietBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 11,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 15.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  disabled: {
    opacity: 0.6,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});

export default PrivateEventsPanel;
