export type ServiceState = 'up' | 'down' | 'unknown';
export interface Status {
  server: ServiceState;
  db: ServiceState;
}

/** Máy chủ có thể đang ngủ dậy (Neon) nên chờ rộng tay */
const TIMEOUT_MS = 10_000;

async function probe(url: string, fetcher: typeof fetch): Promise<Response | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    return await fetcher(url, { cache: 'no-store', signal: stop.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Gọi hai điểm kiểm công khai của Gateway. Chỉ kết luận "lỗi" khi chắc; phản hồi lạ là "chưa rõ". */
export async function checkStatus(base: string, fetcher: typeof fetch = (u, i) => fetch(u, i)): Promise<Status> {
  const [server, db] = await Promise.all([probe(`${base}/healthz`, fetcher), probe(`${base}/healthz/db`, fetcher)]);
  const serverState: ServiceState = !server ? 'down' : server.ok ? 'up' : server.status >= 500 ? 'down' : 'unknown';
  if (serverState !== 'up' || !db) return { server: serverState, db: 'unknown' };
  const body = (await db.json().catch(() => null)) as { status?: string } | null;
  const dbState: ServiceState = db.ok && body?.status === 'healthy' ? 'up' : body?.status === 'db_unavailable' ? 'down' : 'unknown';
  return { server: serverState, db: dbState };
}
