import type { FastifyInstance } from 'fastify';
import { WsCloseCode } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { announceErased } from '../chat/accountPurge.js';
import { eraseAccount } from './lifecycle.js';

export async function leaveCallsForDeletion(server: FastifyInstance, userId: string): Promise<void> {
  await server.calls.leaveAll(userId).catch((err: unknown) => server.log.warn({ err }, 'leave calls on account deletion failed'));
}

export async function deleteAccountNow(
  server: FastifyInstance,
  { db, blob, pipeline, bus }: Pick<RouteDeps, 'db' | 'blob' | 'pipeline' | 'bus'>,
  userId: string,
  now: Date,
  opts?: Parameters<typeof eraseAccount>[4]
): Promise<boolean> {
  const d = await db.get();
  await leaveCallsForDeletion(server, userId);
  const { erased, groups } = await eraseAccount(d, blob, userId, now, opts);
  pipeline.forgetUser(userId);
  server.realtime.closeUser(userId, WsCloseCode.forbidden);
  announceErased(bus, userId, groups);
  return erased;
}
