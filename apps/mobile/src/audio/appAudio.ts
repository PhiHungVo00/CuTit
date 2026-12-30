import { isAudioBusy, isRecording, onAudioBusyChange } from '@vietlearning/shared/audio/focus';
import { AppState, NativeModules, Vibration } from 'react-native';
import {
  getDeviceSettings,
  subscribeDeviceSettingsChanges,
  trackForHour,
} from '../more/deviceSettings';

export type SfxId =
  | 'cham_nut'
  | 'chuoi_ngay'
  | 'chuyen_tab'
  | 'cutit_noi'
  | 'dung'
  | 'hoan_thanh'
  | 'mo_bong_bong'
  | 'sai'
  | 'thong_bao';

interface NativeAudioEffects {
  playSfx(name: string): void;
  setMusic(enabled: boolean, trackName: string, volume: number): void;
  setPaused(paused: boolean): void;
}

const native = NativeModules.CuTitAudioEffects as NativeAudioEffects | undefined;
let started = false;
let focusBusy = false;
let appActive = true;
let unsubs: (() => void)[] = [];

function resolveTrack(): string {
  const { musicTrack } = getDeviceSettings();
  const chosen =
    musicTrack === 'rotate' ? trackForHour(new Date().getHours()) : musicTrack;
  return chosen.replace(/-/g, '_');
}

function syncMusic() {
  if (!native) return;
  const s = getDeviceSettings();
  native.setMusic(s.music, resolveTrack(), s.musicVolume);
  native.setPaused(!appActive || focusBusy || !s.music);
}

export function playSfx(id: SfxId): void {
  if (!getDeviceSettings().sfx || isRecording()) return;
  native?.playSfx(id);
}

export function triggerHaptic(ms = 15): void {
  if (!getDeviceSettings().haptics) return;
  try {
    Vibration.vibrate(ms);
  } catch {
    // Thiết bị không có rung
  }
}

export function startAppAudio(): () => void {
  if (started) return stopAppAudio;
  started = true;
  appActive = AppState.currentState === 'active';
  focusBusy = isAudioBusy();

  unsubs.push(subscribeDeviceSettingsChanges(() => syncMusic()));
  const appSub = AppState.addEventListener('change', state => {
    appActive = state === 'active';
    native?.setPaused(!appActive || focusBusy || !getDeviceSettings().music);
  });
  unsubs.push(() => appSub.remove());

  const offFocus = onAudioBusyChange(busy => {
    focusBusy = busy;
    native?.setPaused(!appActive || focusBusy || !getDeviceSettings().music);
  });
  unsubs.push(offFocus);

  syncMusic();
  return stopAppAudio;
}

export function stopAppAudio(): void {
  started = false;
  for (const fn of unsubs) fn();
  unsubs = [];
  native?.setPaused(true);
}
