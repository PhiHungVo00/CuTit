import * as audio from '@vietlearning/shared/audio';
import { deviceSettingsStore } from '@vietlearning/state';

/** Cài đặt theo máy điều khiển nhạc nền; env cung cấp các trạng thái âm thanh native. */
export function configureAudio(env: Parameters<typeof audio.configureAudio>[1]): typeof audio {
  audio.configureAudio(() => deviceSettingsStore.getState(), env);
  deviceSettingsStore.subscribe((settings, previous) => {
    if (settings.music !== previous.music) {
      if (settings.music) audio.music.start();
      else audio.music.stop();
    }
    if (settings.musicTrack !== previous.musicTrack) audio.music.setTrack(settings.musicTrack);
    if (settings.musicVolume !== previous.musicVolume) audio.music.setVolume(settings.musicVolume);
  });
  return audio;
}
