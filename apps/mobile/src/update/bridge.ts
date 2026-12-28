import { APP_CHANNEL, RnUpdateRequiredErrorSchema, type RnAppChannel } from './schema';

export interface UpdateRequiredInfo {
  minBuild: number;
  channel: RnAppChannel;
}

type Listener = (info: UpdateRequiredInfo) => void;

const listeners = new Set<Listener>();
let pending: UpdateRequiredInfo | null = null;

/** Kênh thông báo 426 / 4426 tách riêng để không tạo import vòng giữa session/chat/update. */
export function onUpdateRequired(listener: Listener): () => void {
  listeners.add(listener);
  if (pending) listener(pending);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyUpdateRequired(info: { minBuild: number; channel?: string }): void {
  if (!Number.isSafeInteger(info.minBuild) || info.minBuild < 0) return;
  // This bridge belongs to the RN app. Never reinterpret another distribution
  // channel (or an unrecognized value) as a production RN update requirement.
  if (info.channel !== APP_CHANNEL) return;
  const normalized: UpdateRequiredInfo = { minBuild: info.minBuild, channel: APP_CHANNEL };
  pending = normalized;
  for (const listener of [...listeners]) {
    try {
      listener(normalized);
    } catch {
      // Lỗi giao diện không được làm sập đường gọi mạng.
    }
  }
}

export function handleUpdateRequiredBody(details: unknown): boolean {
  const parsed = RnUpdateRequiredErrorSchema.safeParse(details);
  if (!parsed.success || parsed.data.channel !== APP_CHANNEL) return false;
  notifyUpdateRequired({ minBuild: parsed.data.minBuild, channel: parsed.data.channel });
  return true;
}

export function clearPendingUpdateRequired(): void {
  pending = null;
}
