import { setDeviceSettings, useDeviceSettings } from '@vietlearning/state';
import { useT } from '../i18n';
import { Rows, SwitchRow } from '../parts';

export function ChuyenDong() {
  const t = useT();
  const on = useDeviceSettings((s) => s.reducedMotion);
  return (
    <>
      <Rows>
        <SwitchRow icon="repeat" label={t('reducedMotion')} hint={t('reducedMotionHint')} checked={on} onChange={(reducedMotion) => setDeviceSettings({ reducedMotion })} />
      </Rows>
      <p className="note">{t('deviceOnly')}</p>
    </>
  );
}
