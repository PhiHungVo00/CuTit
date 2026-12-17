import { CU_PORTRAIT } from '@vietlearning/ui/cu';
import type { SharingAction } from '@vietlearning/contracts/api/private-event-sharing';

const art = {
  hat: CU_PORTRAIT,
  braids: new URL('../profile/avatar-art/bare-braids.webp', import.meta.url).href,
  bob: new URL('../profile/avatar-art/bare-bob.webp', import.meta.url).href,
  pony: new URL('../profile/avatar-art/bare-pony.webp', import.meta.url).href
};

export function EventChibi({ choice, size = 36 }: { choice: SharingAction['chibi']; size?: number }) {
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: '50%', display: 'grid',
    placeItems: 'center', overflow: 'hidden', background: 'var(--moss)' }}>
    {choice ? <img src={art[choice]} width={size} height={size} alt="" /> :
      <svg viewBox="0 0 24 24"><path d="M5 16C2 5 11 4 20 4c0 9-2 16-12 15M4 20l11-11" /></svg>}
  </span>;
}
