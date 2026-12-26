import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { addStudySeconds, dayKey } from './learningStore';

const IDLE_MS = 120_000;

export function useStudyTimer() {
  const timing = useRef({ active: AppState.currentState === 'active', since: 0, lastInput: 0 });
  const touch = useCallback(() => {
    const value = timing.current;
    const now = Date.now();
    if (now - value.lastInput >= IDLE_MS) value.since = now;
    value.lastInput = now;
  }, []);

  useEffect(() => {
    const value = timing.current;
    const flush = () => {
      const now = Date.now();
      const duration = Math.min(now, value.lastInput + IDLE_MS) - value.since;
      if (value.active && value.since && duration > 0) addStudySeconds(duration / 1000, dayKey(new Date(value.since)));
      value.since = now;
    };
    const timer = setInterval(flush, 15_000);
    const subscription = AppState.addEventListener('change', current => {
      flush();
      value.active = current === 'active';
      value.lastInput = 0;
    });
    return () => {
      flush();
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  return touch;
}
