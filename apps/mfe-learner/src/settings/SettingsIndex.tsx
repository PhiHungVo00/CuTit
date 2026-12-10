import type { ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { CuSocialScreen } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-social.css';
import { AmThanh } from './groups/AmThanh';
import { ChuyenDong } from './groups/ChuyenDong';
import { GiaoDien } from './groups/GiaoDien';
import { Hoc } from './groups/Hoc';
import { NgonNgu } from './groups/NgonNgu';
import { QuyenRiengTu } from './groups/QuyenRiengTu';
import { TaiKhoan } from './groups/TaiKhoan';
import { SETTINGS_GROUPS, type SettingsGroupId } from './groups';
import { LinkRow, SettingPaper, Rows, type PrefIcon } from './parts';
import { useT } from './i18n';

export type { SettingsGroupId };

/** Biểu tượng từng nhóm (bộ icon nhiều màu của prototype) */
const GROUP_ICON: Record<SettingsGroupId, PrefIcon> = {
  'giao-dien': 'sun',
  'ngon-ngu': 'chat',
  hoc: 'book',
  'am-thanh': 'mic',
  'chuyen-dong': 'repeat',
  'quyen-rieng-tu': 'lock',
  'tai-khoan': 'user'
};

/** Mục lục Cài đặt (phương án B): 7 nhóm, chạm vào mở trang con /cai-dat/:nhom */
export function SettingsIndex() {
  const t = useT();
  return (
    <CuSocialScreen zone="passport" eyebrow={t('settingsEyebrow')} title={t('settingsTitle')}>
      <Link to="/ho-so" className="quiet detail-back">
        {t('profileBack')}
      </Link>
      <SettingPaper eyebrow={t('settingsPaperEyebrow')} title={t('settingsHeading')}>
        <Rows>
          {SETTINGS_GROUPS.map((id) => (
            <LinkRow key={id} icon={GROUP_ICON[id]} label={t(`group.${id}`)} hint={t(`group.${id}.hint`)} to={`/cai-dat/${id}`} />
          ))}
        </Rows>
      </SettingPaper>
    </CuSocialScreen>
  );
}

const BODY: Record<SettingsGroupId, ComponentType> = {
  'giao-dien': GiaoDien,
  'ngon-ngu': NgonNgu,
  hoc: Hoc,
  'am-thanh': AmThanh,
  'chuyen-dong': ChuyenDong,
  'quyen-rieng-tu': QuyenRiengTu,
  'tai-khoan': TaiKhoan
};

/** Trang con của một nhóm (route /cai-dat/:nhom). Id lạ ⇒ báo không có nhóm, không trắng màn. */
export function SettingsGroup({ id }: { id: SettingsGroupId }) {
  const t = useT();
  const Body = BODY[id];
  const back = (
    <Link to="/cai-dat" className="quiet detail-back">
      {t('settingsBack')}
    </Link>
  );
  if (!Body) {
    return (
      <CuSocialScreen zone="passport" eyebrow={t('settingsEyebrow')} title={t('settingsTitle')}>
        {back}
        <p className="card note">{t('unknownGroup')}</p>
      </CuSocialScreen>
    );
  }
  return (
    <CuSocialScreen zone="passport" eyebrow={t('settingsEyebrow')} title={t('settingsTitle')}>
      {back}
      <SettingPaper eyebrow={t('settingsPaperEyebrow')} title={t(`group.${id}`)} flat={id === 'tai-khoan'}>
        <div className="setting-body">
          <Body />
        </div>
      </SettingPaper>
    </CuSocialScreen>
  );
}

/** Tương thích route cũ /tuy-chinh: xếp mọi nhóm trong một trang (host sẽ chuyển hướng sang /cai-dat khi nối xong). */
export function PreferencesScreen() {
  const t = useT();
  return (
    <CuSocialScreen zone="passport" eyebrow={t('settingsEyebrow')} title={t('settingsTitle')}>
      {SETTINGS_GROUPS.map((id) => {
        const Body = BODY[id];
        return (
          <section key={id} aria-label={t(`group.${id}`)} className="card setting-paper">
            <h2>{t(`group.${id}`)}</h2>
            <div className="setting-body">
              <Body />
            </div>
          </section>
        );
      })}
    </CuSocialScreen>
  );
}
