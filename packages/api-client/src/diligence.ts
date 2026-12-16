import {
  DILIGENCE_POLICY, DiligenceReady, DiligencePairState, DiligenceRun, DiligenceResult,
  type BeginRun, type FinishRun, type ShareChoice
} from '@vietlearning/contracts/api/diligence';
import { request } from './index.js';
import { getAuthSession } from './session.js';

const path = '/v1/diligence';
export async function diligenceAccount() {
  const auth = getAuthSession();
  const user = await auth.info();
  if (user?.kind !== 'account' || auth.blockedReason()) return null;
  const getToken = (rejected?: string) => auth.getAccountToken(user.userId, rejected);
  return {
    ready: (signal?: AbortSignal, list = false) => request(list ? path + '?list=1' : path, { schema: DiligenceReady, getToken, signal }),
    choose: (body: Omit<ShareChoice, 'policy'>, signal?: AbortSignal) => request(path + '/choice', {
      schema: DiligencePairState, getToken, signal, body: { ...body, policy: DILIGENCE_POLICY }
    }),
    pair: (friendshipId: string, signal?: AbortSignal) => request(path + '/pair', {
      schema: DiligencePairState, getToken, signal, body: { friendshipId }
    }),
    start: (body: BeginRun) => request(path + '/start', { schema: DiligenceRun, getToken, body }),
    finish: (body: FinishRun) => request(path + '/finish', { schema: DiligenceResult, getToken, body })
  };
}
