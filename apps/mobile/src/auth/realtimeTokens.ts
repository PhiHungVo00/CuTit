/** Gia hạn đúng token của socket, kể cả khi REST đã lấy token mới cho cùng tài khoản. */
export function realtimeTokens(
  readToken: (rejected?: string) => Promise<string>,
  isCurrent: () => boolean,
) {
  let lastToken: string | undefined;

  const resolveToken = async (rejected?: string) => {
    if (!isCurrent()) return null;
    const token = await readToken(rejected);
    if (!isCurrent()) return null;
    lastToken = token;
    return token;
  };

  return {
    getToken: () => resolveToken(),
    refreshToken: () => resolveToken(lastToken),
  };
}
