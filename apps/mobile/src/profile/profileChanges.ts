import { send } from '@vietlearning/api-client';
import { AVATAR_NO_CONTENT, ME_AVATAR_PATH } from '@vietlearning/contracts/api/avatar';
import { session } from '../auth/session';

type SavedChange = 'avatarSaved' | 'displayNameSaved';
let pending: { ownerId: string; change: SavedChange } | undefined;

export function rememberProfileSave(ownerId: string, change: SavedChange) {
  pending = { ownerId, change };
}

export function takeProfileSave(ownerId: string | undefined) {
  const saved = pending?.ownerId === ownerId ? pending?.change : undefined;
  pending = undefined;
  return saved;
}

export async function removeProfileAvatar(ownerId: string, signal: AbortSignal) {
  const response = await send('/v1' + ME_AVATAR_PATH, 'DELETE', undefined, signal, undefined, false, {
    getToken: rejected => session.getAccountToken(ownerId, rejected),
  });
  if (response.status !== AVATAR_NO_CONTENT) throw new Error('avatar_remove_failed');
}
