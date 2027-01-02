import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { and, count, desc, eq, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { AdminChatGroupRenameSchema, AdminChatGroupsQuerySchema, AdminChatGroupsSchema } from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { schema } from '../../db/client.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { insertAdminAudit, type Tx } from '../../services/admin/audit.js';
import { AuditLog } from '../../services/audit/audit.js';
import { dissolveConversation } from '../../services/chat/groups.js';
import { safePublish } from '../../services/chat/messages.js';
import type { Guard } from './feedback.js';

const { conversations, conversationMembers } = schema;
const IdParams = z.object({ id: z.guid() });
const activeIn = (cid: string) => and(eq(conversationMembers.conversationId, cid), isNull(conversationMembers.leftAt));
const notFound = () => new GatewayError(404, 'not_found', 'Không có nhóm chat này');

async function lockActiveGroup(tx: Tx, id: string) {
  const [group] = await tx.select({ title: conversations.title }).from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.kind, 'group'))).for('update');
  if (!group) throw notFound();
  const members = await tx.select({ id: conversationMembers.userId }).from(conversationMembers).where(activeIn(id));
  if (!members.length) throw notFound();
  return { group, members: members.map((member) => member.id) };
}

export const adminChatGroupRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { db, bus, clock, audit, guard, settings }) => {
  const owner = { preHandler: guard('owner') };
  const auditEntry = (
    req: FastifyRequest,
    action: 'chat.group_view' | 'chat.group_rename' | 'chat.group_delete',
    id: string | null,
    meta?: Record<string, unknown>
  ) => {
    const ctx = AuditLog.context(req);
    return { actorKind: 'user' as const, actorUserId: req.admin!.userId, action, targetType: 'chat_group', targetId: id, ...(meta ? { meta } : {}), ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent };
  };

  server.get('/chat/groups', owner, async (req, reply) => {
    const q = parseOr400(AdminChatGroupsQuerySchema, req.query, reply);
    if (!q) return reply;
    const cursor = q.cursor === undefined ? undefined : z.guid().safeParse(q.cursor);
    if (cursor && !cursor.success) return reply.status(400).send({ error: 'invalid_request' });
    const d = await db.get();
    const payload = await d.transaction(async (tx) => {
      const rows = await tx.select({ id: conversations.id, title: conversations.title, memberCount: count() }).from(conversations)
        .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, conversations.id), isNull(conversationMembers.leftAt)))
        .where(and(eq(conversations.kind, 'group'), cursor?.data ? lt(conversations.id, cursor.data) : undefined))
        .groupBy(conversations.id, conversations.title).orderBy(desc(conversations.id)).limit(q.limit + 1);
      const items = rows.slice(0, q.limit);
      await insertAdminAudit(tx, auditEntry(req, 'chat.group_view', null, { count: items.length, limit: q.limit, hasCursor: Boolean(cursor?.data) }));
      return { items, nextCursor: rows.length > q.limit ? items.at(-1)!.id : null };
    });
    return respond(AdminChatGroupsSchema, payload);
  });

  server.patch('/chat/groups/:id', owner, async (req, reply) => {
    const params = parseOr400(IdParams, req.params, reply);
    const body = params && parseOr400(AdminChatGroupRenameSchema, req.body, reply);
    if (!params || !body) return reply;
    const limit = (await settings.read()).effective.CHAT_GROUP_TITLE_MAX;
    if (body.title.includes('\u0000') || body.title.length > limit) return reply.status(400).send({ error: 'invalid_request' });
    const members = await (await db.get()).transaction(async (tx) => {
      const current = await lockActiveGroup(tx, params.id);
      if (current.group.title === body.title) return [];
      await tx.update(conversations).set({ title: body.title }).where(eq(conversations.id, params.id));
      await insertAdminAudit(tx, auditEntry(req, 'chat.group_rename', params.id));
      return current.members;
    });
    safePublish(bus, members, { t: 'conv', cid: params.id, change: 'title' });
    return reply.status(204).send();
  });

  server.delete('/chat/groups/:id', owner, async (req, reply) => {
    const params = parseOr400(IdParams, req.params, reply);
    if (!params) return reply;
    const members = await (await db.get()).transaction(async (tx) => {
      const group = await lockActiveGroup(tx, params.id);
      await dissolveConversation(tx, params.id, clock());
      await insertAdminAudit(tx, auditEntry(req, 'chat.group_delete', params.id));
      return group.members;
    });
    for (const id of members) safePublish(bus, [id], { t: 'member', cid: params.id, userId: id, change: 'removed' });
    return reply.status(204).send();
  });
};
