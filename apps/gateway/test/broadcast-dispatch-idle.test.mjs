import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { schema } from '../dist/db/client.js';
import { createBroadcastDispatchJob } from '../dist/jobs/broadcastDispatch.js';
import { adminSettingsRoutes } from '../dist/routes/admin/settings.js';
import { purgeOldBroadcastDeliveries } from '../dist/services/push/broadcasts.js';
import { bearer, codeFor, createAdmin, enrollFully, makeAdminApp, registerUser } from './admin-helpers.mjs';
import { testDbProvider } from './helpers.mjs';

const log = { warn() {}, info() {}, error() {}, debug() {}, fatal() {}, trace() {}, child() { return log; } };

const sampleDraft = {
  titleVi: 'Tin thử rảnh',
  bodyVi: 'Kiểm tra job gửi thông báo ngủ khi không có việc.',
  titleEn: 'Idle test',
  bodyEn: 'Check broadcast dispatch job sleeps when idle.',
  targetPath: '/luyen-tap-chung',
  localeFilter: 'all'
};

function makeFakePush() {
  const sent = [];
  const provider = {
    name: 'fake-fcm',
    async send(tokens, msg, consents) {
      sent.push({ tokens: [...tokens], msg, consents: consents ? new Map(consents) : undefined });
      return { invalid: [], retry: [], config: 0 };
    }
  };
  return { provider, sent };
}

async function setup(t, opts = {}) {
  const fake = makeFakePush();
  const ctx = await makeAdminApp({
    CHAT_ENABLED: 'true',
    PUSH_PROVIDER: 'fcm',
    MIN_ANNOUNCEMENT_BUILD: '1000060',
    BROADCAST_MAX_PER_DAY: '5'
  }, { // Ca giả lập setTimeout phải dùng PGlite: giả timer làm treo kết nối Postgres thật
    ...(opts.memory ? {} : { dbp: testDbProvider() }),
    push: { provider: fake.provider } });
  t.after(() => ctx.close());

  const db = await ctx.dbp.get();
  await createAdmin(ctx, 'iowner', 'owner');
  const owner = await enrollFully(ctx, 'iowner');
  const headers = bearer(owner.accessToken);
  const totpNext = () => {
    ctx.advance(31_000);
    return codeFor(owner.secret, ctx.state.now);
  };

  /** Đếm số lần job chạm DB; failNext = số lần get() kế tiếp sẽ ném lỗi */
  const counter = { calls: 0, failNext: 0 };
  const counted = {
    get: async () => {
      counter.calls += 1;
      if (counter.failNext > 0) {
        counter.failNext -= 1;
        throw new Error('db down');
      }
      return ctx.dbp.get();
    }
  };
  const flags = { push: true, broadcast: true };
  const job = createBroadcastDispatchJob({
    db: counted,
    provider: opts.provider === undefined ? fake.provider : opts.provider,
    minAppBuild: 1000060,
    pushEnabled: async () => flags.push,
    broadcastEnabled: async () => flags.broadcast,
    log,
    now: ctx.clock
  });

  async function addLearner(name, suffix) {
    const u = await registerUser(ctx, name);
    const token = 't'.repeat(28) + suffix;
    const res = await ctx.app.inject({
      method: 'PUT',
      url: '/v1/push/announcements',
      headers: bearer(u.appAccessToken),
      payload: {
        optIn: true,
        consentId: randomUUID(),
        token,
        platform: 'android',
        appBuild: 1000060,
        locale: 'vi',
        announcementCapable: true
      }
    });
    assert.equal(res.statusCode, 204, res.body);
    return { user: u, token };
  }

  async function confirmBroadcast({ mode = 'now', scheduledAt } = {}) {
    const draftRes = await ctx.app.inject({
      method: 'POST',
      url: '/admin/v1/broadcasts',
      headers,
      payload: sampleDraft
    });
    assert.equal(draftRes.statusCode, 201, draftRes.body);
    const draft = draftRes.json();
    const previewRes = await ctx.app.inject({
      method: 'POST',
      url: `/admin/v1/broadcasts/${draft.id}/preview`,
      headers
    });
    assert.equal(previewRes.statusCode, 200, previewRes.body);
    const confirmRes = await ctx.app.inject({
      method: 'POST',
      url: `/admin/v1/broadcasts/${draft.id}/confirm`,
      headers,
      payload: {
        mode,
        ...(scheduledAt ? { scheduledAt } : {}),
        expectedCount: previewRes.json().audienceEstimate,
        code: totpNext()
      }
    });
    assert.equal(confirmRes.statusCode, 200, confirmRes.body);
    return confirmRes.json();
  }

  const row = async (id) => (await db.select().from(schema.pushBroadcasts).where(eq(schema.pushBroadcasts.id, id)))[0];
  return { ctx, db, fake, job, counter, flags, headers, addLearner, confirmBroadcast, row };
}

/** Bản đọc cài đặt thật, đúng hợp đồng, để dựng riêng route cài đặt */
async function settingsSnapshot(t) {
  const { ctx, headers } = await setup(t);
  const res = await ctx.app.inject({ method: 'GET', url: '/admin/v1/settings', headers });
  assert.equal(res.statusCode, 200, res.body);
  return res.json();
}

test('Worker rảnh chỉ chạm DB một lần khi khởi động', async (t) => {
  const { job, counter } = await setup(t);
  assert.equal(await job.runIfNeeded(), true);
  assert.equal(counter.calls, 1);
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(counter.calls, 1);
});

test('Không có provider thì không bao giờ chạm DB', async (t) => {
  const { job, counter } = await setup(t, { provider: null });
  assert.equal(await job.runIfNeeded(), false);
  job.wake();
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(counter.calls, 0);
});

test('Xác nhận gửi ngay đánh thức worker trên app rồi ngủ lại', async (t) => {
  const { ctx, fake, addLearner, confirmBroadcast, row } = await setup(t);
  const job = ctx.app.broadcastJob;
  assert.ok(job);
  assert.equal(await job.runIfNeeded(), true);
  assert.equal(await job.runIfNeeded(), false);

  const { token } = await addLearner('idle_now', '01');
  const item = await confirmBroadcast({ mode: 'now' });

  assert.equal(await job.runIfNeeded(), true);
  assert.equal((await row(item.id)).status, 'sent');
  assert.deepEqual(fake.sent.flatMap((c) => c.tokens), [token]);
  assert.equal(await job.runIfNeeded(), false);
});

test('Hẹn giờ gửi đánh thức worker, ngủ tới đúng mốc rồi mới gửi', async (t) => {
  const { ctx, fake, addLearner, confirmBroadcast, row } = await setup(t);
  const job = ctx.app.broadcastJob;
  assert.equal(await job.runIfNeeded(), true);
  assert.equal(await job.runIfNeeded(), false);

  const { token } = await addLearner('idle_sched', '02');
  const scheduledAt = new Date(ctx.clock().getTime() + 5 * 60_000).toISOString();
  const item = await confirmBroadcast({ mode: 'schedule', scheduledAt });

  // Phải được hook onResponse đánh thức để nạp mốc hẹn mới
  assert.equal(await job.runIfNeeded(), true);
  assert.equal((await row(item.id)).status, 'scheduled');
  assert.equal(fake.sent.length, 0);

  // Trước mốc hẹn: ngủ hẳn, không chạy
  ctx.advance(4 * 60_000);
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(fake.sent.length, 0);

  // Tới mốc hẹn: gửi rồi ngủ lại
  ctx.advance(60_000);
  assert.equal(await job.runIfNeeded(), true);
  assert.equal((await row(item.id)).status, 'sent');
  assert.deepEqual(fake.sent.flatMap((c) => c.tokens), [token]);
  assert.equal(await job.runIfNeeded(), false);
});

test('Đánh thức giữa lượt quét giữ thêm một lượt', async (t) => {
  const { job, counter } = await setup(t);
  const pending = job.runIfNeeded();
  job.wake();
  assert.equal(await pending, true);
  assert.equal(await job.runIfNeeded(), true);
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(counter.calls, 2);
});

test('Phục hồi lô sending dở sau restart (cả lease còn hạn lẫn hết hạn)', async (t) => {
  const { ctx, db, fake, job, counter, addLearner, confirmBroadcast, row } = await setup(t);
  const { token } = await addLearner('idle_recover', '03');
  const item = await confirmBroadcast({ mode: 'now' });

  // Giả lập gateway crash khi đang sending, lease còn 60 giây
  await db.update(schema.pushBroadcasts).set({
    status: 'sending',
    startedAt: new Date(ctx.clock().getTime() - 10_000),
    leaseUntil: new Date(ctx.clock().getTime() + 60_000)
  }).where(eq(schema.pushBroadcasts.id, item.id));

  assert.equal(await job.runIfNeeded(), true);
  assert.equal(counter.calls, 1);
  assert.equal((await row(item.id)).status, 'sending');
  assert.equal(fake.sent.length, 0);

  // Trong thời gian lease chưa hết: không chạm DB
  ctx.advance(30_000);
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(counter.calls, 1);

  // Hết lease: tự phục hồi và gửi xong rồi ngủ lại
  ctx.advance(30_001);
  assert.equal(await job.runIfNeeded(), true);
  assert.equal(counter.calls, 2);
  assert.equal((await row(item.id)).status, 'sent');
  assert.deepEqual(fake.sent.flatMap((c) => c.tokens), [token]);
  assert.equal(await job.runIfNeeded(), false);
});

test('Lỗi DB giữ worker thức để thử lại', async (t) => {
  const { job, counter } = await setup(t);
  counter.failNext = 1;
  await assert.rejects(job.runIfNeeded(), /db down/);
  assert.equal(await job.runIfNeeded(), true);
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(counter.calls, 2);
});

test('Cờ tắt khi có việc đến hạn không quay vòng sát 0ms', async (t) => {
  const { flags, fake, job, counter, confirmBroadcast, addLearner } = await setup(t, { memory: true });
  await addLearner('idle_flag', '04');
  await confirmBroadcast({ mode: 'now' });
  flags.broadcast = false;

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stop = job.start();
  const flush = async () => {
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    t.mock.timers.tick(0);
    await flush();
    assert.equal(counter.calls, 1);

    // Sau 5 giây không bị lặp lại 0ms
    t.mock.timers.tick(5_000);
    await flush();
    assert.equal(counter.calls, 1);

    // Suốt lúc tắt không đánh thức DB mỗi 30 giây (Neon cần 5 phút rảnh để ngủ)
    t.mock.timers.tick(29 * 60_000);
    await flush();
    assert.equal(counter.calls, 1);

    // Lưới đỡ: 30 phút thử lại một lần
    t.mock.timers.tick(60_000);
    await flush();
    assert.equal(counter.calls, 2);

    // Bật lại công tắc: gửi ngay, không đợi mốc 30 phút
    flags.broadcast = true;
    job.wake();
    t.mock.timers.tick(0);
    for (let i = 0; i < 200 && fake.sent.length === 0; i++) await flush();
    assert.equal(fake.sent.length, 1);
  } finally {
    await stop();
  }
});

test('Đổi công tắc thông báo ở trang quản trị thì đánh thức job; đổi mục khác thì không', async (t) => {
  let kicks = 0;
  const server = Fastify();
  t.after(() => server.close());
  const snapshot = await settingsSnapshot(t);
  await server.register(adminSettingsRoutes, {
    settings: { read: async () => snapshot, invalidKey: () => undefined, update: async () => snapshot },
    guard: () => async (req) => { req.admin = { userId: 'owner' }; },
    audit: { hashIp: () => 'x' },
    kickBroadcasts: () => { kicks += 1; }
  });
  const put = (payload) => server.inject({ method: 'PUT', url: '/settings', payload });
  for (const [payload, expected] of [[{ broadcastPush: null }, 1], [{ push: false }, 2], [{ tutor: false }, 2]]) {
    const res = await put(payload);
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(kicks, expected);
  }
});

test('Timer chỉ đặt hẹn khi còn việc, không truy vấn khi rảnh và dừng sạch', async (t) => {
  const { ctx, fake, job, counter, addLearner, confirmBroadcast, row } = await setup(t, { memory: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stop = job.start();
  const flush = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  try {
    // Khởi động nạp một lần rồi ngủ hẳn
    t.mock.timers.tick(0);
    await flush();
    assert.equal(counter.calls, 1);

    // Rảnh 1 ngày: 0 truy vấn thêm
    t.mock.timers.tick(24 * 3600_000);
    await flush();
    assert.equal(counter.calls, 1);

    // Hẹn gửi sau 5 phút, đánh thức worker
    const { token } = await addLearner('idle_timer', '05');
    const scheduledAt = new Date(ctx.clock().getTime() + 5 * 60_000).toISOString();
    const item = await confirmBroadcast({ mode: 'schedule', scheduledAt });
    job.wake();
    t.mock.timers.tick(0);
    await flush();
    assert.equal(counter.calls, 2);
    assert.equal(fake.sent.length, 0);

    // 4 phút đầu: không truy vấn thêm
    ctx.advance(4 * 60_000);
    t.mock.timers.tick(4 * 60_000);
    await flush();
    assert.equal(counter.calls, 2);

    // Đúng mốc 5 phút: gửi 1 lần rồi ngủ lại
    ctx.advance(60_000);
    t.mock.timers.tick(60_000);
    await flush();
    assert.equal(counter.calls, 3);
    assert.equal((await row(item.id)).status, 'sent');
    assert.deepEqual(fake.sent.flatMap((c) => c.tokens), [token]);

    // Sau khi gửi xong: rảnh 1 ngày nữa không có truy vấn nào
    t.mock.timers.tick(24 * 3600_000);
    await flush();
    assert.equal(counter.calls, 3);
  } finally {
    await stop();
  }

  job.wake();
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(counter.calls, 3);
});

test('Dọn sổ giao hàng cũ không tự đánh thức job hay truy vấn DB qua job', async (t) => {
  const { ctx, db, job, counter } = await setup(t);
  assert.equal(await job.runIfNeeded(), true);
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(counter.calls, 1);

  ctx.advance(15 * 86_400_000);
  await purgeOldBroadcastDeliveries(db, ctx.clock());
  assert.equal(await job.runIfNeeded(), false);
  assert.equal(counter.calls, 1);
});
