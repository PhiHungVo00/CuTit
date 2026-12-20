import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { defineMessages } from '@vietlearning/state';
import { primaryBtn, secondaryBtn } from '../common/ui';
import { avatarLayers, avatarChoices, avatarImage, avatarPresets, avatarToggles, backdropColors, changeChoice, encodeChibi, exportChibi, initialAvatarImage, initialChibi, sameChoices, type AvatarLayer, type ChibiChoices } from './chibiArt';
import './chibi-avatar.css';

const { useT } = defineMessages(
  {
    name: 'Tạo nhân vật', intro: 'XƯỞNG CHIBI · XÓM CU TÍT', category: 'Chọn nhóm tùy chỉnh', back: 'Về Hồ sơ',
    preview: 'Xem trước nhân vật', save: 'Lưu làm ảnh đại diện', saving: 'Đang lưu…', cancel: 'Hủy',
    guest: 'Bạn có thể thử mọi kiểu. Đăng nhập để lưu làm ảnh đại diện.',
    offline: 'Bạn vẫn có thể thử các kiểu. Có mạng mới lưu được.',
    replace: 'Chỉ thay ảnh hiện tại khi bạn bấm lưu thành công.',
    failed: 'Chưa lưu được nhân vật. Ảnh cũ vẫn giữ nguyên. Thử lại nhé.',
    preset: 'Mẫu', hair: 'Tóc', face: 'Khuôn mặt', outfit: 'Trang phục', accessory: 'Phụ kiện', backdrop: 'Nền',
    preset0: 'Nam', preset1: 'Nữ', preset2: 'Áo xanh rêu', preset3: 'Kính tròn',
    presetTip: 'Mẫu khởi đầu thôi. Bạn vẫn đổi được mọi phần.',
    hat: 'Nón lá', scarf: 'Khăn rằn', glasses: 'Kính tròn',
    hair0: 'Mái rối', hair1: 'Mái lệch', hair2: 'Mái bằng', hair3: 'Mái gợn',
    hair4: 'Tóc chạm vai', hair5: 'Tóc dài', hair6: 'Tóc buộc cao', hair7: 'Hai bím tóc',
    face0: 'Cười tươi', face1: 'Nháy mắt', face2: 'Cười híp mắt', face3: 'Ngạc nhiên',
    outfit0: 'Áo nâu', outfit1: 'Áo xanh rêu', outfit2: 'Áo chàm', outfit3: 'Áo vàng', outfit4: 'Áo cổ sen',
    accessory0: 'Không thêm', accessory1: 'Nơ vải', accessory2: 'Hoa nhỏ',
    backdrop0: 'Xanh lá nhạt', backdrop1: 'Kem ấm', backdrop2: 'Tím nhạt', backdrop3: 'Xanh trời nhạt'
  },
  {
    name: 'Create a character', intro: 'CHIBI STUDIO · CU TÍT’S VILLAGE', category: 'Customization category', back: 'Back to profile',
    preview: 'Character preview', save: 'Save as profile picture', saving: 'Saving…', cancel: 'Cancel',
    guest: 'Try every style. Sign in to save a profile picture.',
    offline: 'You can still try styles. Reconnect to save.',
    replace: 'Your current picture only changes after a successful save.',
    failed: 'Could not save your character. Your previous picture is unchanged. Try again.',
    preset: 'Styles', hair: 'Hair', face: 'Face', outfit: 'Outfit', accessory: 'Accessories', backdrop: 'Background',
    preset0: 'Male', preset1: 'Female', preset2: 'Moss green', preset3: 'Round glasses',
    presetTip: 'A starting look. Every part is still yours to change.',
    hat: 'Conical hat', scarf: 'Checked scarf', glasses: 'Round glasses',
    hair0: 'Messy bangs', hair1: 'Side-swept fringe', hair2: 'Straight fringe', hair3: 'Wavy bangs',
    hair4: 'Shoulder-length bob', hair5: 'Long hair', hair6: 'High ponytail', hair7: 'Two braids',
    face0: 'Smile', face1: 'Wink', face2: 'Eyes-closed smile', face3: 'Surprised',
    outfit0: 'Brown top', outfit1: 'Moss green', outfit2: 'Indigo top', outfit3: 'Gold top', outfit4: 'Peter Pan blouse',
    accessory0: 'None', accessory1: 'Bow', accessory2: 'Little flower',
    backdrop0: 'Pale green', backdrop1: 'Warm cream', backdrop2: 'Pale violet', backdrop3: 'Pale blue'
  }
);

type Props = {
  canSave: boolean;
  online: boolean;
  busy: boolean;
  onSave: (photo: () => Promise<Blob>, chibi: string) => Promise<boolean>;
  onCancel: () => void;
};

const categories = ['preset', ...avatarLayers] as const;
type Category = (typeof categories)[number];
const presetIds = [0, 1, 2, 3] as const;
const accessoryPictures = {
  hat: new URL('./avatar-art/items/hat.webp', import.meta.url).href,
  scarf: new URL('./avatar-art/items/scarf.webp', import.meta.url).href,
  glasses: new URL('./avatar-art/items/glasses.webp', import.meta.url).href,
  bow: new URL('./avatar-art/items/bow.webp', import.meta.url).href,
  flower: new URL('./avatar-art/items/flower.webp', import.meta.url).href
};
const decorationPictures = [undefined, accessoryPictures.bow, accessoryPictures.flower] as const;

function AccessoryPicture({ src }: { src?: string }) {
  return (
    <span className="chibi-avatar-item" aria-hidden="true">
      {src ? <img src={src} width={64} height={54} alt="" draggable={false} /> : <span className="chibi-avatar-item-empty" />}
    </span>
  );
}
const icons: Record<Category, string> = {
  preset: 'm11 2 1.7 5.3L18 9l-5.3 1.7L11 16l-1.7-5.3L4 9l5.3-1.7zM19 14v6m-3-3h6',
  hair: 'M4 18c-2-8 2-14 8-14s10 6 8 14l-4-4-3 2-2-3-4 3z',
  face: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM8 10h.01M16 10h.01M8 15q4 4 8 0',
  outfit: 'm8 4-5 3 3 5 2-1v9h8v-9l2 1 3-5-5-3q-4 5-8 0z',
  accessory: 'M2 10h3m14 0h3M5 14V9h5v5zm9 0V9h5v5zM10 10h4',
  backdrop: 'M3 18V6h18v12zM4 16l5-5 3 3 4-4 4 5m-4-6h.01'
};

function AvatarBitmap({ pick, alt = '', large = false }: { pick: ChibiChoices; alt?: string; large?: boolean }) {
  const { hair, face, outfit, accessory, hat, scarf, glasses } = pick;
  const [url, setUrl] = useState(() => initialAvatarImage(pick));
  // Hủy lượt cũ ngay khi lựa chọn mới được gắn vào giao diện.
  useLayoutEffect(() => {
    let keep = true;
    void avatarImage({ hair, face, outfit, accessory, hat, scarf, glasses, backdrop: 0 }).then((src) => {
      if (keep) setUrl(src);
    }).catch(() => undefined);
    return () => { keep = false; };
  }, [hair, face, outfit, accessory, hat, scarf, glasses]);
  return <img className={large ? 'chibi-avatar-preview' : undefined} src={url} width={large ? 256 : 80} height={large ? 256 : 80} alt={alt} />;
}

export default function ChibiAvatarBuilder({ canSave, online, busy, onSave, onCancel }: Props) {
  const t = useT();
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [pick, setPick] = useState(initialChibi);
  const [layer, setLayer] = useState<Category>('preset');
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
    if (!(await onSave(() => exportChibi(pick), encodeChibi(pick)))) setFailed(true);
  }
  const choices = layer === 'preset' ? presetIds.map((idx) => ({
    key: idx, label: t(`preset${idx}`), next: avatarPresets[idx]
  })) : avatarChoices[layer].map((choice) => ({
    key: choice, label: t(`${layer}${choice}` as Parameters<typeof t>[0]), next: changeChoice(pick, layer, choice)
  }));
  return (
    <section className="chibi-avatar" onKeyDown={keyDown} aria-labelledby={id + '-title'}>
      <header className="chibi-avatar-head">
        <button type="button" className="quiet chibi-avatar-back" aria-label={t('back')} disabled={busy} onClick={onCancel}><span aria-hidden="true">←</span></button>
        <div><p className="eyebrow">{t('intro')}</p><h1 ref={heading} tabIndex={-1} id={id + '-title'}>{t('name')}</h1></div>
      </header>
      <div className="chibi-avatar-body">
        <div className="chibi-avatar-stage">
          <span className="chibi-avatar-art" style={{ backgroundColor: backdropColors[pick.backdrop] }}><AvatarBitmap pick={pick} alt={t('preview')} large /></span>
        </div>
        <div className="chibi-avatar-controls">
          <fieldset className="chibi-avatar-categories" disabled={busy}>
            <legend className="chibi-avatar-sr">{t('category')}</legend>
            {categories.map((item) => (
              <label key={item} className="chibi-avatar-tab" data-selected={item === layer}>
                <input type="radio" name={id + '-layer'} checked={item === layer} onChange={() => setLayer(item)} />
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={icons[item]} /></svg>
                <span>{t(item)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset key={layer} className="chibi-avatar-group" disabled={busy}>
            <legend>{t(layer)}</legend>
            {layer === 'preset' && <p className="chibi-avatar-preset-tip">{t('presetTip')}</p>}
            {layer === 'accessory' && (
              <div className="chibi-avatar-toggles">
                {avatarToggles.map((key) => (
                  <label key={key} data-selected={pick[key]}>
                    <AccessoryPicture src={accessoryPictures[key]} />
                    <span className="chibi-avatar-item-name">
                      <input type="checkbox" checked={pick[key]} onChange={(e) => {
                        const checked = e.target.checked;
                        setPick((p) => ({ ...p, [key]: checked }));
                      }} />
                      <span>{t(key)}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="chibi-avatar-choices" data-count={choices.length}>
              {choices.map(({ key, label, next }) => (
                <label key={key} className={layer === 'accessory' ? 'chibi-avatar-option chibi-avatar-decoration' : 'chibi-avatar-option'} data-selected={sameChoices(pick, next)}>
                  <input type="radio" name={id + '-choice'} checked={sameChoices(pick, next)} onChange={() => setPick(next)} />
                  {layer === 'accessory'
                    ? <AccessoryPicture src={decorationPictures[next.accessory]} />
                    : <span className="chibi-avatar-thumb" style={{ backgroundColor: backdropColors[next.backdrop] }}><AvatarBitmap pick={next} /></span>}
                  <span>{label}</span>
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
