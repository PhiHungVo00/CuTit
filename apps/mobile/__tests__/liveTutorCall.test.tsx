import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockRequest = jest.fn();
const mockPermission = jest.fn();
type Owner = {userId: string; kind: 'guest'|'account'};
const ownerA: Owner = {userId:'synthetic-a',kind:'account'};
const ownerB: Owner = {userId:'synthetic-b',kind:'account'};
let mockOwner: Owner | null;
let mockBlocked: string | null;
const mockUserListeners = new Set<(event:{reason:string;userId:string|null})=>void>();
const mockBeforeListeners = new Set<()=>Promise<void>>();
const mockLockListeners = new Set<()=>void>();
const mockSettingsListeners = new Set<()=>void>();
const mockGetToken = jest.fn();
const mockGetUserToken = jest.fn();
const mockSend = jest.fn();
const mockFlush = jest.fn();
const mockAppListeners = new Set<(state:string)=>void>();
function mockChangeOwner(owner: Owner|null, reason = 'signed-in') {
  mockOwner = owner;
  for (const cb of mockUserListeners) cb({reason,userId:owner?.userId??null});
}
function mockChangeSettings(patch:Partial<typeof mockDevice>) {
  Object.assign(mockDevice,patch);
  for (const cb of mockSettingsListeners) cb();
}
function mockSubscribe<T>(set:Set<T>, callback:T) {set.add(callback);return()=>{set.delete(callback);}}
function deferred<T>() {
  let resolve!: (v:T)=>void;
  const promise=new Promise<T>(r=>{resolve=r;});
  return {promise,resolve};
}
const mockDevice = { liveConsent: true, liveVideoConsent: false, persona: 'tutor', uiLanguage: 'vi' };
const mockUpdate = jest.fn(async (patch, commitIf?:()=>boolean) => { if (!commitIf || commitIf()) mockChangeSettings(patch); });
const mockEmitterListeners = new Map<string, Array<(event?: unknown) => void>>();
const mockRemove = jest.fn();
const mockRelease = jest.fn();
const mockMedia = {
  startMic: jest.fn(async () => true),
  stopMic: jest.fn(),
  startCamera: jest.fn(async () => true),
  stopCamera: jest.fn(),
  preparePlayer: jest.fn(),
  enqueuePcm: jest.fn(),
  disposePlayer: jest.fn(),
  stopPlayback: jest.fn(),
};

jest.mock('react-native', () => ({
  AppState: { addEventListener: (_event:string,cb:(state:string)=>void) => ({ remove: mockSubscribe(mockAppListeners,cb) }) },
  Image: 'Image', Modal: 'Modal', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', View: 'View',
  StyleSheet: { create: (styles: object) => styles },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  NativeModules: { CuTitLiveMedia: mockMedia },
  NativeEventEmitter: class {
    addListener(event: string, cb: (payload?: unknown) => void) {
      const list = mockEmitterListeners.get(event) ?? [];
      list.push(cb);
      mockEmitterListeners.set(event, list);
      return { remove: () => {mockRemove();const i=list.indexOf(cb);if(i>=0)list.splice(i,1);} };
    }
  },
  PermissionsAndroid: {
    PERMISSIONS: { RECORD_AUDIO: 'mic', CAMERA: 'camera' },
    RESULTS: { GRANTED: 'granted' },
    request: (...args: unknown[]) => mockPermission(...args),
  },
  Platform: { OS: 'android' },
  requireNativeComponent: () => 'CameraPreview',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true, default: 'Svg', Defs: 'Defs', Ellipse: 'Ellipse', LinearGradient: 'LinearGradient',
  Path: 'Path', RadialGradient: 'RadialGradient', Rect: 'Rect', Stop: 'Stop',
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: Error,
  request: (...args: unknown[]) => mockRequest(...args),
  send: (...args:unknown[]) => mockSend(...args),
}));
jest.mock('@vietlearning/contracts/api', () => ({
  LiveWordsRequestSchema: jest.requireActual('@vietlearning/contracts/api').LiveWordsRequestSchema,
}));
jest.mock('@vietlearning/shared/audio/focus', () => ({ acquireAudio: () => mockRelease }));
jest.mock('../src/auth/session',()=>({
  session:{
    info:async()=>mockOwner,
    blockedReason:()=>mockBlocked,
    getToken:(...args:unknown[])=>mockGetToken(...args),
    getUserToken:(...args:unknown[])=>mockGetUserToken(...args),
    onUserChange:(cb:never)=>mockSubscribe(mockUserListeners,cb),
    onBeforeEnd:(cb:never)=>mockSubscribe(mockBeforeListeners,cb),
  },
  onAccountLocked:(cb:never)=>mockSubscribe(mockLockListeners,cb),
}));
jest.mock('../src/audio/playSample', () => ({ getSpeechPreferences: async () => ({ dialect: 'north' }) }));
jest.mock('../src/i18n/messages', () => ({ liveCallMessages: { useT: () => (key: string) => key } }));
jest.mock('../src/i18n/tools', () => ({
  convCallMessages: { useT: () => (key: string) => key },
  conversationMessages: { useT: () => (key: string) => key },
  liveSummaryMessages: { useT: () => (key: string) => key },
}));
jest.mock('../src/lesson/learningStore', () => ({ addCard: jest.fn(), useLearningState: () => ({}) }));
jest.mock('../src/more/DetailParts', () => ({
  DetailButton: 'DetailButton', DetailCard: 'DetailCard',
  DetailText: 'DetailText', DetailField: 'DetailField',
}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice,
  readDeviceSettings: async () => mockDevice,
  useDeviceSettings: () => mockDevice,
  updateDeviceSettings: (patch: object, commitIf?:()=>boolean) => mockUpdate(patch,commitIf),
  subscribeDeviceSettingsChanges:(cb:()=>void)=>mockSubscribe(mockSettingsListeners,cb),
}));
jest.mock('../src/sync/syncEngine', () => ({ flush: () => mockFlush() }));

const { LiveTutorCall } = require('../src/call/LiveTutorCall') as typeof import('../src/call/LiveTutorCall');

class TestSocket {
  static OPEN = 1;
  static last: TestSocket | undefined;
  static all:TestSocket[]=[];
  readyState = TestSocket.OPEN;
  close = jest.fn();
  send = jest.fn();
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() { TestSocket.last = this; TestSocket.all.push(this); }
  frame(payload: object) { this.onmessage?.({ data: JSON.stringify(payload) }); }
}

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
const originalSocket = globalThis.WebSocket;
let consoleError: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockEmitterListeners.clear();
  mockUserListeners.clear();mockBeforeListeners.clear();mockLockListeners.clear();mockSettingsListeners.clear();mockAppListeners.clear();
  mockOwner=ownerA;mockBlocked=null;
  TestSocket.last=undefined;TestSocket.all=[];
  mockDevice.liveConsent=true;
  mockGetToken.mockImplementation(async()=>{const guest:Owner={userId:'fresh-synthetic-guest',kind:'guest'};mockChangeOwner(guest,'guest');return 'guest-token';});
  mockGetUserToken.mockImplementation(async(owner:Owner)=> {
    if(mockOwner?.userId!==owner.userId||mockOwner.kind!==owner.kind)throw Error('stale owner');
    return 'bound-'+owner.userId;
  });
  mockFlush.mockResolvedValue(true);
  mockSend.mockImplementation(async(_path,_method,_body,_signal,_accept,_retried,auth)=>{if(auth)await auth.getToken();});
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
  mockDevice.liveVideoConsent = false;
  mockPermission.mockResolvedValue('granted');
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    return defaultResponse(path,opts);
  });
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  consoleError.mockRestore();
  globalThis.WebSocket = originalSocket;
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

async function start(fallback = jest.fn(), video = false) {
  await act(async () => {
    renderer = create(<LiveTutorCall video={video} onBack={jest.fn()} onHome={jest.fn()} onFallback={fallback} />);
  });
  const ws = TestSocket.last!;
  await act(async () => { ws.frame({ setupComplete: {} }); });
  return ws;
}

async function press(testID: string) {
  await act(async () => { renderer!.root.findByProps({ testID }).props.onPress(); });
}

test('keeps the socket open on setup and tears down media on a dropped connection', async () => {
  const fallback = jest.fn();
  const socket = await start(fallback);
  expect(mockMedia.startMic).toHaveBeenCalledTimes(1);
  expect(socket.close).not.toHaveBeenCalled();
  await act(async () => { socket.onclose?.(); });
  expect(fallback).toHaveBeenCalledWith('connection');
  expect(mockMedia.stopMic).toHaveBeenCalledTimes(1);
  expect(mockMedia.stopCamera).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledTimes(1);
  expect(mockRequest).toHaveBeenCalledWith('/v1/live/session/test/end', expect.anything());
});

test('voice-to-video waits for explicit consent and honors an OS camera denial', async () => {
  await start();
  mockPermission.mockResolvedValueOnce('denied');
  await press('live-camera-btn');
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(mockPermission).toHaveBeenCalledTimes(1);
  await press('live-video-consent-cancel');
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
  await press('live-camera-btn');
  await press('live-video-consent-agree');
  expect(mockUpdate.mock.calls.at(-1)?.[0]).toEqual({ liveVideoConsent: true });
  expect(mockPermission).toHaveBeenLastCalledWith('camera');
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
});

test('cleans up if processing a socket frame throws', async () => {
  const fallback = jest.fn();
  const socket = await start(fallback);
  mockMedia.enqueuePcm.mockImplementationOnce(() => { throw new Error('playback failed'); });
  await act(async () => {
    socket.frame({ serverContent: { modelTurn: { parts: [{ inlineData: { data: 'aQ==' } }] } } });
  });
  expect(fallback).toHaveBeenCalledWith('connection');
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledTimes(1);
});

test('shows a notice when starting the camera fails or liveCameraError fires', async () => {
  mockDevice.liveVideoConsent = true;
  mockMedia.startCamera.mockResolvedValueOnce(false);
  await start(jest.fn(), true);
  expect(renderer!.root.findByProps({ testID: 'live-notice' }).props.children).toBe('cameraUnavailable');

  mockMedia.startCamera.mockResolvedValueOnce(true);
  await press('live-camera-btn');
  expect(mockMedia.startCamera).toHaveBeenCalledTimes(2);
  expect(renderer!.root.findAllByProps({ testID: 'live-notice' })).toHaveLength(0);

  await act(async () => {
    for (const cb of mockEmitterListeners.get('liveCameraError') ?? []) cb();
  });
  expect(renderer!.root.findByProps({ testID: 'live-notice' }).props.children).toBe('cameraUnavailable');
});

function defaultResponse(path:string, opts?:{body?:{video?:boolean}}) {
  if(path==='/v1/live/status')return {enabled:true,remainingSeconds:60,maxCallSeconds:60};
  if(path==='/v1/live/session')return {
    sessionId:opts?.body?.video ? 'video-test':'test',
    url:'wss://example.test/live',token:'test',model:'test',
    maxSeconds:60,expiresAt:new Date(Date.now()+60_000).toISOString(),heartbeatSeconds:10,
  };
  if(path==='/v1/live/words')return {newWords:[{vi:'từ mới',en:'new word'}]};
  return {usedSeconds:1,remainingSeconds:59};
}
const requests = (path:string)=>mockRequest.mock.calls.filter(c=>c[0]===path);
async function renderCall(video=false,fallback=jest.fn()) {
  await act(async()=>{renderer=create(<LiveTutorCall video={video} onBack={jest.fn()} onHome={jest.fn()} onFallback={fallback}/>);});
}
function emitMedia(name:string,payload:object) {
  for(const cb of [...(mockEmitterListeners.get(name)??[])])cb(payload);
}
async function tutorCaption(socket:TestSocket) {
  await act(async()=>socket.frame({serverContent:{outputTranscription:{text:'synthetic tutor caption'}}}));
}
test('owner transition synchronously closes the exact socket and forbids late mic frames or summary under B',async()=>{
  const fallback=jest.fn();
  const socket=await start(fallback);
  const staleFrame=mockEmitterListeners.get('liveAudioChunk')![0];
  await tutorCaption(socket);
  const staleMessage=socket.onmessage!;
  const oldHangup=renderer!.root.findByProps({testID:'live-hangup-btn'}).props.onPress;
  const before=socket.send.mock.calls.length;
  await act(async()=>{
    mockChangeOwner(ownerB);
    staleFrame({data:'YQ==',rms:0.5});
    staleMessage({data:JSON.stringify({serverContent:{outputTranscription:{text:'late synthetic'}}})});
    oldHangup();
  });
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(mockMedia.stopMic).toHaveBeenCalled();
  expect(mockMedia.stopCamera).toHaveBeenCalled();
  expect(socket.send).toHaveBeenCalledTimes(before);
  expect(requests('/v1/live/words')).toHaveLength(0);
  expect(mockGetUserToken.mock.calls.every(c=>c[0].userId===ownerA.userId)).toBe(true);
  expect(renderer!.root.findByProps({testID:'live-consent-agree'})).toBeTruthy();
  expect(JSON.stringify(renderer!.toJSON())).not.toContain('synthetic tutor caption');
  expect(fallback).not.toHaveBeenCalled();
});
test('local or synced live revocation closes immediately, not just on a React render',async()=>{
  const socket=await start();
  const stale=mockEmitterListeners.get('liveAudioChunk')![0];
  await act(async()=>{
    stale({data:'YQ==',rms:0.4});
    expect(socket.send).toHaveBeenCalledTimes(1);
    mockChangeSettings({liveConsent:false});
    stale({data:'YQ==',rms:0.8});
  });
  expect(socket.send).toHaveBeenCalledTimes(1);
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(mockMedia.stopMic).toHaveBeenCalled();
  expect(requests('/v1/live/words')).toHaveLength(0);
  expect(requests('/v1/live/session/test/end')).toHaveLength(1);
});
test('account locked and before-end both revoke existing direct stream without summary',async()=>{
  const socket=await start();
  const listener=mockEmitterListeners.get('liveAudioChunk')![0];
  await act(async()=>{
    for (const cb of mockLockListeners) cb();
    listener({data:'YQ==',rms:0.9});
    for(const cb of mockBeforeListeners)await cb();
  });
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(socket.send).not.toHaveBeenCalled();
  expect(requests('/v1/live/words')).toHaveLength(0);
});
test('owner change while session mint is pending cannot open late socket or end using the new owner',async()=>{
  const pending=deferred<ReturnType<typeof defaultResponse>>();
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    if(path==='/v1/live/session')return pending.promise;
    return defaultResponse(path,opts);
  });
  await renderCall();
  expect(requests('/v1/live/session')).toHaveLength(1);
  await act(async()=>{mockChangeOwner(ownerB);pending.resolve(defaultResponse('/v1/live/session'));});
  expect(TestSocket.all).toHaveLength(0);
  expect(mockMedia.startMic).not.toHaveBeenCalled();
  expect(requests('/v1/live/session/test/end')).toHaveLength(0);
});
test('words are sent once using bound A and never displayed after owner changes during request',async()=>{
  const pending=deferred<ReturnType<typeof defaultResponse>>();
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    if(path==='/v1/live/words')return pending.promise;
    return defaultResponse(path,opts);
  });
  const socket=await start();
  await tutorCaption(socket);
  await press('live-hangup-btn');
  const words=requests('/v1/live/words');
  expect(words).toHaveLength(1);
  expect(words[0][1].body.turns).toEqual([{role:'assistant',text:'synthetic tutor caption'}]);
  expect(mockGetUserToken.mock.calls.every(c=>c[0].userId===ownerA.userId)).toBe(true);
  await act(async()=>{mockChangeOwner(ownerB);pending.resolve(defaultResponse('/v1/live/words'));});
  expect(words[0][1].signal.aborted).toBe(true);
  expect(JSON.stringify(renderer!.toJSON())).not.toContain('từ mới');
  expect(renderer!.root.findByProps({testID:'live-consent-agree'})).toBeTruthy();
});
test('revocation while waiting for bound end prevents transcript request',async()=>{
  const pending=deferred<ReturnType<typeof defaultResponse>>();
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    if(path.endsWith('/end'))return pending.promise;
    return defaultResponse(path,opts);
  });
  const socket=await start();
  await tutorCaption(socket);
  await press('live-hangup-btn');
  expect(requests('/v1/live/session/test/end')).toHaveLength(1);
  await act(async()=>{mockChangeSettings({liveConsent:false});pending.resolve(defaultResponse('/end'));});
  expect(requests('/v1/live/words')).toHaveLength(0);
});
test('fresh explicit guest call establishes exact guest before requesting media permission',async()=>{
  mockOwner=null;
  await start();
  expect(mockGetToken).toHaveBeenCalledTimes(1);
  expect(mockGetToken.mock.invocationCallOrder[0]).toBeLessThan(mockPermission.mock.invocationCallOrder[0]);
  expect(mockGetUserToken.mock.calls.every(c=>c[0].kind==='guest'&&c[0].userId==='fresh-synthetic-guest')).toBe(true);
  expect(mockMedia.startMic).toHaveBeenCalledTimes(1);
});
test('foreign owner transition during fresh guest creation never starts hardware',async()=>{
  mockOwner=null;
  mockGetToken.mockImplementationOnce(async()=>{mockChangeOwner(ownerB);return 'not-guest';});
  await renderCall();
  expect(mockPermission).not.toHaveBeenCalled();
  expect(TestSocket.all).toHaveLength(0);
  expect(requests('/v1/live/session')).toHaveLength(0);
});
test('real status disabled or exhausted blocks before OS permission, mint and socket',async()=>{
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    if(path==='/v1/live/status')return {enabled:false,remainingSeconds:0,maxCallSeconds:60};
    return defaultResponse(path,opts);
  });
  const fallback=jest.fn();
  await renderCall(false,fallback);
  expect(requests('/v1/live/status')).toHaveLength(1);
  expect(mockPermission).not.toHaveBeenCalled();
  expect(requests('/v1/live/session')).toHaveLength(0);
  expect(TestSocket.all).toHaveLength(0);
  // Quản trị tắt gọi trực tiếp: báo đúng lý do để màn gọi chuyển cách cũ mà không nói "chưa nối được".
  expect(fallback).toHaveBeenCalledWith('live_disabled');
});
test('failed consent sync cannot mint a session',async()=>{
  mockFlush.mockResolvedValueOnce(false);
  await renderCall();
  expect(requests('/v1/live/session')).toHaveLength(0);
  expect(TestSocket.all).toHaveLength(0);
});
test('background closes media without sending private captions',async()=>{
  const socket=await start();
  await tutorCaption(socket);
  await act(async()=>{for(const cb of mockAppListeners)cb('background');});
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(requests('/v1/live/words')).toHaveLength(0);
});
test('explicit voice upgrade closes old ticket before requesting video=true; no camera or video before fresh setup',async()=>{
  const old=await start();
  await press('live-camera-btn');
  await press('live-video-consent-agree');
  const starts=requests('/v1/live/session');
  expect(starts).toHaveLength(2);
  expect(starts.map(c=>c[1].body.video)).toEqual([false,true]);
  const paths=mockRequest.mock.calls.map(c=>c[0]);
  expect(paths.indexOf('/v1/live/session/test/end')).toBeLessThan(paths.lastIndexOf('/v1/live/session'));
  expect(old.close).toHaveBeenCalledTimes(1);
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
  const next=TestSocket.last!;
  expect(next).not.toBe(old);
  await act(async()=>{emitMedia('liveVideoFrame',{data:'YQ=='});});
  expect(next.send).not.toHaveBeenCalled();
  await act(async()=>{next.frame({setupComplete:{}});});
  expect(mockMedia.startCamera).toHaveBeenCalledTimes(1);
  await act(async()=>{emitMedia('liveVideoFrame',{data:'YQ=='});});
  expect(next.send).toHaveBeenCalledTimes(1);
  await act(async()=>{mockChangeSettings({liveVideoConsent:false});emitMedia('liveVideoFrame',{data:'YQ=='});});
  expect(next.send).toHaveBeenCalledTimes(1);
  expect(mockMedia.stopCamera).toHaveBeenCalled();
});
test('denied fresh video mint never opens camera, direct socket or regular fallback',async()=>{
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    if(path==='/v1/live/session'&&opts?.body?.video)throw Error('live_video_disabled');
    return defaultResponse(path,opts);
  });
  const fallback=jest.fn();
  const voice=await start(fallback);
  await press('live-camera-btn');await press('live-video-consent-agree');
  expect(requests('/v1/live/session')).toHaveLength(2);
  expect(voice.close).toHaveBeenCalledTimes(1);
  expect(TestSocket.all).toHaveLength(1);
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
  expect(fallback).not.toHaveBeenCalled();
});
test('owner transition during pending microphone start stops late native mic and does not show old listening UI',async()=>{
  const pending=deferred<boolean>();
  mockMedia.startMic.mockImplementationOnce(()=>pending.promise);
  await renderCall();
  const socket=TestSocket.last!;
  await act(async()=>socket.frame({setupComplete:{}}));
  expect(mockMedia.startMic).toHaveBeenCalledTimes(1);
  await act(async()=>{mockChangeOwner(ownerB);pending.resolve(true);});
  expect(mockMedia.stopMic).toHaveBeenCalledTimes(2);
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(renderer!.root.findByProps({testID:'live-consent-agree'})).toBeTruthy();
});

test('heartbeat uses bound original owner and failure stops direct media instead of continuing',async()=>{
  jest.useFakeTimers();
  try {
    const socket=await start();
    mockSend.mockImplementationOnce(async(_path,_method,_body,_signal,_accept,_retried,auth)=>{
      expect(await auth.getToken()).toBe('bound-synthetic-a');
      throw Error('heartbeat authorization unavailable');
    });
    await act(async()=>{jest.advanceTimersByTime(10_000);});
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0]).toBe('/v1/live/session/test/heartbeat');
    expect(socket.close).toHaveBeenCalledTimes(1);
    expect(mockMedia.stopMic).toHaveBeenCalled();
    expect(requests('/v1/live/words')).toHaveLength(0);
  } finally {
    jest.useRealTimers();
  }
});
test('owner changes while explicit consent waits for store commit: no new-owner grant or hardware',async()=>{
  mockDevice.liveConsent=false;
  const pending=deferred<void>();
  mockUpdate.mockImplementationOnce(async(patch,commitIf)=>{
    await pending.promise;
    if(!commitIf||commitIf())mockChangeSettings(patch);
  });
  await renderCall();
  await press('live-consent-agree');
  expect(mockUpdate).toHaveBeenCalledTimes(1);
  await act(async()=>{mockChangeOwner(ownerB);pending.resolve();});
  expect(mockDevice.liveConsent).toBe(false);
  expect(requests('/v1/live/session')).toHaveLength(0);
  expect(mockPermission).not.toHaveBeenCalled();
});
test('explicit hangup during video upgrade close cancels the replacement ticket',async()=>{
  const pending=deferred<ReturnType<typeof defaultResponse>>();
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    if(path.endsWith('/end'))return pending.promise;
    return defaultResponse(path,opts);
  });
  const voice=await start();
  await press('live-camera-btn');await press('live-video-consent-agree');
  expect(requests('/v1/live/session/test/end')).toHaveLength(1);
  await press('live-hangup-btn');
  await act(async()=>{pending.resolve(defaultResponse('/end'));});
  expect(requests('/v1/live/session')).toHaveLength(1);
  expect(voice.close).toHaveBeenCalledTimes(1);
  expect(TestSocket.all).toHaveLength(1);
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
});
test('failed old voice close blocks new video ticket',async()=>{
  mockRequest.mockImplementation(async(path,opts)=>{
    if(opts?.getToken)await opts.getToken();
    if(path.endsWith('/end'))throw Error('close unavailable');
    return defaultResponse(path,opts);
  });
  const voice=await start();
  await press('live-camera-btn');await press('live-video-consent-agree');
  expect(requests('/v1/live/session')).toHaveLength(1);
  expect(voice.close).toHaveBeenCalledTimes(1);
  expect(TestSocket.all).toHaveLength(1);
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
});

test('typed text stays in the box until the socket accepts it, and subtitles can be hidden',async()=>{
  const socket=await start();
  await tutorCaption(socket);
  expect(JSON.stringify(renderer!.toJSON())).toContain('synthetic tutor caption');
  await press('live-subtitles-btn');
  expect(JSON.stringify(renderer!.toJSON())).not.toContain('synthetic tutor caption');
  await press('live-type-btn');
  await act(async()=>{renderer!.root.findByProps({testID:'live-input'}).props.onChangeText(' xin chào ');});
  const sent=socket.send.mock.calls.length;
  await press('live-send-btn');
  expect(socket.send).toHaveBeenCalledTimes(sent+1);
  expect(String(socket.send.mock.calls.at(-1)?.[0])).toContain('xin chào');
  expect(renderer!.root.findByProps({testID:'live-input'}).props.value).toBe('');
});

test('#18 retries /v1/live/session once after flush when live_consent_required is returned', async () => {
  let sessionCalls = 0;
  mockRequest.mockImplementation(async (path, opts) => {
    if (opts?.getToken) await opts.getToken();
    if (path === '/v1/live/session' && sessionCalls++ === 0) {
      throw Object.assign(new Error('consent'), { code: 'live_consent_required' });
    }
    return defaultResponse(path, opts);
  });
  await renderCall();
  expect(requests('/v1/live/session')).toHaveLength(2);
  expect(mockFlush).toHaveBeenCalledTimes(2);
  expect(TestSocket.all).toHaveLength(1);
});

test('#19 shows error with retry button when /v1/live/words fails', async () => {
  jest.useFakeTimers();
  try {
    let wordsCalls = 0;
    mockRequest.mockImplementation(async (path, opts) => {
      if (opts?.getToken) await opts.getToken();
      if (path === '/v1/live/words') {
        wordsCalls++;
        if (wordsCalls <= 2) throw Object.assign(new Error('down'), { kind: 'offline' });
        return { newWords: [{ vi: 'phở', en: 'noodle soup' }] };
      }
      return defaultResponse(path, opts);
    });
    const socket = await start();
    await tutorCaption(socket);
    await act(async () => {
      renderer!.root.findByProps({ testID: 'live-hangup-btn' }).props.onPress();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(2100);
    });
    expect(wordsCalls).toBe(2);
    expect(renderer!.root.findByProps({ testID: 'live-words-retry' })).toBeTruthy();
    await press('live-words-retry');
    expect(wordsCalls).toBe(3);
    expect(JSON.stringify(renderer!.toJSON())).toContain('phở');
  } finally {
    jest.useRealTimers();
  }
});

test('#20 background moves to ended screen without consent reset; back returns directly', async () => {
  const onBack = jest.fn();
  const socket = await start();
  await tutorCaption(socket);
  await act(async () => { for (const cb of mockAppListeners) cb('background'); });
  expect(renderer!.root.findAllByProps({ testID: 'live-consent-agree' })).toHaveLength(0);
  expect(requests('/v1/live/words')).toHaveLength(0);
  await act(async () => { renderer!.unmount(); renderer = undefined; });

  await act(async () => {
    renderer = create(<LiveTutorCall video={false} onBack={onBack} onHome={jest.fn()} onFallback={jest.fn()} />);
  });
  await act(async () => { TestSocket.last?.frame({ setupComplete: {} }); });
  await press('live-back-btn');
  expect(onBack).toHaveBeenCalledTimes(1);
});
