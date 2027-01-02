import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { dayKey } from '../friends/friendsApi';
import { claimFirstGuidance } from './tourFlags';

const REMINDER_KEY = 'cutit_rn_bubble_day';

export type HomeBubble = 'intro' | 'reminder';
type Intro = 'welcome' | 'tour' | 'replay';

export function useHomeIntro({ ready, hasProgress, onHome, routeKey = '/' }: {
  ready: boolean; hasProgress: boolean; onHome: boolean; routeKey?: string;
}) {
  const [firstOpen, setFirstOpen] = useState<boolean>();
  const [entryRoute, setEntryRoute] = useState<string>();
  const [intro, setIntro] = useState<Intro | null>();
  const [step, setStep] = useState(0);
  const [bubble, setBubble] = useState<HomeBubble | null>(null);
  const [offerBubbleIntro, setOfferBubbleIntro] = useState(false);
  const firstOpenRead = useRef<Promise<boolean> | undefined>(undefined);
  const showedIntro = useRef(false);

  useEffect(() => {
    let active = true;
    firstOpenRead.current ??= claimFirstGuidance();
    void firstOpenRead.current.then(value => { if (active) setFirstOpen(value); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!ready || firstOpen === undefined || intro !== undefined) return;
    const automatic = firstOpen && !hasProgress;
    if (automatic) setEntryRoute(routeKey);
    setIntro(automatic && onHome ? 'welcome' : null);
  }, [firstOpen, hasProgress, intro, onHome, ready, routeKey]);

  useEffect(() => {
    if (entryRoute !== undefined && entryRoute !== routeKey) setEntryRoute(undefined);
    if (!onHome) setOfferBubbleIntro(false);
    if ((!onHome || (intro === 'welcome' && hasProgress)) && intro) {
      setIntro(null);
    }
  }, [entryRoute, hasProgress, intro, onHome, routeKey]);

  const replayTour = useCallback(() => {
    setStep(0);
    setIntro('replay');
  }, []);

  const finishTour = useCallback(() => setIntro(null), []);

  useEffect(() => {
    if (!ready || !onHome || intro !== null) {
      setBubble(null);
      return;
    }
    let active = true;
    const today = dayKey();
    const showBubble = async () => {
      if (offerBubbleIntro && !showedIntro.current) {
        showedIntro.current = true;
        setBubble('intro');
      } else if (!showedIntro.current && await AsyncStorage.getItem(REMINDER_KEY) !== today && active) {
        void AsyncStorage.setItem(REMINDER_KEY, today).catch(() => undefined);
        setBubble('reminder');
      }
    };
    void showBubble().catch(() => undefined);
    return () => { active = false; };
  }, [intro, offerBubbleIntro, onHome, ready]);

  return {
    welcome: intro === 'welcome' && onHome && !hasProgress,
    tour: (intro === 'tour' || intro === 'replay') && onHome ? step : undefined,
    autoPageTour: entryRoute === routeKey,
    bubble,
    setTour: setStep,
    startTour: () => {
      setStep(0);
      setOfferBubbleIntro(true);
      setIntro('tour');
    },
    replayTour,
    leaveWelcome: () => setIntro(null),
    finishTour,
    closeBubble: () => setBubble(null),
  };
}
