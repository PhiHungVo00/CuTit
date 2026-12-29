import { GatewayRequestError, request } from '@vietlearning/api-client';
import { SyncResponseSchema } from '@vietlearning/contracts/api/account';
import type { VoiceTurnRequest } from '@vietlearning/contracts/api/chat';
import { session, type AuthUser } from '../auth/session';

type Owner = Pick<AuthUser, 'userId' | 'kind'>;
type TurnContext = Pick<VoiceTurnRequest, 'targetDialect' | 'learnerLevel' | 'persona' | 'correctionLevel'>;
type DialectChoice = TurnContext['targetDialect'] | 'all';

const ownerChanged = () => new GatewayRequestError('unauthorized', 'Phiên chưa sẵn sàng');

/** One immutable owner generation per actual turn, including a 401 retry.
 * Settings held on the device can belong to a former learner; do not use
 * them as a replacement for an authenticated owner's profile. */
export function openTurnContext(owner: Owner, parentSignal: AbortSignal) {
  const expected = { userId: owner.userId, kind: owner.kind };
  const controller = new AbortController();
  const signal = controller.signal;
  const abort = () => controller.abort();
  parentSignal.addEventListener('abort', abort, { once: true });
  const off = session.onUserChange(abort);
  if (parentSignal.aborted) abort();

  function assertActive() {
    if (signal.aborted || session.blockedReason()) throw ownerChanged();
  }

  async function assertCurrent() {
    assertActive();
    const current = await cancellable(session.info());
    assertActive();
    if (!current || current.userId !== expected.userId || current.kind !== expected.kind) throw ownerChanged();
  }

  async function token(rejected?: string) {
    await assertCurrent();
    const value = await cancellable(session.getUserToken(expected, rejected));
    await assertCurrent();
    return value;
  }

  /** The normal sync flight can still finish safely for its own owner. A
   * cancelled turn must not wait for it or use its result. */
  function cancellable<T>(work: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const stopped = () => { done(); reject(ownerChanged()); };
      const done = () => signal.removeEventListener('abort', stopped);
      signal.addEventListener('abort', stopped, { once: true });
      if (signal.aborted) stopped();
      work.then(value => { done(); resolve(value); }, error => { done(); reject(error); });
    });
  }

  let readFlight: Promise<TurnContext> | undefined;
  function read(scenarioDialect?: DialectChoice): Promise<TurnContext> {
    return readFlight ??= (async () => {
      await assertCurrent();
      // Send the existing durable, owner-bound settings/profile updates first.
      // This is ordinary sync, not a synthetic profile or consent event.
      const { flush } = require('../sync/syncEngine') as typeof import('../sync/syncEngine');
      if (!(await cancellable(flush()))) throw ownerChanged();
      await assertCurrent();
      // A drained queue needs no pull, and flush returns only a boolean.
      // Read the actual, current owner snapshot
      // without applying it or resending any event, and never cache across turns.
      const { snapshot } = await cancellable(request('/v1/sync', {
        method: 'POST', body: { events: [] }, schema: SyncResponseSchema, signal, getToken: token,
      }));
      await assertCurrent();
      if (snapshot.userId !== expected.userId) throw ownerChanged();
      const prefs = snapshot.preferences;
      const persona = prefs?.persona ?? 'be_cu_tit';
      // Only these two personas have an established tutor meaning. Unknown
      // imported values are not silently replaced by another personality.
      if (persona !== 'be_cu_tit' && persona !== 'co_giao') {
        throw new GatewayRequestError('contract', 'Cài đặt gia sư không hợp lệ');
      }
      return {
        targetDialect: scenarioDialect && scenarioDialect !== 'all'
          ? scenarioDialect : prefs?.dialect ?? snapshot.profile?.dialect ?? 'north',
        learnerLevel: snapshot.profile?.level ?? 1,
        persona,
        correctionLevel: prefs?.correctionLevel ?? 'gentle',
      };
    })();
  }

  return {
    signal, assertActive, assertCurrent, token, read,
    close() {
      off();
      parentSignal.removeEventListener('abort', abort);
      abort();
    },
  };
}
