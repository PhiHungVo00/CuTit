import { setDeviceSettings, useDeviceSettings, type ThemeChoice } from '@vietlearning/state';
import { useT } from '../i18n';
import { PrefChoice } from '../parts';

const THEMES: ThemeChoice[] = ['light', 'dark', 'system'];

export function GiaoDien() {
  const t = useT();
  const theme = useDeviceSettings((s) => s.theme);
  return (
    <>
      <PrefChoice name="theme" legend={t('themeLegend')} value={theme} options={THEMES.map((v) => ({ value: v, label: t(`theme.${v}`) }))} onChange={(v) => setDeviceSettings({ theme: v })} />
      <p className="note">{t('deviceOnly')}</p>
    </>
  );
}
