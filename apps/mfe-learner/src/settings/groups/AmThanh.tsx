import { setDeviceSettings, useDeviceSettings } from '@vietlearning/state';
import type { MusicChoice } from '@vietlearning/shared/audio';
import { useT } from '../i18n';
import { PrefChoice, Rows, SwitchRow } from '../parts';

const TRACKS: MusicChoice[] = ['rotate', 'sang-lang', 'chieu-dong', 'trau-ve'];

/** Chỉ ghi deviceSettings; host-shell phản ứng (bật/tắt/đổi bài/âm lượng). KHÔNG gọi `music` ở đây. */
export function AmThanh() {
  const t = useT();
  const s = useDeviceSettings((d) => d);
  return (
    <>
      <Rows>
        <SwitchRow icon="sparkle" label={t('sfx')} checked={s.sfx} onChange={(sfx) => setDeviceSettings({ sfx })} />
        <SwitchRow icon="repeat" label={t('haptics')} checked={s.haptics} onChange={(haptics) => setDeviceSettings({ haptics })} />
        <SwitchRow icon="mic" label={t('music')} checked={s.music} onChange={(music) => setDeviceSettings({ music })} />
      </Rows>
      <PrefChoice name="track" legend={t('musicTrackLegend')} value={s.musicTrack} options={TRACKS.map((v) => ({ value: v, label: t(`track.${v}`) }))} onChange={(musicTrack) => setDeviceSettings({ musicTrack })} />
      <label className="pref-range">
        <span>{t('musicVolume')}</span>
        <input type="range" min={0} max={1} step={0.05} value={s.musicVolume} disabled={!s.music} onChange={(e) => setDeviceSettings({ musicVolume: Number(e.target.value) })} />
      </label>
      <p className="note">{t('deviceOnly')}</p>
    </>
  );
}
