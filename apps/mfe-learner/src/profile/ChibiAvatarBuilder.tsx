import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { defineMessages } from '@vietlearning/state';
import { primaryBtn, secondaryBtn } from '../common/ui';
import { avatarLayers, avatarPreview, exportChibi, initialChibi, variants } from './chibiArt';
import './chibi-avatar.css';

const { useT } = defineMessages(
  {
    name: 'Nhân vật của bạn', intro: 'Thử phối một bạn nhỏ của xóm Cu Tít.',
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
    name: 'Your character', intro: 'Make a little friend from Cu Tít’s village.',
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

export default function ChibiAvatarBuilder({ canSave, online, busy, onSave, onCancel }: Props) {
  const t = useT();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const [pick, setPick] = useState(initialChibi);
  const [failed, setFailed] = useState(false);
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
    <div className="chibi-avatar" onKeyDown={keyDown}>
      <div className="chibi-avatar-body">
        <div className="chibi-avatar-gallery">
          <h3 ref={heading} tabIndex={-1} className="m-0">{t('name')}</h3>
          <p className="m-0">{t('intro')}</p>
          <img className="chibi-avatar-preview" src={avatarPreview(pick)} width={256} height={256} alt={t('preview')} />
        </div>
        <div className="chibi-avatar-options">
          {avatarLayers.map((layer) => (
            <fieldset key={layer} disabled={busy} className="chibi-avatar-group">
              <legend>{t(layer)}</legend>
              <div className="chibi-avatar-choices">
                {variants.map((choice) => (
                  <label key={choice} className="chibi-avatar-option" data-selected={choice === pick[layer]}>
                    <input
                      type="radio"
                      name={id + layer}
                      checked={choice === pick[layer]}
                      onChange={() => setPick((p) => ({ ...p, [layer]: choice }))}
                    />
                    <span>{t(`${layer}${choice}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </div>
      <p className="m-0 text-sm text-ink-soft" id={id + '-hint'}>{t(!canSave ? 'guest' : !online ? 'offline' : 'replace')}</p>
      <div className="chibi-avatar-actions">
        <button type="button" className={primaryBtn} disabled={!canSave || !online || busy} aria-describedby={id + '-hint'} onClick={() => void save()}>
          {t(busy ? 'saving' : 'save')}
        </button>
        <button type="button" className={secondaryBtn} disabled={busy} onClick={onCancel}>{t('cancel')}</button>
      </div>
      {failed && <p role="alert" className="m-0 text-sm font-bold text-ink">{t('failed')}</p>}
    </div>
  );
}
