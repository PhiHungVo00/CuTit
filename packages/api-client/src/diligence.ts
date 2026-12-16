import {
  DILIGENCE_POLICY, DiligenceState, DiligenceTotals, DiligenceRun, DiligenceResult,
  type BeginRun, type FinishRun
} from '@vietlearning/contracts/api/diligence';
import { request } from './index.js';
import { getAuthSession } from './session.js';

const path = '/v1/diligence';
/** Lần làm bài và lựa chọn chỉ thuộc tài khoản đã mở chúng, kể cả sau khi làm mới token. */
export async function diligenceAccount() {
  const auth = getAuthSession();
  const user = await auth.info();
  if (user?.kind !== 'account') return null;
  const getToken = (rejected?: string) => auth.getAccountToken(user.userId, rejected);
  return {
    state: (signal?: AbortSignal) => request(path, { schema: DiligenceState, getToken, signal }),
    choose: (share: boolean, revision: string | null, signal?: AbortSignal) => request(path + '/choice', {
      schema: DiligenceState, getToken, signal, body: { policy: DILIGENCE_POLICY, share, revision }
    }),
    compare: (friendshipId: string, signal?: AbortSignal) => request(path + '/compare', {
      schema: DiligenceTotals, getToken, signal, body: { friendshipId }
    }),
    start: (body: BeginRun) => request(path + '/start', { schema: DiligenceRun, getToken, body }),
    finish: (body: FinishRun) => request(path + '/finish', { schema: DiligenceResult, getToken, body })
  };
}
