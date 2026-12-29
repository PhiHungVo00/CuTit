import { afterEach, describe, expect, it } from 'vitest';
import { BUNDLED, CULTURE_CARDS, ROLEPLAY_SCENARIOS, contentRevision, findWord, getCultureCards, getRoleplayScenarios, lessonSupported, setContentSource, setLessonMinBuilds, setRuntimeAppBuild, setTestOutMinBuilds } from '@vietlearning/content';
import { DIALECT_DICTIONARY, HONORIFIC_PAIRS_20, getDialectEntries, getHonorificPairs, translateDialect, getContentSource, getToneSets, TONE_SETS } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { applyWhenIdle, assembleBundle, minBuildsOf } from './apply';
import { makeFixture } from './testKit';

afterEach(() => {
  setContentSource(BUNDLED);
  setRuntimeAppBuild(0);
  setLessonMinBuilds({});
  setTestOutMinBuilds({});
});

function bundleOf(version: number, words: Record<string, string>) {
  const fx = makeFixture(version, { a: { word: words.a, lessons: { al1: 0, al2: 9 } }, b: { word: words.b } });
  const packs = new Map([...fx.packs].map(([h, b]) => [h, JSON.parse(b)] as const));
  return { bundle: assembleBundle(fx.manifest, packs), builds: minBuildsOf(fx.manifest), fx };
}

describe('assembleBundle', () => {
  it('giữ thứ tự unit theo order, gộp mục của gói unit và gói dùng chung', () => {
    const { bundle } = bundleOf(1, { a: 'zw1', b: 'zw2' });
    expect(bundle.course.units.map((u) => u.id)).toEqual(['a', 'b']);
    expect(bundle.words.map((w) => w.id)).toEqual(['ws', 'zw1', 'zw2']);
  });
  it('bảng build tối thiểu lấy từ manifest', () => {
    const { builds } = bundleOf(1, { a: 'zw1', b: 'zw2' });
    expect(builds.lessons).toMatchObject({ al1: 0, al2: 9 });
  });

  it('nạp nội dung phát hành từ gói dùng chung, giữ bản gốc khi thiếu hoặc sai dữ liệu', () => {
    const { fx } = bundleOf(1, { a: 'zw1', b: 'zw2' });
    const packs = new Map([...fx.packs].map(([hash, body]) => [hash, JSON.parse(body)] as const));
    const shared = packs.get(fx.manifest.shared.hash);
    const scenario = { ...ROLEPLAY_SCENARIOS[0], title: 'Kịch bản mới', reviewed: true };
    const card = { ...CULTURE_CARDS[0], id: 'cc-1', title: 'Thẻ mới', reviewed: true };
    const pair = { ...HONORIFIC_PAIRS_20[0], speaker: 'cặp thử', reviewed: true };
    const dialect = { ...DIALECT_DICTIONARY[0], south: 'phương ngữ thử', reviewed: true };
    const page = { id: 'page-terms', vi: { termsTitle: 'Điều khoản mới' }, en: { termsTitle: 'New terms' }, reviewed: true };
    const extraPage = { id: 'page-account-locked', vi: { lockedTitle: 'Đã khóa' }, en: { lockedTitle: 'Locked' }, reviewed: true };
    shared.roleplayScenarios = [scenario];
    shared.cultureCards = [card];
    shared.honorificPairs = [pair];
    shared.dialectEntries = [dialect];
    shared.appPages = [page];
    shared.extraAppPages = [extraPage];
    const tone = { ...TONE_SETS[0], base: 'updated', reviewed: true };
    shared.toneSets = [tone];
    shared.placementQuestions = [{ id: 'pq-1', answer: 0 }];
    setContentSource(assembleBundle(fx.manifest, packs));
    expect(getRoleplayScenarios()).toEqual([scenario, ...ROLEPLAY_SCENARIOS.slice(1)]);
    expect(getCultureCards()).toEqual([...CULTURE_CARDS, card]);
    expect(getHonorificPairs()).toEqual([pair, ...HONORIFIC_PAIRS_20.slice(1)]);
    expect(translateDialect(dialect.north, 'south')).toBe(dialect.south);
    expect(getContentSource().appPages).toEqual([page, extraPage]);
    expect(getToneSets()).toEqual([tone, ...TONE_SETS.slice(1)]);
    expect(getContentSource()).not.toHaveProperty('placementQuestions');

    delete shared.roleplayScenarios;
    shared.cultureCards = [{ ...card, reviewed: false }];
    shared.honorificPairs = [pair, pair];
    shared.dialectEntries = [{ ...dialect, reviewed: false }];
    shared.toneSets = [{ ...tone, reviewed: false }];
    shared.appPages = [{ ...page, vi: { termsTitle: ' ' } }];
    delete shared.extraAppPages;
    setContentSource(assembleBundle(fx.manifest, packs));
    expect(getRoleplayScenarios()).toBe(ROLEPLAY_SCENARIOS);
    expect(getCultureCards()).toBe(CULTURE_CARDS);
    expect(getHonorificPairs()).toBe(HONORIFIC_PAIRS_20);
    expect(getDialectEntries()).toBe(DIALECT_DICTIONARY);
    expect(getContentSource().appPages).toBeUndefined();
    expect(getToneSets()).toBe(TONE_SETS);

    shared.deprecatedLearnerIds = {
      roleplayScenarios: [ROLEPLAY_SCENARIOS[0].id],
      cultureCards: [CULTURE_CARDS[0].id],
      honorificPairs: [HONORIFIC_PAIRS_20[0].id],
      dialectEntries: [DIALECT_DICTIONARY[0].id],
      toneSets: [tone.id],
    };
    setContentSource(assembleBundle(fx.manifest, packs));
    expect(getRoleplayScenarios().some((x) => x.id === ROLEPLAY_SCENARIOS[0].id)).toBe(false);
    expect(getCultureCards().some((x) => x.id === CULTURE_CARDS[0].id)).toBe(false);
    expect(getHonorificPairs().some((x) => x.id === HONORIFIC_PAIRS_20[0].id)).toBe(false);
    expect(getDialectEntries().some((x) => x.id === DIALECT_DICTIONARY[0].id)).toBe(false);
    expect(getToneSets().some(({ id }) => id === tone.id)).toBe(false);
  });
});

describe('applyWhenIdle', () => {
  it('điểm cần soi 2: đang bận ⇒ nguồn không đổi; hết bận ⇒ đổi đúng một lần và phát content:updated', () => {
    const { bundle, builds } = bundleOf(1, { a: 'zw1', b: 'zw2' });
    let busy = true;
    const subs = new Set<() => void>();
    const events: unknown[] = [];
    const off = EventBus.getInstance().subscribe('content:updated', (d) => events.push(d));
    const rev = contentRevision();
    applyWhenIdle(bundle, builds, { isBusy: () => busy, onBusyChange: (cb) => (subs.add(cb), () => subs.delete(cb)) });
    expect(contentRevision()).toBe(rev);
    expect(findWord('zw1')).toBeUndefined();
    subs.forEach((cb) => cb()); // vẫn bận
    expect(contentRevision()).toBe(rev);
    busy = false;
    subs.forEach((cb) => cb());
    subs.forEach((cb) => cb());
    expect(contentRevision()).toBe(rev + 1);
    expect(findWord('zw1')?.id).toBe('zw1');
    expect(events).toHaveLength(1);
    expect(subs.size).toBe(0);
    off();
  });

  it('không bận ⇒ đổi ngay, kèm bảng build (bài cần build mới bị ẩn)', () => {
    const { bundle, builds } = bundleOf(1, { a: 'zw1', b: 'zw2' });
    setRuntimeAppBuild(5);
    applyWhenIdle(bundle, builds, { isBusy: () => false, onBusyChange: () => () => undefined });
    expect(lessonSupported('al1')).toBe(true);
    expect(lessonSupported('al2')).toBe(false);
  });

  it('bản mới đến khi đang chờ thì thay bản chờ cũ', () => {
    const one = bundleOf(1, { a: 'zw1', b: 'zw2' });
    const two = bundleOf(2, { a: 'zx1', b: 'zx2' });
    let busy = true;
    const subs = new Set<() => void>();
    const deps = { isBusy: () => busy, onBusyChange: (cb: () => void) => (subs.add(cb), () => subs.delete(cb)) };
    applyWhenIdle(one.bundle, one.builds, deps);
    applyWhenIdle(two.bundle, two.builds, deps);
    busy = false;
    subs.forEach((cb) => cb());
    expect(findWord('zx1')?.id).toBe('zx1');
    expect(findWord('zw1')).toBeUndefined();
  });
});
