import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { defineMessages } from '@vietlearning/state';
import { primaryBtn, secondaryBtn } from '../common/ui';
import { avatarLayers, avatarPreview, exportChibi, initialChibi, variants, type AvatarLayer } from './chibiArt';
import './chibi-avatar.css';

const { useT } = defineMessages(
  {
    name: 'Tạo nhân vật', intro: 'XƯỞNG CHIBI · XÓM CU TÍT', category: 'Chọn nhóm tùy chỉnh', back: 'Về Hồ sơ',
    preview: 'Xem trước nhân vật', save: 'Lưu làm ảnh đại diện', saving: 'Đang lưu…', cancel: 'Hủy',
    guest: 'Bạn có thể thử mọi kiểu. Đăng nhập để lưu làm ảnh đại diện.',
    offline: 'Bạn vẫn có thể thử các kiểu. Có mạng mới lưu được.',
    replace: 'Chỉ thay ảnh hiện tại khi bạn bấm lưu thành công.',
    failed: 'Chưa lưu được nhân vật. Ảnh cũ vẫn giữ nguyên. Thử lại nhé.',
    hair: 'Tóc', face: 'Khuôn mặt', outfit: 'Trang phục', accessory: 'Phụ kiện', backdrop: 'Nền',
    hair0: 'Mái rối', hair1: 'Rẽ mái', hair2: 'Tóc xoăn',
    face0: 'Cười tươi', face1: 'Mắt cười', face2: 'Nháy mắt',
    outfit0: 'Áo nâu', outfit1: 'Áo xanh', outfit2: 'Áo đỏ',
    accessory0: 'Nón và khăn', accessory1: 'Kính tròn', accessory2: 'Không đeo',
    backdrop0: 'Nắng ấm', backdrop1: 'Đồng xanh', backdrop2: 'Trời tím'
  },
  {
    name: 'Create a character', intro: 'CHIBI STUDIO · CU TÍT’S VILLAGE', category: 'Customization category', back: 'Back to profile',
    preview: 'Character preview', save: 'Save as profile picture', saving: 'Saving…', cancel: 'Cancel',
    guest: 'Try every style. Sign in to save a profile picture.',
    offline: 'You can still try styles. Reconnect to save.',
    replace: 'Your current picture only changes after a successful save.',
    failed: 'Could not save your character. Your previous picture is unchanged. Try again.',
    hair: 'Hair', face: 'Face', outfit: 'Outfit', accessory: 'Accessories', backdrop: 'Background',
    hair0: 'Messy bangs', hair1: 'Side part', hair2: 'Curls',
    face0: 'Smile', face1: 'Laugh', face2: 'Wink',
    outfit0: 'Brown top', outfit1: 'Green top', outfit2: 'Red top',
    accessory0: 'Hat and scarf', accessory1: 'Round glasses', accessory2: 'None',
    backdrop0: 'Sunshine', backdrop1: 'Fields', backdrop2: 'Violet sky'
  }
);

type Props = {
  canSave: boolean;
  online: boolean;
  busy: boolean;
  onSave: (photo: () => Promise<Blob>) => Promise<boolean>;
  onCancel: () => void;
};

const icons: Record<AvatarLayer, string> = {
  hair: 'M4 18c-2-8 2-14 8-14s10 6 8 14l-4-4-3 2-2-3-4 3z',
  face: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM8 10h.01M16 10h.01M8 15q4 4 8 0',
  outfit: 'm8 4-5 3 3 5 2-1v9h8v-9l2 1 3-5-5-3q-4 5-8 0z',
  accessory: 'M2 10h3m14 0h3M5 14V9h5v5zm9 0V9h5v5zM10 10h4',
  backdrop: 'M3 18V6h18v12zM4 16l5-5 3 3 4-4 4 5m-4-6h.01'
};

export default function ChibiAvatarBuilder({ canSave, online, busy, onSave, onCancel }: Props) {
  const t = useT();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [pick, setPick] = useState(initialChibi);
  const [layer, setLayer] = useState<AvatarLayer>('hair');
  const [failed, setFailed] = useState(false);
  useEffect(() => heading.current?.focus(), []);

  function keyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !busy) {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  }
  async function save() {
    if (!canSave || !online || busy) return;
    setFailed(false);
    if (!(await onSave(() => exportChibi(pick)))) setFailed(true);
  }
  return (
    <section className="chibi-avatar" onKeyDown={keyDown} aria-labelledby={id + '-title'}>
      <header className="chibi-avatar-head">
        <button type="button" className="quiet chibi-avatar-back" aria-label={t('back')} disabled={busy} onClick={onCancel}><span aria-hidden="true">←</span></button>
        <div><p className="eyebrow">{t('intro')}</p><h1 ref={heading} tabIndex={-1} id={id + '-title'}>{t('name')}</h1></div>
      </header>
      <div className="chibi-avatar-body">
        <div className="chibi-avatar-stage">
          <img className="chibi-avatar-preview" src={avatarPreview(pick)} width={256} height={256} alt={t('preview')} />
        </div>
        <div className="chibi-avatar-controls">
          <fieldset className="chibi-avatar-categories" disabled={busy}>
            <legend className="chibi-avatar-sr">{t('category')}</legend>
            {avatarLayers.map((item) => (
              <label key={item} className="chibi-avatar-tab" data-selected={item === layer}>
                <input type="radio" name={id + '-layer'} checked={item === layer} onChange={() => setLayer(item)} />
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={icons[item]} /></svg>
                <span>{t(item)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset key={layer} className="chibi-avatar-group" disabled={busy}>
            <legend>{t(layer)}</legend>
            <div className="chibi-avatar-choices">
              {variants.map((choice) => (
                <label key={choice} className="chibi-avatar-option" data-selected={choice === pick[layer]}>
                  <input type="radio" name={id + '-choice'} checked={choice === pick[layer]} onChange={() => setPick((p) => ({ ...p, [layer]: choice }))} />
                  <img src={avatarPreview({ ...pick, [layer]: choice }, layer)} width={80} height={80} alt="" />
                  <span>{t(`${layer}${choice}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </div>
      <div className="chibi-avatar-footer">
        <p id={id + '-hint'}>{t(!canSave ? 'guest' : !online ? 'offline' : 'replace')}</p>
        <div className="chibi-avatar-actions">
          <button type="button" className={primaryBtn} disabled={!canSave || !online || busy} aria-describedby={id + '-hint'} onClick={() => void save()}>
            {t(busy ? 'saving' : 'save')}
          </button>
          <button type="button" className={secondaryBtn} disabled={busy} onClick={onCancel}>{t('cancel')}</button>
        </div>
        {failed && <p role="alert" className="m-0 text-sm font-bold text-ink">{t('failed')}</p>}
      </div>
    </section>
  );
}
