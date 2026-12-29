import {
  DILIGENCE_POLICY, DiligenceState, DiligenceTotals, DiligenceRun, DiligenceResult,
  type BeginRun, type ResumeRun, type FinishRun
} from '@vietlearning/contracts/api/verifiedXp';
import { DiligenceResult as ToneResult } from '@vietlearning/contracts/api/diligence';
import { request } from './index.js';
import { getAuthSession } from './session.js';

const path = '/v1/diligence/xp';
/** Lần làm bài và lựa chọn chỉ thuộc tài khoản đã mở chúng, kể cả sau khi làm mới token. */
export async function verifiedXpAccount(expectedUserId?: string) {
  const auth = getAuthSession();
  const user = await auth.info();
  if (user?.kind !== 'account' || (expectedUserId !== undefined && user.userId !== expectedUserId)) return null;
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
    resume: (body: ResumeRun, signal?: AbortSignal) => request(path + '/resume', { schema: DiligenceRun, getToken, body, signal }),
    finish: (body: FinishRun) => request(path + '/finish', { schema: DiligenceResult, getToken, body }),
    async tone(run: string, slot: number, wav: ArrayBuffer, stillAllowed: () => boolean, signal: AbortSignal) {
      if (!stillAllowed() || signal.aborted) return;
      const body = new FormData();
      body.append('run', run);
      body.append('slot', String(slot));
      body.append('audio', new Blob([wav], { type: 'audio/wav' }), 'tone.wav');
      return request('/v1/diligence/tone', {
        schema: ToneResult, body, signal,
        getToken: async (rejected) => {
          const token = await getToken(rejected);
          if (!stillAllowed()) throw new DOMException('Voice consent revoked', 'AbortError');
          return token;
        }
      });
    }
  };
}
