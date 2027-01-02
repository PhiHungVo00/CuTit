/// <reference types="node" />

import { createHash } from 'node:crypto';
import { request } from 'node:http';
import { getRoleplayScenarios } from '../../../packages/content/src/scenarios/scenarios';
import { findLesson, findWord, lessonSupported, RN_APP_BUILD, testOutSupported } from '../src/lesson/contentData';
import { getCourseUnits } from '../src/shell/courseData';
import { applyContent, createIdleContentApply, getContentVersion } from '../src/content/source';
import { createContentSync } from '../src/content/sync';

const baseUrl = 'http://gateway.test';
const first = { id: 'u7l1', title: 'Bài đã duyệt', titleEn: 'Approved lesson', exercises: [] };
const unit = { id: 'u7', title: 'Chương thử', titleEn: 'Test unit', level: 'A1', icon: '', reviewed: true, lessons: [first], testOut: [] };

function response(status: number, body = ''): Response {
  return {
    status, ok: status >= 200 && status < 300,
    json: async () => JSON.parse(body),
    arrayBuffer: async () => Uint8Array.from(Buffer.from(body)).buffer,
  } as Response;
}

function fixture(version: number, word = 'Tiếng Việt', badUnit = false, futureExercise = false) {
  const packs = new Map<string, string>();
  const pack = (value: unknown) => {
    const body = JSON.stringify(value);
    const hash = createHash('sha256').update(body).digest('hex');
    packs.set(hash, body);
    return hash;
  };
  const lesson = futureExercise ? { ...first, exercises: [{ type: 'future-exercise' }] } : first;
  const hash = pack({ unit: { ...unit, lessons: [badUnit ? null : lesson] }, items: {} });
  const shared = pack({
    words: [{ id: 'w999', vi: word, en: 'Vietnamese', reviewed: true }],
    deprecatedLearnerIds: { roleplayScenarios: ['sc5'] },
  });
  return {
    manifest: {
      version, publishedAt: '2026-12-27T00:00:00.000Z',
      shared: { hash: shared }, units: { u7: { hash, order: 0, lessons: { u7l1: RN_APP_BUILD + 1 }, testOut: RN_APP_BUILD + 1 } },
    },
    packs,
  };
}

function memoryStorage() {
  const contents = new Map<string, string>();
  return {
    contents,
    getItem: jest.fn(async (key: string) => contents.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { contents.set(key, value); }),
    removeItem: jest.fn(async (key: string) => { contents.delete(key); }),
  };
}

function setup() {
  const storage = memoryStorage();
  let remote = fixture(1);
  let fail: 'offline' | 'corrupt' | 'withdrawn' | undefined;
  const fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (fail === 'offline') throw new Error('offline');
    if (url.endsWith('/manifest')) {
      if (fail === 'withdrawn') return response(404, '{"error":"no_release"}');
      if ((init?.headers as Record<string, string>)['if-none-match'] === `"v${remote.manifest.version}"`) return response(304);
      return response(200, JSON.stringify(remote.manifest));
    }
    const hash = url.split('/').pop()!.slice(0, -5);
    return response(200, fail === 'corrupt' ? '{}' : remote.packs.get(hash));
  });
  return {
    storage, fetch, setRemote: (value: typeof remote) => { remote = value; },
    setFailure: (value?: typeof fail) => { fail = value; },
    deps: { baseUrl, storage, fetch, bundledVersion: 0 },
  };
}

afterEach(() => applyContent(null));

it('switches path, lesson index, build gates and deprecated content together when idle', async () => {
  const { deps, fetch, storage } = setup();
  let busy = true;
  const idle = createIdleContentApply(() => busy);
  const check = createContentSync({ ...deps, onRelease: idle.offer });
  expect(check()).toBe(check());
  await check();
  expect(getContentVersion()).toBe(0);
  expect(findLesson('u0al1')).toBeDefined();
  expect(findLesson(first.id)).toBeUndefined();

  busy = false;
  idle.flush();
  expect(getContentVersion()).toBe(1);
  expect(getCourseUnits().map(item => item.id)).toEqual(['u7']);
  expect(findLesson(first.id)?.lesson.title).toBe(first.title);
  expect(findLesson('u0al1')).toBeUndefined();
  expect(lessonSupported(first.id)).toBe(false);
  expect(testOutSupported(unit.id)).toBe(false);
  expect(getRoleplayScenarios().some(scenario => scenario.id === 'sc5')).toBe(false);
  expect(storage.setItem.mock.calls.at(-1)?.[0]).toMatch(/:manifest$/);

  fetch.mockClear();
  await check();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][1]?.headers).toEqual({ 'if-none-match': '"v1"' });
});

it('accepts a newer exercise type only when the manifest gates that lesson', async () => {
  const { deps, setRemote } = setup();
  const check = createContentSync({ ...deps, onRelease: applyContent });
  setRemote(fixture(1, 'Tiếng Việt', false, true));
  await check();
  expect(getContentVersion()).toBe(1);
  expect(lessonSupported(first.id)).toBe(false);

  const ungated = fixture(2, 'Tiếng Việt', false, true);
  ungated.manifest.units.u7.lessons.u7l1 = 0;
  setRemote(ungated);
  await check();
  expect(getContentVersion()).toBe(1);
});

it('applies a new rollback version even when all pack hashes already exist', async () => {
  const { deps, fetch, setRemote } = setup();
  const check = createContentSync({ ...deps, onRelease: applyContent });
  await check();
  fetch.mockClear();
  setRemote(fixture(3));
  await check();
  expect(getContentVersion()).toBe(3);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(findWord('w999')?.vi).toBe('Tiếng Việt');
});

it('keeps the last valid snapshot through bad downloads and rereads it offline', async () => {
  const { deps, setRemote, setFailure } = setup();
  const check = createContentSync({ ...deps, onRelease: applyContent });
  await check();
  setRemote(fixture(2, 'Bản lỗi'));
  setFailure('corrupt');
  await check();
  setFailure();
  setRemote(fixture(2, 'Bản lỗi', true));
  await check();
  expect(getContentVersion()).toBe(1);

  applyContent(null);
  setFailure('offline');
  await createContentSync({ ...deps, onRelease: applyContent })();
  expect(getContentVersion()).toBe(1);
  expect(findWord('w999')?.vi).toBe('Tiếng Việt');
});

it('uses bundled content offline with a damaged cache and clears a withdrawn release', async () => {
  const { deps, storage, setFailure } = setup();
  await createContentSync({ ...deps, onRelease: applyContent })();
  const manifestKey = [...storage.contents.keys()].find(key => key.endsWith(':manifest'))!;
  const manifest = JSON.parse(storage.contents.get(manifestKey)!);
  storage.contents.set(manifestKey.replace(/manifest$/, manifest.shared.hash), '{}');
  applyContent(null);
  setFailure('offline');
  const check = createContentSync({ ...deps, onRelease: applyContent });
  await check();
  expect(getContentVersion()).toBe(0);
  expect(findLesson('u0al1')).toBeDefined();

  setFailure();
  await check();
  expect(getContentVersion()).toBe(1);
  setFailure('withdrawn');
  await check();
  expect(getContentVersion()).toBe(0);
  expect(lessonSupported('u0al7')).toBe(true);
  expect(storage.contents.has(manifestKey)).toBe(false);
});

// Dùng HTTP Node trong Jest, vì fetch của React Native cần bridge của thiết bị.
const localGateway = process.env.RN_CONTENT_TEST_GATEWAY;
(localGateway ? it : it.skip)('downloads and restores a real release from the local Gateway', async () => {
  const storage = memoryStorage();
  const fetchOverHttp = (url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    const req = request(url, { headers: init?.headers as Record<string, string>, signal: init?.signal ?? undefined }, res => {
      const chunks: Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        resolve({
          status: res.statusCode!,
          ok: res.statusCode === 200,
          json: async () => JSON.parse(body.toString('utf8')),
          arrayBuffer: async () => Uint8Array.from(body).buffer,
        } as Response);
      });
    });
    req.on('error', reject);
    req.end();
  });
  const deps = { baseUrl: localGateway!, storage, bundledVersion: 0, onRelease: applyContent };
  await createContentSync({ ...deps, fetch: fetchOverHttp })();
  const active = getContentVersion();
  expect(active).toBeGreaterThan(0);
  expect(getCourseUnits().length).toBeGreaterThan(0);
  const firstLessonId = getCourseUnits()[0].lessons[0].id;
  applyContent(null);
  await createContentSync({ ...deps, fetch: async () => { throw new Error('offline'); } })();
  expect(getContentVersion()).toBe(active);
  expect(findLesson(firstLessonId)).toBeDefined();
});
