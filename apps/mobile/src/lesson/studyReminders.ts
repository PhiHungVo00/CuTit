import { AppState, NativeModules, PermissionsAndroid, Platform } from 'react-native';
import { dayKey, getLearningState, subscribeLearningChanges, waitForLearningHydration } from './learningStore';
import { getDeviceSettings, readDeviceSettings, subscribeDeviceSettingsChanges } from '../more/deviceSettings';

type Reminder = { at: number; title: string; body: string };
type PickedTime = { hour: number; minute: number };
type ReminderModule = {
  notificationsAllowed(): Promise<boolean>;
  schedule(entries: Reminder[]): Promise<void>;
  pickTime?(hour: number, minute: number): Promise<PickedTime | null>;
};
const native = NativeModules.CuTitStudyReminders as ReminderModule | undefined;
export const canScheduleStudyReminders = Boolean(native);
export const canPickStudyReminderTime =
  Platform.OS === 'android' && typeof native?.pickTime === 'function';
let queue: Promise<void> = Promise.resolve();

export async function pickStudyReminderTime(
  hour: number,
  minute: number,
): Promise<PickedTime | null> {
  if (!native?.pickTime) return null;
  const picked = await native.pickTime(
    Math.max(0, Math.min(23, Math.floor(hour))),
    Math.max(0, Math.min(59, Math.floor(minute))),
  );
  if (
    !picked ||
    !Number.isFinite(picked.hour) ||
    !Number.isFinite(picked.minute)
  ) {
    return null;
  }
  return {
    hour: Math.max(7, Math.min(21, Math.floor(picked.hour))),
    minute: Math.max(0, Math.min(59, Math.floor(picked.minute))),
  };
}

export async function requestStudyReminderPermission(): Promise<boolean> {
  if (!native) return false;
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    if (permission !== PermissionsAndroid.RESULTS.GRANTED) return false;
  }
  return native.notificationsAllowed();
}

function schedule() {
  queue = queue.catch(() => undefined).then(async () => {
    if (!native) return;
    const settings = await readDeviceSettings();
    const learning = await waitForLearningHydration();
    const now = new Date();
    const met = (learning.studySecondsByDay[dayKey(now)] ?? 0) >= settings.dailyGoal * 60;
    const reminders: Reminder[] = [];
    if (settings.studyReminder !== null) {
      const hour = Math.floor(settings.studyReminder / 60);
      const minute = settings.studyReminder % 60;
      for (let offset = 0; offset < 7; offset++) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hour, minute).getTime();
        if (offset === 0 && (met || at <= now.getTime())) continue;
        reminders.push({
          at,
          title: settings.uiLanguage === 'en' ? 'Time for Vietnamese' : 'Đến giờ học tiếng Việt',
          body: settings.uiLanguage === 'en' ? 'A few minutes with Cu Tít today?' : 'Vài phút với Bé Cu Tít hôm nay nhé?',
        });
      }
    }
    await native.schedule(reminders);
  });
  return queue;
}

export const syncStudyReminders = schedule;

export function startStudyReminders(): () => void {
  if (!native) return () => undefined;
  const sync = () => { void syncStudyReminders().catch(() => undefined); };
  const current = () => {
    const { dailyGoal, studyReminder, uiLanguage } = getDeviceSettings();
    const today = dayKey();
    const met = (getLearningState().studySecondsByDay[today] ?? 0) >= dailyGoal * 60;
    return `${today}:${dailyGoal}:${studyReminder}:${uiLanguage}:${met}`;
  };
  let previous = current();
  const check = () => {
    const next = current();
    if (next === previous) return;
    previous = next;
    sync();
  };
  const offSettings = subscribeDeviceSettingsChanges(check);
  const offLearning = subscribeLearningChanges(check);
  const appState = AppState.addEventListener('change', state => {
    if (state === 'active') sync();
  });
  sync();
  return () => {
    offSettings();
    offLearning();
    appState.remove();
  };
}
