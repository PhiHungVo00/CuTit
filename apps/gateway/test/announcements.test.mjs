import test from 'node:test';
import assert from 'node:assert/strict';
import { ANNOUNCEMENTS_PATH, AnnouncementListResponseSchema } from '@vietlearning/contracts/api/broadcasts';
import { schema } from '../dist/db/client.js';
import { bearer, makeAdminApp } from './admin-helpers.mjs';
import { testDbProvider } from './helpers.mjs';

test('learner inbox lists only sent broadcasts for all languages, newest first', async (t) => {
  const ctx = await makeAdminApp({}, { dbp: testDbProvider() });
  t.after(() => ctx.close());
  const { app, dbp } = ctx;
  assert.equal((await app.inject(ANNOUNCEMENTS_PATH)).statusCode, 401);
  const guest = await app.inject({ method: 'POST', url: '/v1/auth/guest' });
  assert.equal(guest.statusCode, 200);
  const list = () => app.inject({ url: ANNOUNCEMENTS_PATH, headers: bearer(guest.json().accessToken) });
  assert.deepEqual((await list()).json(), { items: [] });

  const db = await dbp.get();
  const content = {
    titleVi: 'Tin mới', bodyVi: 'Có thêm bài học.',
    titleEn: 'News', bodyEn: 'New lessons are available.',
    targetPath: '/luyen-tap-chung'
  };
  const earlier = new Date('2026-12-28T04:00:00Z');
  const later = new Date('2026-12-29T04:00:00Z');
  const [old, newest] = await db.insert(schema.pushBroadcasts).values([
    { ...content, status: 'sent', sentAt: earlier, sentCount: 2 },
    { ...content, status: 'sent', sentAt: later, sentCount: 2 },
    { ...content, status: 'sent', sentAt: later, sentCount: 1, localeFilter: 'vi' },
    { ...content, status: 'sent', sentAt: later, sentCount: 1, localeFilter: 'en' },
    { ...content, status: 'sent', sentAt: later, sentCount: 0 },
    { ...content, status: 'draft' },
    { ...content, status: 'scheduled', scheduledAt: later },
    { ...content, status: 'sending' },
    { ...content, status: 'cancelled' },
    { ...content, status: 'failed' }
  ]).returning({ id: schema.pushBroadcasts.id });

  const response = await list();
  assert.equal(response.statusCode, 200, response.body);
  assert.match(response.headers['cache-control'], /private, no-store/);
  assert.deepEqual(AnnouncementListResponseSchema.parse(response.json()), {
    items: [
      { ...content, id: newest.id, sentAt: later.toISOString() },
      { ...content, id: old.id, sentAt: earlier.toISOString() }
    ]
  });
});
