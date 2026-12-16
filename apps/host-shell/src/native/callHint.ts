// Chỉ giữ một cặp mã trong RAM đến lúc mở màn. Tên và ảnh do API của chính tài khoản trả về.
let hint: { owner: string; callId: string; conversationId: string; until: number } | undefined;
let version = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function clearCallHint(): void {
  version++;
  hint = undefined;
  clearTimeout(timer);
}

export async function captureCallHint(callId: string, conversationId: string, owner: () => Promise<string | null>): Promise<boolean> {
  clearCallHint();
  const mine = version;
  const id = await owner().catch(() => null);
  if (!id || mine !== version) return false;
  rememberCallHint(callId, conversationId, id);
  return true;
}

// Lời mời từ WS đã qua cổng truy cập: chỉ chuyển hai mã qua bộ nhớ của đúng tài khoản.
export function rememberCallHint(callId: string, conversationId: string, owner: string): void {
  clearCallHint();
  if (!owner || !conversationId) return;
  hint = { callId, conversationId, owner, until: Date.now() + 45_000 };
  timer = setTimeout(clearCallHint, 45_000);
}

export function takeCallHint(callId: string | undefined, owner: string | null): string | undefined {
  const current = hint;
  if (!current) return undefined;
  clearCallHint();
  return callId === current.callId && owner === current.owner && current.until > Date.now() ? current.conversationId : undefined;
}
