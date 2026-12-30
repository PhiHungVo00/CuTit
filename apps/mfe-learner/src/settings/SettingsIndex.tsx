import { useLocation } from 'react-router-dom';
import { chatEnabled, sharingEnabled } from '../events/gate';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { PassportFrame } from '../common/PassportFrame';
import { CuSocialScreen } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-social.css';
import { LinkRow, Rows, SettingPaper } from './parts';
import { AmThanh } from './groups/AmThanh';
import { ChuyenDong } from './groups/ChuyenDong';
import { GiaoDien } from './groups/GiaoDien';
import { Hoc } from './groups/Hoc';
import { NgonNgu } from './groups/NgonNgu';
import { QuyenRiengTu } from './groups/QuyenRiengTu';
import { TaiKhoan } from './groups/TaiKhoan';
import { GROUP_CU_ICON, SETTINGS_GROUPS, type SettingsGroupId } from './groups';
import { useT } from './i18n';

export type { SettingsGroupId };

const Privacy = sharingEnabled ? lazy(() => import('../events/EventPrivacy')) : null;
const Blocked = chatEnabled ? lazy(() => import('../blocks/BlockedList')) : null;

/** Mục lục Cài đặt (phương án B): 7 nhóm, chạm vào mở trang con /cai-dat/:nhom */
export function SettingsIndex({ extraRow }: { extraRow?: ReactNode }) {
  const t = useT();
  return (
    <PassportFrame eyebrow={t('settingsEyebrow')} title={t('settingsTitle')} backTo="/ho-so" backLabel={t('settingsToProfile')} social>
      <SettingPaper eyebrow={t('settingsPaperEyebrow')} title={t('settingsHeadline')}>
        <Rows>
          {SETTINGS_GROUPS.map((id) => (
            <LinkRow key={id} icon={GROUP_CU_ICON[id]} label={t(`group.${id}`)} hint={t(`group.${id}.hint`)} to={`/cai-dat/${id}`} />
          ))}
          <LinkRow icon="sparkle" label={t('learnerGuide')} hint={t('learnerGuideHint')} to="/huong-dan" />
          {extraRow}
        </Rows>
      </SettingPaper>
    </PassportFrame>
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
  const { search } = useLocation();
  if (Privacy && id === 'quyen-rieng-tu' && new URLSearchParams(search).get('muc') === 'bang-diem') {
    return <Suspense fallback={null}><Privacy /></Suspense>;
  }
  if (Blocked && id === 'quyen-rieng-tu' && new URLSearchParams(search).get('muc') === 'da-chan') {
    return <Suspense fallback={null}><Blocked /></Suspense>;
  }
  const Body = BODY[id];
  if (!Body) {
    return (
      <PassportFrame eyebrow={t('settingsEyebrow')} title={t('settingsTitle')} folio={{ prop: 'dial-control', label: t('settingsFolio') }} backTo="/cai-dat" backLabel={t('settingsBack')} social>
        <p className="m-0 text-[15px] text-ink-soft">{t('unknownGroup')}</p>
      </PassportFrame>
    );
  }
  return (
    <PassportFrame eyebrow={t('settingsEyebrow')} title={t(`group.${id}`)} folio={{ prop: 'dial-control', label: t('settingsFolio') }} backTo="/cai-dat" backLabel={t('settingsBack')} social>
      <SettingPaper flat={id === 'tai-khoan'}>
        <div className="setting-body pt-3">
          <Body />
        </div>
      </SettingPaper>
    </PassportFrame>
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
