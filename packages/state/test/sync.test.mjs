import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLandingLanguage } from '../dist/landing.js';
import { learnerStore } from '../dist/index.js';
import { startSync, getSyncEngine, enqueueSyncEvent, SYNC_STORAGE_KEY } from '../dist/sync.js';

const USER = '00000000-0000-4000-8000-000000000001';
const s = () => learnerStore.getState();

const memStorage = () => {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const emptySnap = (extra = {}) => ({
  userId: USER,
  profile: null,
  preferences: null,
  srs: [],
  attempts: [],
  activity: {},
  consents: [],
  xp: { total: 0, byDay: {} },
  lessons: [],
  achievements: [],
  ...extra
});

/** Transport giả: ghi lại các lô; `fail` = ném lỗi mạng; trả accepted = mọi id */
function fakeTransport(snap = () => emptySnap()) {
  const t = {
    batches: [],
    fail: false,
    async push(events) {
      if (t.fail) throw Object.assign(new Error('offline'), { kind: 'offline' });
      t.batches.push(events);
      return { accepted: events.map((e) => e.clientEventId), duplicates: [], snapshot: snap() };
    }
  };
  return t;
}

const start = (transport, storage = memStorage(), hasAccount = false) => ({
  storage,
  engine: startSync({ transport, storage, hasAccount: async () => hasAccount, debounceMs: 60_000 })
});

test.beforeEach(() => {
  getSyncEngine()?.stop();
  s().reset();
});
test.after(() => getSyncEngine()?.stop());

test('Link từ trang giới thiệu đặt ngôn ngữ khi người học chưa tự chọn, và được gửi lên tài khoản', async () => {
  const other = s().preferences.uiLanguage === 'en' ? 'vi' : 'en';
  const tr = fakeTransport();
  const { engine } = start(tr);
  applyLandingLanguage(other);
  assert.equal(s().preferences.uiLanguage, other);
  await engine.flush();
  assert.equal(tr.batches[0].find((e) => e.type === 'preferences.set').preferences.uiLanguage, other);
});

test('Link từ trang giới thiệu không đổi ngôn ngữ đã tự chọn trong app hoặc lấy từ tài khoản', async () => {
  s().setPreferences({ uiLanguage: 'vi' });
  applyLandingLanguage('en');
  assert.equal(s().preferences.uiLanguage, 'vi');

  s().reset();
  const other = s().preferences.uiLanguage === 'en' ? 'vi' : 'en';
  const mine = s().preferences.uiLanguage;
  const { engine } = start(fakeTransport(() => emptySnap({ preferences: { ...s().preferences, uiLanguage: other } })));
  await engine.flush({ pull: true });
  assert.equal(s().preferences.uiLanguage, other);
  applyLandingLanguage(mine);
  assert.equal(s().preferences.uiLanguage, other);
});

test('Thay đổi trên máy => sự kiện trong hàng đợi; một lần gửi có srs.upsert + preferences.set (đã gộp)', async () => {
  const tr = fakeTransport();
  const { engine } = start(tr);
  s().addCard({ itemRef: 'dialect:d1', front: 'ngô', back: 'bắp', source: 'dialect' });
  s().setPreferences({ speed: 1.25 });
  s().setPreferences({ speed: 1.5 }); // gộp: chỉ giữ bản mới nhất
  assert.equal(engine.status().pending, 2);
  assert.equal(await engine.flush(), true);
  assert.equal(tr.batches.length, 1);
  const types = tr.batches[0].map((e) => e.type).sort();
  assert.deepEqual(types, ['preferences.set', 'srs.upsert']);
  assert.equal(tr.batches[0].find((e) => e.type === 'preferences.set').preferences.speed, 1.5);
  assert.equal(engine.status().pending, 0);
  assert.ok(engine.status().lastSyncAt);
});

test('Mất mạng: hàng đợi còn nguyên, tắt app mở lại (engine mới, cùng storage) vẫn còn rồi gửi đúng một lần', async () => {
  const tr = fakeTransport();
  const { engine, storage } = start(tr);
  s().addCard({ itemRef: 'x:1', front: 'a', back: 'b', source: 'drill' });
  s().addStudyTime(90, new Date('2026-11-17T09:00:00'));
  tr.fail = true;
  assert.equal(await engine.flush(), false);
  assert.equal(engine.status().error, 'offline');
  assert.equal(engine.status().pending, 2);
  engine.stop();

  tr.fail = false;
  const again = start(tr, storage).engine;
  assert.equal(again.status().pending, 2, 'hàng đợi lưu bền qua lần khởi động lại');
  await again.flush();
  const sent = tr.batches.flat();
  assert.deepEqual(sent.map((e) => e.type).sort(), ['activity.set', 'srs.upsert']);
  assert.equal(sent.find((e) => e.type === 'activity.set').day, '2026-11-17');
  assert.equal(again.status().pending, 0);
});

test('Máy mới khôi phục: mặc định trên máy KHÔNG thành sự kiện; dữ liệu server thay dữ liệu máy', async () => {
  const card = (k) => ({ itemRef: `dialect:${k}`, front: k, back: k, source: 'dialect', ease: 250, intervalDays: 6, repetitions: 2, dueAt: '2026-12-01T00:00:00.000Z' });
  const tr = fakeTransport(() =>
    emptySnap({
      profile: { onboarded: true, level: 3, goal: 'travel', nativeLang: 'ko', dialect: 'south' },
      srs: ['a', 'b', 'c'].map(card),
      activity: { '2026-11-16': 600 }
    })
  );
  const { engine } = start(tr, memStorage(), true);
  let switched = false;
  await engine.pullAndReplace(async () => {
    switched = true;
  });
  assert.equal(switched, true);
  assert.deepEqual(Object.keys(s().srs).sort(), ['dialect:a', 'dialect:b', 'dialect:c']);
  assert.equal(s().profile.level, 3);
  assert.equal(s().preferences.dialect, 'north', 'server chưa có tùy chỉnh => giữ của máy');
  assert.equal(s().activity['2026-11-16'], 600);
  const sentTypes = tr.batches.flat().map((e) => e.type);
  assert.ok(!sentTypes.includes('profile.set') && !sentTypes.includes('preferences.set'), `không đẩy mặc định: ${sentTypes}`);
  assert.equal(engine.status().pending, 0, 'áp ảnh chụp không sinh sự kiện vọng lại');
});

test('Hồ sơ đồng bộ giữ lựa chọn Nhập môn trên máy cho cùng tài khoản', async () => {
  const serverProfile = { onboarded: true, level: 2, goal: 'daily', nativeLang: 'en', dialect: 'north' };
  const tr = fakeTransport(() => emptySnap({ profile: serverProfile }));
  const { engine } = start(tr);
  s().completeOnboarding({ level: 2, goal: 'daily', nativeLang: 'en', dialect: 'north', skipIntro: true });

  assert.equal(await engine.flush(), true);
  assert.equal(s().profile.skipIntro, true);
  assert.deepEqual(tr.batches.flat().find((event) => event.type === 'profile.set')?.profile, serverProfile);

  await engine.pullAndReplace(async () => {});
  assert.equal(s().profile.skipIntro, false);
});

test('Khôi phục thất bại (mã sai): dữ liệu và hàng đợi của tài khoản hiện tại giữ nguyên', async () => {
  const tr = fakeTransport();
  const { engine } = start(tr);
  s().addCard({ itemRef: 'keep:1', front: 'a', back: 'b', source: 'drill' });
  await assert.rejects(
    engine.pullAndReplace(async () => {
      throw new Error('invalid_recovery_code');
    })
  );
  assert.equal(engine.status().pending, 1);
  assert.ok(s().srs['keep:1']);
  assert.equal(tr.batches.length, 0);
});

test('Lượt làm bài: mảng đã đầy 1000 vẫn chỉ gửi lượt mới (con trỏ thời gian, không theo chỉ số)', async () => {
  const base = Date.parse('2026-11-01T00:00:00Z');
  for (let i = 0; i < 1000; i++) s().recordAttempt('drill', i % 2 === 0, undefined, new Date(base + i * 1000));
  const tr = fakeTransport();
  const { engine } = start(tr);
  await engine.flush();
  assert.equal(tr.batches.flat().filter((e) => e.type === 'attempt.add').length, 1000, 'dữ liệu cũ chưa đồng bộ được tải lên hết');
  tr.batches.length = 0;
  s().recordAttempt('sentence', true, 80, new Date(base + 2_000_000));
  assert.equal(s().attempts.length, 1000);
  await engine.flush();
  const sent = tr.batches.flat();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].attempt.skill, 'sentence');
});

test('Xóa tài khoản: chạy DELETE trước, rồi xóa dữ liệu máy + hàng đợi; không đẩy lại gì', async () => {
  const tr = fakeTransport();
  const { engine, storage } = start(tr);
  s().addCard({ itemRef: 'gone:1', front: 'a', back: 'b', source: 'drill' });
  s().giveConsent('voice');
  const order = [];
  await engine.resetLocal(async () => order.push('delete'));
  order.push('after');
  assert.deepEqual(order, ['delete', 'after']);
  assert.deepEqual(s().srs, {});
  assert.equal(engine.status().pending, 0);
  assert.equal(JSON.parse(storage.getItem(SYNC_STORAGE_KEY)).owner, null);
  await engine.flush();
  assert.equal(tr.batches.length, 0);
});

test('GĐ1: enqueueSyncEvent trước khi engine chạy vẫn được gửi khi engine khởi động', async () => {
  const storage = memStorage();
  enqueueSyncEvent({ type: 'xp.add', source: 'lesson', amount: 10, day: '2026-11-17', lessonId: 'u1-l1' }, storage);
  const tr = fakeTransport();
  const { engine } = start(tr, storage);
  await engine.flush();
  const xp = tr.batches.flat().filter((e) => e.type === 'xp.add');
  assert.equal(xp.length, 1);
  assert.match(xp[0].clientEventId, /^[0-9a-f-]{36}$/);
});

test('Khôi phục dở dang (đã đổi tài khoản nhưng kéo dữ liệu thất bại): KHÔNG tải dữ liệu máy cũ lên tài khoản mới', async () => {
  const OTHER = '00000000-0000-4000-8000-000000000009';
  const serverCard = { itemRef: 'server:1', front: 's', back: 's', source: 'dialect', ease: 250, intervalDays: 1, repetitions: 1, dueAt: '2026-12-01T00:00:00.000Z' };
  const tr = fakeTransport(() => emptySnap({ userId: OTHER, srs: [serverCard] }));
  const { engine, storage } = start(tr);
  s().addCard({ itemRef: 'old:1', front: 'cũ', back: 'cũ', source: 'drill' });
  await engine.flush(); // tài khoản cũ đã có thẻ old:1 (owner = USER... theo snapshot giả)
  tr.batches.length = 0;

  tr.fail = true;
  await assert.rejects(engine.pullAndReplace(async () => 'switched'));
  s().addCard({ itemRef: 'old:2', front: 'cũ', back: 'cũ', source: 'drill' }); // thay đổi trong lúc dở dang
  engine.stop();

  // mở lại app khi đã có mạng: chỉ kéo + thay, không gửi old:1/old:2
  tr.fail = false;
  const again = start(tr, storage, true).engine;
  await again.flush({ pull: true });
  const sent = tr.batches.flat();
  assert.deepEqual(sent, [], `không được gửi dữ liệu máy cũ: ${sent.map((e) => e.type)}`);
  assert.deepEqual(Object.keys(s().srs), ['server:1']);
});

test('Rút lại đồng ý => consent.revoke; đồng ý lại => consent.grant mới (có phiên bản nội dung)', async () => {
  let server = [];
  const tr = fakeTransport(() => emptySnap({ consents: server }));
  const { engine } = start(tr);
  s().giveConsent('voice');
  await engine.flush();
  const grant = tr.batches.flat().find((e) => e.type === 'consent.grant');
  assert.equal(grant.key, 'voice');
  assert.equal(grant.version, '4');
  server = [{ key: 'voice', version: '4', grantedAt: grant.at }];
  await engine.flush({ pull: true });
  assert.equal(s().consents.voice, true);

  s().revokeConsent('voice');
  assert.equal(s().consents.voice, undefined);
  const before = tr.batches.length;
  server = [];
  await engine.flush();
  assert.deepEqual(tr.batches.slice(before).flat().map((e) => [e.type, e.key]), [['consent.revoke', 'voice']]);
  assert.equal(s().consents.voice, undefined, 'ảnh chụp sau khi rút lại không bật lại đồng ý');

  s().giveConsent('voice');
  const mid = tr.batches.length;
  await engine.flush();
  assert.deepEqual(tr.batches.slice(mid).flat().map((e) => e.type), ['consent.grant']);
});

test('Đồng ý bị rút ở máy khác (ảnh chụp server không còn khóa) => máy này cũng thôi coi là đã đồng ý', async () => {
  let server = [{ key: 'camera', version: '2', grantedAt: new Date().toISOString() }];
  const tr = fakeTransport(() => emptySnap({ consents: server }));
  const { engine } = start(tr);
  await engine.flush({ pull: true });
  assert.equal(s().consents.camera, true);
  server = [];
  await engine.flush({ pull: true });
  assert.equal(s().consents.camera, undefined);
  assert.equal(engine.status().pending, 0, 'không sinh sự kiện vọng lại');
});

test('Đồng ý có trên máy nhưng chưa lên server (bóng chưa có) => vẫn được gửi consent.grant, không bị ảnh chụp rỗng xóa mất', async () => {
  s().giveConsent('voice'); // trước khi engine chạy: chỉ có trong store, chưa trong bóng/hàng đợi
  // server giả giống Gateway thật: áp lô rồi mới trả ảnh chụp (xem apps/gateway/test/sync.test.mjs)
  const server = new Map();
  const tr = {
    batches: [],
    async push(events) {
      tr.batches.push(events);
      for (const e of events) {
        if (e.type === 'consent.grant') server.set(e.key, { key: e.key, version: e.version, grantedAt: e.at });
        if (e.type === 'consent.revoke') server.delete(e.key);
      }
      return { accepted: events.map((e) => e.clientEventId), duplicates: [], snapshot: emptySnap({ consents: [...server.values()] }) };
    }
  };
  const { engine } = start(tr, memStorage(), true);
  await engine.flush({ pull: true });
  assert.deepEqual(tr.batches.flat().filter((e) => e.type.startsWith('consent')).map((e) => [e.type, e.key]), [['consent.grant', 'voice']]);
  assert.equal(s().consents.voice, true, 'ảnh chụp sau lô có voice => máy vẫn giữ đồng ý');
  assert.equal(server.get('voice').version, '4');
});

/** Server giữ đồng ý như Gateway thật: cấp lại khóa đã có thì bỏ qua (onConflictDoNothing) */
function consentServer(initial) {
  const server = new Map(initial.map((c) => [c.key, c]));
  return {
    server,
    batches: [],
    async push(events) {
      this.batches.push(events);
      for (const e of events) {
        if (e.type === 'consent.grant' && !server.has(e.key)) server.set(e.key, { key: e.key, version: e.version, grantedAt: e.at });
        if (e.type === 'consent.revoke') server.delete(e.key);
      }
      return { accepted: events.map((e) => e.clientEventId), duplicates: [], snapshot: emptySnap({ consents: [...server.values()] }) };
    }
  };
}
const oldVoice = { key: 'voice', version: '2', grantedAt: '2026-12-01T00:00:00.000Z' };
const camera = { key: 'camera', version: '2', grantedAt: '2026-12-01T00:00:00.000Z' };

test('đồng bộ quyền gọi trực tiếp và rút cả hình khi rút giọng nói', async () => {
  const tr = consentServer([]);
  const { engine } = start(tr, memStorage(), true);
  s().giveConsent('live');
  s().giveConsent('liveVideo');
  await engine.flush();
  assert.equal(tr.server.get('live').version, '1');
  assert.equal(tr.server.get('liveVideo').version, '1');
  s().revokeConsent('live');
  await engine.flush();
  assert.equal(tr.server.size, 0);
  assert.deepEqual(s().consents, { live: false, liveVideo: false });
});

for (const providers of [false, true]) test(`Camera 1 trên server, AI v3=${providers}`, async () => {
  const tr = consentServer([
    { ...camera, version: '1' },
    ...(providers ? [{ ...camera, key: 'aiProviders.v3', version: '1' }] : []),
  ]);
  const { engine } = start(tr, memStorage(), true);
  await engine.flush({ pull: true });
  assert.equal(s().consents.camera, providers ? true : undefined);
  if (!providers) s().giveConsent('camera');
  await engine.flush({ pull: true });
  await engine.flush({ pull: true });
  assert.equal(s().consents.camera, true);
  assert.equal(tr.server.get('camera').version, '2');
});

for (const migrating of [false, true]) test(`Bóng camera cũ: giữ hiệu lực rút quyền, chỉ đợi ảnh chụp nếu đang nâng bản (${migrating})`, async () => {
  const tr = consentServer([{ ...camera, version: '1' }, { ...camera, key: 'aiProviders.v3', version: '1' }]);
  const storage = memStorage();
  const first = start(tr, storage, true);
  await first.engine.flush({ pull: true });
  first.engine.stop();
  const saved = JSON.parse(storage.getItem(SYNC_STORAGE_KEY));
  delete saved.cameraConsentVersion;
  saved.shadow.consents = ['camera'];
  storage.setItem(SYNC_STORAGE_KEY, JSON.stringify(saved));
  tr.server.set('camera', { ...camera, version: '1' });
  learnerStore.setState({ cameraConsentNeedsRefresh: migrating, consents: {} });
  const { engine } = start(tr, storage, true);
  await engine.flush({ pull: true });
  assert.equal(s().consents.camera, migrating ? true : undefined);
  assert.equal(tr.server.get('camera')?.version, migrating ? '2' : undefined);
});

for (const version of ['2', '3']) test(`Đồng ý giọng nói bản ${version} trên server => hỏi lại, giữ camera và ghi bản 4 khi đồng ý lại`, async () => {
  const tr = consentServer([{ ...oldVoice, version }, camera]);
  const { engine } = start(tr, memStorage(), true);
  await engine.flush({ pull: true });
  assert.equal(s().consents.voice, undefined);
  assert.equal(s().consents.camera, true);
  assert.equal(tr.server.has('voice'), false);
  s().giveConsent('voice');
  await engine.flush({ pull: true });
  await engine.flush({ pull: true });
  assert.equal(s().consents.voice, true);
  assert.equal(tr.server.get('voice').version, '4');
});

test('Đã đồng ý bản mới trên máy trước khi kéo bản cũ từ server => giữ đồng ý mới, server lên bản 4', async () => {
  const tr = consentServer([oldVoice]);
  s().giveConsent('voice');
  const { engine } = start(tr, memStorage(), true);
  await engine.flush({ pull: true });
  assert.equal(s().consents.voice, true);
  assert.equal(tr.server.get('voice').version, '4');
});

test('Server cứ trả đồng ý bản cũ => không gửi lặp vô hạn', async () => {
  const tr = fakeTransport(() => emptySnap({ consents: [oldVoice] }));
  const { engine } = start(tr, memStorage(), true);
  await engine.flush({ pull: true });
  assert.ok(tr.batches.length <= 2);
  assert.equal(s().consents.voice, undefined);
});

test('pauseSync: không gọi transport (kể cả kéo định kỳ), sự kiện vẫn vào hàng đợi; resumeSync => đẩy', async () => {
  const { pauseSync, resumeSync } = await import('../dist/sync.js');
  const tr = fakeTransport();
  const { engine } = start(tr, memStorage(), true);
  await new Promise((r) => setTimeout(r, 20)); // chờ lần flush khởi động
  const base = tr.batches.length;
  const stopPull = engine.startPeriodicPull(10);
  pauseSync('update-required');
  s().setPreferences({ speed: 1.25 });
  assert.equal(engine.status().pending, 1);
  assert.equal(await engine.flush(), false);
  await new Promise((r) => setTimeout(r, 60)); // vài nhịp kéo định kỳ
  assert.equal(tr.batches.length, base, 'không gọi transport khi tạm dừng');
  assert.equal(engine.status().pending, 1);
  stopPull();
  resumeSync();
  assert.equal(await engine.flush(), true);
  assert.equal(tr.batches.length, base + 1);
  assert.equal(engine.status().pending, 0);
});

test('transport ném update-required => tự tạm dừng (không thử lại mỗi ~60 s)', async () => {
  const { resumeSync } = await import('../dist/sync.js');
  const tr = fakeTransport();
  const { engine } = start(tr);
  tr.push = async () => {
    tr.calls = (tr.calls ?? 0) + 1;
    throw Object.assign(new Error('426'), { kind: 'update-required' });
  };
  s().setPreferences({ speed: 1.5 });
  assert.equal(await engine.flush(), false);
  assert.equal(await engine.flush(), false);
  assert.equal(tr.calls, 1, 'lần thứ hai không gọi transport');
  resumeSync();
});

test('pauseSync: pullAndReplace không chạy switchAccount và không gọi transport (Codex #29)', async () => {
  const { pauseSync, resumeSync } = await import('../dist/sync.js');
  const tr = fakeTransport();
  const { engine } = start(tr);
  pauseSync('update-required');
  let switched = false;
  await assert.rejects(engine.pullAndReplace(async () => void (switched = true)), (e) => e.kind === 'update-required');
  assert.equal(switched, false);
  assert.equal(tr.batches.length, 0);
  resumeSync();
});
