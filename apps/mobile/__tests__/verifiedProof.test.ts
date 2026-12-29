import { createHash, webcrypto } from 'node:crypto';

const user = { userId: '11111111-1111-4111-8111-111111111111', kind: 'account' };
const RUN = '33333333-3333-4333-8333-333333333333';
const FRESH = '44444444-4444-4444-8444-444444444444';
const REVISION = '55555555-5555-4555-8555-555555555555';

const mockInfo = jest.fn();
const mockRequest = jest.fn();
const mockToneRequest=jest.fn();
const mockXpAccount = jest.fn();
const mockStreakAccount = jest.fn();
const mockSettings = { voiceConsent: true };
const mockSettingsListeners = new Set<() => void>();
jest.mock('../src/auth/session', () => ({
  session: { info: () => mockInfo(), getAccountToken: async () => 'fixture-token', blockedReason:()=>null },
}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockSettings,
  subscribeDeviceSettingsChanges: (cb: () => void) => {
    mockSettingsListeners.add(cb);
    return () => mockSettingsListeners.delete(cb);
  },
}));
jest.mock('@vietlearning/api-client', () => ({ request: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('@vietlearning/api-client/verifiedXp', () => ({ verifiedXpAccount: (id: string) => mockXpAccount(id) }));
jest.mock('@vietlearning/api-client/diligence', () => ({ diligenceAccount: () => mockStreakAccount() }));

import { diligenceDigest, isDiligenceQuestion } from '../../../packages/content/src/course/diligence';
import { verifiedXpDigest } from '../../../packages/content/src/course/verifiedXp';
import { getContentSource } from '../../../packages/content/src/source';
import { getCourse, type ExerciseRef } from '../src/lesson/contentData';
import { objectiveDigest, openLessonProof, submitAnswers, type ProofRun, type VerifiedAnswer } from '../src/lesson/verifiedProof';

const graded = (ref: ExerciseRef) => ref.type !== 'teach' && ref.type !== 'trace';
const lessons = getCourse().units.flatMap(unit => unit.lessons);
const lesson = lessons.find(l => l.exercises.some(isDiligenceQuestion)
  && l.exercises.some(r => r.type === 'speak' || r.type === 'tone'))!;
const refs = lesson.exercises;

const xp = { state: jest.fn(), start: jest.fn(), resume: jest.fn(), finish: jest.fn() };
const streak = { ready: jest.fn(), start: jest.fn(), finish: jest.fn() };
const status = (code: number) => Object.assign(new Error(String(code)), { status: code });
const tick = async () => { for (let i = 0; i < 12; i++) await new Promise<void>(resolve => setImmediate(resolve)); };

const scope={ownerId:user.userId,kind:'account' as const,contentVersion:16,signal:new AbortController().signal,current:()=>true};
let digest:string;
const open = (saved?: ProofRun, onRun = jest.fn(), over: Partial<Parameters<typeof openLessonProof>[0]> = {}) => {
  onRun.mockResolvedValue(true);
  return openLessonProof({ ranked: { kind: 'lesson', target: lesson.id }, dialect: 'north', refs, saved,
    onRun, scope, lessonKey:lesson.id, resumed:Boolean(saved), priorReceipts:[],
    persist:async()=>true, acknowledge:async()=>undefined, ...over });
};
const savedRun = (over: Partial<ProofRun> = {}): ProofRun =>
  ({ run: RUN, at: Date.now() - 60_000, revision: REVISION, owner: user.userId,
    kind:'lesson',target:lesson.id,dialect:'north',contentVersion:scope.contentVersion,contentHash:digest,...over });
/** Mỗi câu khách quan một đáp án tổng hợp; câu nói và thanh không gửi gì. */
const answersFor = (list: readonly ExerciseRef[]): VerifiedAnswer[] =>
  list.map(ref => (ref.type === 'build' ? [1, 0] : isDiligenceQuestion(ref) ? 'x' : undefined));

beforeAll(async () => {
  if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  digest=await verifiedXpDigest(refs,'north',getContentSource(),str=>createHash('sha256').update(str).digest('hex'));
});
beforeEach(() => {
  jest.resetAllMocks();
  mockSettings.voiceConsent = true;
  mockSettingsListeners.clear();
  mockInfo.mockResolvedValue(user);
  mockXpAccount.mockResolvedValue(xp);
  mockStreakAccount.mockResolvedValue(null);
  xp.state.mockResolvedValue({ mode: 'on', revision: REVISION });
  xp.start.mockResolvedValue({ run: RUN });
  xp.finish.mockResolvedValue({ xp: 15 });
  mockToneRequest.mockResolvedValue({recorded:true});
  mockRequest.mockImplementation(async(path:string,opts:{body:unknown,getToken:()=>Promise<string>})=>{
    await opts.getToken();
    if(path==='/v1/diligence/xp')return xp.state();
    if(path==='/v1/diligence/xp/start')return xp.start(opts.body);
    if(path==='/v1/diligence/xp/resume')return xp.resume(opts.body);
    if(path==='/v1/diligence/xp/finish')return xp.finish(opts.body);
    if(path==='/v1/diligence')return streak.ready();
    if(path==='/v1/diligence/start')return streak.start(opts.body);
    if(path==='/v1/diligence/finish')return streak.finish(opts.body);
    if(path==='/v1/diligence/tone')return mockToneRequest(path,opts);
    throw Error(path);
  });
});

test('answers follow the graded order: cards are dropped, speech, tones and skips stay null', () => {
  const list: ExerciseRef[] = [
    { type: 'teach', target: { kind: 'word', id: 'w' } } as unknown as ExerciseRef,
    { type: 'meaning', word: 'w', dir: 'vi-en' } as unknown as ExerciseRef,
    { type: 'build', sentence: 's' },
    { type: 'story', story: 't' },
    { type: 'speak', sentence: 's' },
    { type: 'tone', tone: 'sac', word: 'má' } as ExerciseRef,
    { type: 'listen', word: 'w' },
  ];
  expect(submitAnswers(list, [undefined, 'chào', [2, 0, 1], ['a', 'b'], undefined, null]))
    .toEqual(['chào', [2, 0, 1], { story: ['a', 'b'] }, null, null, null]);
});

test('both digests equal the ones the server computes with WebCrypto', async () => {
  const data = getContentSource();
  await expect(objectiveDigest(refs, 'south')).resolves.toBe(await diligenceDigest(refs, 'south', data));
  open();
  await tick();
  expect(xp.start).toHaveBeenCalledWith({
    kind: 'lesson', target: lesson.id, dialect: 'north', revision: REVISION,
    contentHash: await verifiedXpDigest(refs, 'north', data),
  });
});

test('opens once, tells the runner which run to save, and submits only once', async () => {
  const onRun = jest.fn();
  const proof = open(undefined, onRun);
  await tick();
  expect(onRun).toHaveBeenCalledWith(expect.objectContaining({ run: RUN, at: expect.any(Number), revision: REVISION, owner: user.userId,contentHash:digest }));
  const answers = answersFor(refs);
  await Promise.all([proof.finish(answers), proof.finish(answers)]);
  await tick();
  expect(xp.finish).toHaveBeenCalledTimes(1);
  const sent = xp.finish.mock.calls[0][0];
  expect(sent.run).toBe(RUN);
  expect(sent.answers).toHaveLength(refs.filter(graded).length);
});

test.each([
  ['guest', () => mockInfo.mockResolvedValue({ ...user, kind: 'guest' })],
  ['signed out', () => mockInfo.mockResolvedValue(null)],
  ['sharing off', () => xp.state.mockResolvedValue({ mode: 'off', revision: REVISION })],
  ['offline', () => xp.state.mockRejectedValue(new Error('offline'))],
])('%s: no run is opened and finishing never fails the lesson', async (_name, arrange) => {
  arrange();
  const proof = open();
  await tick();
  await expect(proof.finish(answersFor(refs))).resolves.toBeUndefined();
  expect(xp.start).not.toHaveBeenCalled();
  expect(xp.finish).not.toHaveBeenCalled();
  expect(proof.speak(0)).toBeUndefined();
});

test('a resumed lesson reuses its run only for the same owner, revision and within 29 days', async () => {
  xp.resume.mockResolvedValue({ run: RUN });
  open(savedRun());
  await tick();
  expect(xp.resume).toHaveBeenCalledWith(expect.objectContaining({ run: RUN, revision: REVISION, target: lesson.id }));
  expect(xp.start).not.toHaveBeenCalled();

  for (const saved of [
    savedRun({ owner: '22222222-2222-4222-8222-222222222222' }),
    savedRun({ revision: FRESH }),
    savedRun({ at: Date.now() - 30 * 24 * 3_600_000 }),
    savedRun({ at: Date.now() + 3_600_000 }),
  ]) {
    xp.resume.mockClear();
    xp.start.mockClear();
    open(saved);
    await tick();
    expect(xp.resume).not.toHaveBeenCalled();
    expect(xp.start).not.toHaveBeenCalled();
  }
});

test('an expired or already completed saved run never replays old answers on a fresh ticket', async () => {
  xp.resume.mockRejectedValue(status(404));
  xp.finish.mockRejectedValueOnce(status(409));
  xp.start.mockResolvedValue({ run: FRESH });
  const onRun = jest.fn();
  const proof = open(savedRun(), onRun);
  await tick();
  await proof.finish(answersFor(refs));
  await tick();
  expect(xp.finish).not.toHaveBeenCalled();
  expect(xp.start).not.toHaveBeenCalled();
  expect(onRun).not.toHaveBeenCalled();
});

test('a brand new run is never resubmitted after a rejection', async () => {
  xp.finish.mockRejectedValue(status(409));
  const proof = open();
  await tick();
  await proof.finish(answersFor(refs));
  await tick();
  expect(xp.finish).toHaveBeenCalledTimes(1);
  expect(xp.start).toHaveBeenCalledTimes(1);
});

test('voice is attached only with consent, only to its own kind of question and one tone clip per question', async () => {
  const list: ExerciseRef[] = [{ type: 'speak', sentence: 's' }, { type: 'tone', tone: 'sac', word: 'má' } as ExerciseRef];
  mockToneRequest.mockResolvedValue({ recorded: true });
  const proof = open(undefined, jest.fn(), { refs: list });
  await tick();
  expect(proof.speak(0)).toEqual({ run: RUN, slot: 0 });
  expect(proof.speak(1)).toBeUndefined();

  const clip = { path: '/synthetic/tone.wav', bytes: 32_000 };
  proof.tone(0, clip);
  proof.tone(1, { ...clip, bytes: 100_001 });
  expect(mockToneRequest).not.toHaveBeenCalled();
  proof.tone(1, clip);
  proof.tone(1, clip);
  await tick();
  expect(mockToneRequest).toHaveBeenCalledTimes(1);
  expect(mockToneRequest.mock.calls[0][0]).toBe('/v1/diligence/tone');

  mockSettings.voiceConsent = false;
  expect(proof.speak(0)).toBeUndefined();
});

test('withdrawing voice consent aborts a tone upload in flight', async () => {
  const list: ExerciseRef[] = [{ type: 'tone', tone: 'sac', word: 'má' } as ExerciseRef];
  let signal: AbortSignal | undefined;
  mockToneRequest.mockImplementation((_path: string, options: { signal: AbortSignal }) => {
    signal = options.signal;
    return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  const proof = open(undefined, jest.fn(), { refs: list });
  await tick();
  proof.tone(0, { path: '/synthetic/tone.wav', bytes: 32_000 });
  await tick();
  mockSettings.voiceConsent = false;
  mockSettingsListeners.forEach(cb => cb());
  expect(signal?.aborted).toBe(true);
  await proof.finish([undefined]);
  await tick();
  expect(xp.finish).toHaveBeenCalledWith({ run: RUN, answers: [null] });
});

test('the friends streak needs every objective answer and never counts a unit test', async () => {
  mockStreakAccount.mockResolvedValue(streak);
  streak.ready.mockResolvedValue({ active: true });
  streak.start.mockResolvedValue({ run: FRESH });
  streak.finish.mockResolvedValue({ recorded: true });
  const full = answersFor(refs);

  let proof = open();
  await tick();
  await proof.finish(full);
  await tick();
  expect(streak.start).toHaveBeenCalledWith({ target: lesson.id, dialect: 'north', contentHash: await objectiveDigest(refs, 'north') });
  expect(streak.finish).toHaveBeenCalledWith({ run: FRESH, answers: full.filter(a => a !== undefined) });

  streak.finish.mockClear();
  const missing = [...full];
  missing[refs.findIndex(isDiligenceQuestion)] = undefined;
  proof = open();
  await tick();
  await proof.finish(missing);
  await tick();
  expect(streak.finish).not.toHaveBeenCalled();

  streak.start.mockClear();
  open(undefined, jest.fn(), { ranked: { kind: 'test', target: 'u1' } });
  await tick();
  expect(streak.start).not.toHaveBeenCalled();
});
