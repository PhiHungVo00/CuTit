import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { dayKey } from '../friends/friendsApi';

/** Cờ theo máy, cùng nghĩa với `welcomeFlag.ts` và `CuTitBubble.tsx` của web. */
export const WELCOME_KEY = 'cutit_rn_welcome_seen';
const TOUR_KEY = 'cutit_rn_tour_seen';
const BUBBLE_KEY = 'cutit_rn_bubble_seen';
const REMINDER_KEY = 'cutit_rn_bubble_day';

export type HomeBubble = 'intro' | 'reminder';
interface Flags { welcome: boolean; tour: boolean; bubble: boolean; reminderDay: string | null }

const save = (key: string, value: string) => { void AsyncStorage.setItem(key, value).catch(() => undefined); };

async function readFlags(): Promise<Flags> {
  try {
    const [welcome, tour, bubble, reminderDay] = await Promise.all(
      [WELCOME_KEY, TOUR_KEY, BUBBLE_KEY, REMINDER_KEY].map(key => AsyncStorage.getItem(key)));
    // Bản trước chỉ có cờ màn chào: đã qua màn chào là đã qua hướng dẫn và bong bóng giới thiệu.
    const old = Boolean(welcome) && tour === null;
    return { welcome: Boolean(welcome), tour: old || tour === '1', bubble: old || Boolean(bubble), reminderDay };
  } catch {
    // Không đọc được thì coi như đã thấy, đừng hiện lại mỗi lần mở.
    return { welcome: true, tour: true, bubble: true, reminderDay: dayKey() };
  }
}

/**
 * Thứ tự lần mở đầu như web: màn chào, rồi hướng dẫn, rồi mới tới bong bóng Cu Tít.
 * Từ lần mở sau, bong bóng chỉ nhắc một lần mỗi ngày.
 */
export function useHomeIntro({ ready, hasProgress, onHome }: { ready: boolean; hasProgress: boolean; onHome: boolean }) {
  const [flags, setFlags] = useState<Flags>();
  const [intro, setIntro] = useState<'welcome' | 'tour' | 'replay' | null>();
  const [step, setStep] = useState(0);
  const [bubble, setBubble] = useState<HomeBubble | null>(null);
  const showedIntro = useRef(false);

  useEffect(() => {
    let active = true;
    void readFlags().then(value => { if (active) setFlags(value); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!ready || !flags || !onHome || intro !== undefined) return;
    setIntro(hasProgress ? null : !flags.welcome ? 'welcome' : flags.tour ? null : 'tour');
  }, [flags, hasProgress, intro, onHome, ready]);

  const markWelcome = useCallback(() => {
    // Ghi "0" để phân biệt với bản trước: đã qua màn chào mà chưa xem hướng dẫn thì lần sau mới hiện.
    if (!flags?.tour) save(TOUR_KEY, '0');
    save(WELCOME_KEY, '1');
    setFlags(value => value && { ...value, welcome: true });
  }, [flags?.tour]);

  const showTour = useCallback((next: 'tour' | 'replay') => {
    save(WELCOME_KEY, '1');
    setStep(0);
    setIntro(next);
  }, []);

  const replayTour = useCallback(() => showTour('replay'), [showTour]);

  const finishTour = useCallback(() => setIntro(null), []);

  // Mở hướng dẫn là tính đã xem, như web.
  const touring = intro === 'tour' || intro === 'replay';
  useEffect(() => {
    if (!touring) return;
    save(TOUR_KEY, '1');
    setFlags(value => value && { ...value, welcome: true, tour: true });
  }, [touring]);

  // Tiến độ của tài khoản về tới thì người học không còn là khách mới.
  useEffect(() => {
    if ((intro !== 'welcome' && intro !== 'tour') || !hasProgress) return;
    markWelcome();
    setIntro(null);
  }, [hasProgress, intro, markWelcome]);

  useEffect(() => {
    if (!flags || !onHome || intro !== null) {
      setBubble(null);
      return;
    }
    const today = dayKey();
    if (!flags.bubble) {
      showedIntro.current = true;
      setBubble('intro');
    } else if (!showedIntro.current && flags.reminderDay !== today) {
      save(REMINDER_KEY, today);
      setFlags({ ...flags, reminderDay: today });
      setBubble('reminder');
    }
  }, [flags, intro, onHome]);

  return {
    welcome: intro === 'welcome' && onHome,
    tour: touring && onHome ? step : undefined,
    bubble,
    setTour: setStep,
    startTour: () => showTour('tour'),
    replayTour,
    leaveWelcome: () => {
      markWelcome();
      setIntro(null);
    },
    finishTour,
    closeBubble: () => {
      if (bubble === 'intro') {
        save(BUBBLE_KEY, '1');
        setFlags(value => value && { ...value, bubble: true });
      }
      setBubble(null);
    },
  };
}
