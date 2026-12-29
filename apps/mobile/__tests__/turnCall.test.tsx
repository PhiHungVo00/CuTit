import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

type Recording = { path: string; durationMs: number; endpointReason?: string };
const mockRecorder = {
  state: 'idle' as string,
  result: null as Recording | null,
  errorCode: null as string | null,
  endpointSupported: true,
  start: jest.fn(async () => undefined),
  stop: jest.fn(async () => undefined),
  cancel: jest.fn(async () => undefined),
};
let mockSetRecorder: (() => void) | undefined;
const mockTranscribe = jest.fn();
const mockSendTurn = jest.fn();
const mockPlay = jest.fn();
const mockRequest = jest.fn();
const mockAddCard = jest.fn();
const mockAlert = jest.fn();
const mockFlushConsent = jest.fn(async()=>true);
const mockSaveConsent = jest.fn(async(patch:object) => { Object.assign(mockDevice, patch); });
const mockAppListeners = new Set<(state: string) => void>();
const mockEmitter = new Map<string, Set<(event?: unknown) => void>>();
const mockMedia = { startCamera: jest.fn(async () => true), stopCamera: jest.fn() };
const mockDevice = { voiceConsent: true, cameraConsent: true, uiLanguage: 'vi' };
let mockOwnerId='synthetic';
const mockOwnerChanges=new Set<(event:{userId:string;reason:string})=>void>();
function switchOwner(id:string){mockOwnerId=id;mockOwnerChanges.forEach(fn=>fn({userId:id,reason:'signed-in'}));}
let mockCameraVersion = '2';
const mockSettingsListeners = new Set<()=>void>();
let mockLive: { onFallback(reason: string): void } | undefined;

jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (_: string, cb: (state: string) => void) => {
      mockAppListeners.add(cb);
      return { remove: () => mockAppListeners.delete(cb) };
    },
  },
  Image: 'Image', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', View: 'View',
  Linking: { openSettings: jest.fn() },
  StyleSheet: { create: (styles: object) => styles },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  NativeModules: { CuTitLiveMedia: mockMedia },
  NativeEventEmitter: class {
    addListener(name: string, cb: (event?: unknown) => void) {
      const set = mockEmitter.get(name) ?? new Set();
      set.add(cb);
      mockEmitter.set(name, set);
      return { remove: () => set.delete(cb) };
    }
  },
  PermissionsAndroid: {
    PERMISSIONS: { CAMERA: 'camera', RECORD_AUDIO: 'mic' }, RESULTS: { GRANTED: 'granted' },
    request: async () => 'granted',
  },
  Platform: { OS: 'android' },
  requireNativeComponent: () => 'CameraPreview',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true, default: 'Svg', Defs: 'Defs', Ellipse: 'Ellipse', LinearGradient: 'LinearGradient',
  Path: 'Path', RadialGradient: 'RadialGradient', Rect: 'Rect', Stop: 'Stop',
}));
jest.mock('@vietlearning/api-client', () => {
  class GatewayRequestError extends Error {
    kind; status; code; details;
    constructor(...args: [string, string, number?, string?, object?]) {
      super(args[1]);
      this.kind = args[0];
      this.status = args[2];
      this.code = args[3];
      this.details = args[4];
    }
  }
  return { GatewayRequestError, request: (path: string, opts: unknown) => path === '/v1/sync'
    ? Promise.resolve({snapshot:{userId:mockOwnerId,consents:[{key:'camera',version:mockCameraVersion},{key:'voice',version:'4'}]}})
    : mockRequest(path, opts) };
});
jest.mock('@vietlearning/shared/audio/focus', () => ({ acquireAudio: () => () => undefined }));
jest.mock('../src/audio/playSample', () => ({
  playSample: (...args: unknown[]) => mockPlay(...args),
  stopSample: jest.fn(),
}));
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => ({ userId: mockOwnerId, kind: 'guest' }),
    blockedReason: () => null,
    onUserChange: (fn:(event:{userId:string;reason:string})=>void) => {mockOwnerChanges.add(fn);return()=>mockOwnerChanges.delete(fn);},
  },
}));
jest.mock('../src/call/LiveTutorCall', () => ({
  LiveTutorCall: (props: { onFallback(reason: string): void }) => {
    mockLive = props;
    return null;
  },
}));
jest.mock('../src/chat/ChatIcon', () => ({ ChatIcon: 'ChatIcon' }));
jest.mock('../src/chat/chatGateway', () => ({
  chatOwner: async () => ({ userId: mockOwnerId, kind: 'guest' }),
  sendTurn: (...args: unknown[]) => mockSendTurn(...args),
  summarize: jest.fn(),
  transcribe: (...args: unknown[]) => mockTranscribe(...args),
}));
const mockAppend = jest.fn();
jest.mock('../src/chat/historyStore', () => ({
  appendRealChatTurn: (...args: unknown[]) => mockAppend(...args),
  deleteChatHistory: jest.fn(),
  listChatHistory: async () => [],
  saveChatSummary: jest.fn(),
}));
jest.mock('../src/lesson/learningStore', () => ({
  addCard: (...args: unknown[]) => mockAddCard(...args),
  useLearningState: () => ({ srs: {} }),
}));
jest.mock('../src/more/DetailParts', () => ({ DetailButton: 'DetailButton' }));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice, readDeviceSettings: async () => mockDevice, subscribeDeviceSettingsChanges: (fn:()=>void) => { mockSettingsListeners.add(fn); return()=>mockSettingsListeners.delete(fn); },
  updateDeviceSettings: (patch:object)=>mockSaveConsent(patch),
  useDeviceSettings: () => mockDevice,
}));
jest.mock('../src/record/usePcmRecorder', () => ({
  usePcmRecorder: () => {
    const [, update] = require('react').useState(0);
    mockSetRecorder = () => update((n: number) => n + 1);
    return { ...mockRecorder };
  },
}));
jest.mock('../src/sync/syncEngine', () => ({ flush: (...a:unknown[])=>{void a; return mockFlushConsent();} }));
jest.mock('../src/shell/serviceStatus', () => ({ serviceMessages: { t: (key: string) => key } }));
jest.mock('../src/ui/appAlert', () => ({ appAlert: (...args: unknown[]) => mockAlert(...args) }));

const { GatewayRequestError } = require('@vietlearning/api-client') as typeof import('@vietlearning/api-client');
const { conversationMessages, convCallMessages } = require('../src/i18n/tools') as typeof import('../src/i18n/tools');
const { TutorCallScreen } = require('../src/screens/TutorCallScreen') as typeof import('../src/screens/TutorCallScreen');

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let finishSpeaking: () => void;
let consoleError: jest.SpyInstance;
const reply = (text: string, extra: object = {}) => ({
  type: 'done', turnId: 't', reply: text, completedTasks: [], mock: false, newWords: [], ...extra,
});

beforeEach(() => {
  if(mockOwnerId!=='synthetic')switchOwner('synthetic');
  mockDevice.cameraConsent = true; mockCameraVersion='2'; mockSettingsListeners.forEach(fn=>fn());
  jest.clearAllMocks();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  Object.assign(mockRecorder, { state: 'idle', result: null, errorCode: null });
  mockDevice.voiceConsent = true;
  mockLive = undefined;
  mockAppListeners.clear();
  mockEmitter.clear();
  mockRequest.mockResolvedValue({ turns: { used: 3, limit: 20 } });
  mockPlay.mockImplementation(() => new Promise<void>(resolve => { finishSpeaking = resolve; }));
  mockTranscribe.mockResolvedValue({ text: 'Tôi muốn uống phở', mock: false });
  mockSendTurn.mockResolvedValue(reply('Bạn muốn ăn phở à?', { remaining: { turns: 16 } }));
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});
afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

const find = (testID: string) => renderer!.root.findByProps({ testID });
const press = async (testID: string) => { await act(async () => { find(testID).props.onPress(); }); };
const screen = () => JSON.stringify(renderer!.toJSON());
/** Mở màn, bấm gọi, rồi để gọi trực tiếp chuyển sang gọi theo lượt với lý do cho trước. */
async function startRegular(reason: string, video = false) {
  await act(async () => { renderer = create(<TutorCallScreen video={video} onBack={jest.fn()} onHome={jest.fn()} />); });
  await press('call-start-btn');
  await act(async () => { mockLive!.onFallback(reason); });
}
async function say(recording: Recording = { path: '/tmp/a.wav', durationMs: 1500, endpointReason: 'speech-end' }) {
  await act(async () => {
    mockRecorder.state = 'done';
    mockRecorder.result = recording;
    mockSetRecorder!();
  });
}

test('màn chờ có luật tính lượt và số lượt còn lại trước khi gọi', async () => {
  await act(async () => { renderer = create(<TutorCallScreen video={false} onBack={jest.fn()} onHome={jest.fn()} />); });
  expect(find('call-turn-rule').props.children).toBe(convCallMessages.t('turnRule'));
  expect(find('call-turns-left').props.children).toBe(conversationMessages.t('turnsLeft', { n: 17 }));
  expect(mockRecorder.start).not.toHaveBeenCalled();
});

test('hết giờ gọi trực tiếp: báo lý do, nghe, trả lời rồi tự nghe tiếp', async () => {
  await startRegular('quota_exceeded');
  expect(find('live-fallback').props.children).toBe(convCallMessages.t('liveQuota'));
  expect(mockRecorder.start).toHaveBeenCalledTimes(1);
  await say();
  expect(mockSendTurn).toHaveBeenCalledTimes(1);
  expect(mockSendTurn.mock.calls[0][1]).toMatchObject({ userText: 'Tôi muốn uống phở', mode: 'call' });
  expect(mockPlay).toHaveBeenCalledWith('Bạn muốn ăn phở à?', expect.objectContaining({ slow: false }));
  expect(screen()).toContain('Bạn muốn ăn phở à?');
  expect(screen()).toContain(convCallMessages.t('turnsShort', { n: 16 }));
  // Chưa đọc xong thì micro chưa mở lại.
  expect(mockRecorder.start).toHaveBeenCalledTimes(1);
  await act(async () => { finishSpeaking(); });
  expect(mockRecorder.start).toHaveBeenCalledTimes(2);
  // Giống web: cuộc gọi không vào lịch sử trò chuyện.
  expect(mockAppend).not.toHaveBeenCalled();
});

test('quản trị tắt gọi trực tiếp thì chuyển cách cũ mà không báo lỗi nối', async () => {
  await startRegular('live_disabled');
  expect(renderer!.root.findAllByProps({ testID: 'live-fallback' })).toHaveLength(0);
  expect(mockRecorder.start).toHaveBeenCalledTimes(1);
});

test('không nghe thấy gì thì dừng chờ, không tự mở micro mãi', async () => {
  await startRegular('unavailable');
  await say({ path: '/tmp/a.wav', durationMs: 5000, endpointReason: 'no-speech' });
  expect(mockTranscribe).not.toHaveBeenCalled();
  expect(find('call-status').props.children).toBe(conversationMessages.t('voice.no-speech'));
  await press('call-resume-btn');
  expect(mockRecorder.start).toHaveBeenCalledTimes(2);
});

test('lỗi mạng giữ câu đang chờ, gửi lại không thêm dòng mới', async () => {
  await startRegular('unavailable');
  mockSendTurn.mockRejectedValueOnce(new GatewayRequestError('offline', 'mất mạng'));
  await say();
  await press('call-retry-btn');
  expect(mockSendTurn).toHaveBeenCalledTimes(2);
  expect(mockSendTurn.mock.calls[1][1]).toMatchObject({ userText: 'Tôi muốn uống phở', history: [] });
  await press('call-more-btn');
  await press('call-transcript-btn');
  expect(screen().split('Tôi muốn uống phở')).toHaveLength(2);
});

test('hết lượt trong ngày: kết thúc, giải thích và không mời gọi lại', async () => {
  await startRegular('unavailable');
  mockSendTurn.mockRejectedValueOnce(new GatewayRequestError('quota', 'hết lượt', 429, 'quota_exceeded'));
  await say();
  expect(find('call-summary').props.children).toBe(conversationMessages.t('callSummary', { n: 0 }));
  expect(screen()).toContain(conversationMessages.t('quotaStillFree'));
  expect(renderer!.root.findAllByProps({ testID: 'call-again-btn' })).toHaveLength(0);
});

test('micro bị từ chối thì gõ chữ để gọi tiếp', async () => {
  await startRegular('mic');
  expect(find('call-mic-error')).toBeTruthy();
  await act(async () => { find('call-input').props.onChangeText('Xin chào'); });
  await press('call-send-btn');
  expect(mockSendTurn.mock.calls[0][1]).toMatchObject({ userText: 'Xin chào' });
});

test('chưa đồng ý gửi giọng nói thì hỏi trước, chưa mở micro', async () => {
  mockDevice.voiceConsent = false;
  await startRegular('unavailable');
  expect(mockAlert).toHaveBeenCalledTimes(1);
  expect(mockRecorder.start).not.toHaveBeenCalled();
  const [, agree] = mockAlert.mock.calls[0][2] as { onPress(): void }[];
  await act(async () => { agree.onPress(); for(let i=0;i<25;i++) await Promise.resolve(); await new Promise<void>(resolve=>setTimeout(resolve,10)); });
  expect(mockSaveConsent).toHaveBeenCalledWith({voiceConsent:true});
  expect(mockFlushConsent).toHaveBeenCalled();
  expect(mockDevice.voiceConsent).toBe(true);
  expect(mockRecorder.start).toHaveBeenCalledTimes(1);
});

test('gọi video: mỗi câu nói kèm đúng một ảnh mới nhất, tắt camera thì thôi', async () => {
  await startRegular('unavailable', true);
  expect(mockMedia.startCamera).toHaveBeenCalledWith(true);
  await act(async () => { for (const cb of mockEmitter.get('liveVideoFrame')!) cb({ data: 'YW5o' }); });
  await say();
  expect(mockSendTurn.mock.calls[0][1]).toMatchObject({ imageBase64: 'YW5o' });
  await act(async () => { finishSpeaking(); });
  await press('call-camera-btn');
  expect(mockMedia.stopCamera).toHaveBeenCalled();
  expect(find('call-camera-note').props.children).toBe(convCallMessages.t('cameraStopped'));
  await say({ path: '/tmp/b.wav', durationMs: 1500, endpointReason: 'speech-end' });
  expect(mockSendTurn.mock.calls[1][1].imageBase64).toBeUndefined();
});

test('gác máy: tổng kết có lỗi đã sửa và từ mới, thêm vào ôn tập cùng khóa với web', async () => {
  await startRegular('unavailable');
  mockSendTurn.mockImplementationOnce(async (_owner, _input, onEvent) => {
    onEvent({ type: 'correction', correction: { original: 'uống phở', corrected: 'Ăn phở', explanation: 'Phở là món ăn.' } });
    return reply('Ăn phở nhé!', { newWords: [{ vi: 'Phở', en: 'noodle soup' }] });
  });
  await say();
  await press('call-hangup-btn');
  await press('summary-add-all');
  expect(mockAddCard.mock.calls.map(([card]) => card)).toEqual([
    { itemRef: 'roleplay:ăn phở', front: 'Ăn phở', back: `${conversationMessages.t('youSaid', { text: 'uống phở' })} Phở là món ăn.`, source: 'conversation' },
    { itemRef: 'conv:word:phở', front: 'phở', back: 'noodle soup', source: 'conversation' },
  ]);
});

test('rời app khi đang nghe thì đóng micro và chờ bấm nói tiếp', async () => {
  await startRegular('unavailable');
  await act(async () => { mockRecorder.state = 'recording'; mockSetRecorder!(); });
  await act(async () => { for (const cb of mockAppListeners) cb('background'); });
  expect(mockRecorder.cancel).toHaveBeenCalled();
  expect(find('call-resume-btn')).toBeTruthy();
});

test('video call refuses stale camera consent before opening native camera', async () => {
  mockCameraVersion='1';
  await startRegular('unavailable', true);
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
  await say();
  expect(mockSendTurn.mock.calls[0][1].imageBase64).toBeUndefined();
});
test('video camera revoke clears the last frame and keeps a real voice-only turn', async () => {
  await startRegular('unavailable', true);
  expect(mockMedia.startCamera).toHaveBeenCalled();
  await act(async()=>{ for(const cb of mockEmitter.get('liveVideoFrame') ?? []) cb({data:'YW5o'}); });
  await act(async()=>{ mockDevice.cameraConsent=false; mockSettingsListeners.forEach(fn=>fn()); });
  expect(mockMedia.stopCamera).toHaveBeenCalled();
  await say();
  expect(mockSendTurn.mock.calls[0][1].imageBase64).toBeUndefined();
});

test('remote camera revoke before flip does not reopen the native camera', async () => {
  await startRegular('unavailable', true);
  expect(mockMedia.startCamera).toHaveBeenCalledTimes(1);
  mockCameraVersion='1';
  await press('call-flip-btn');
  expect(mockMedia.startCamera).toHaveBeenCalledTimes(1);
  expect(mockMedia.stopCamera).toHaveBeenCalled();
});

test('speech result for A admitted by recorder but owner switches before reducer/effect: never send or retry under B',async()=>{
  await startRegular('unavailable');
  let deliver!:(result:{text:string;mock:boolean})=>void;
  mockTranscribe.mockImplementationOnce(()=>new Promise(r=>deliver=r));
  await say();expect(mockTranscribe).toHaveBeenCalledTimes(1);expect(mockSendTurn).not.toHaveBeenCalled();
  await act(async()=>{
    // Promise success schedules HEARD within this batched turn. Switch owner
    // before React flushes the thinking effect, with real conversation clearing.
    deliver({text:'synthetic owner A speech',mock:false});
    await Promise.resolve();await Promise.resolve();
    switchOwner('synthetic-b');
  });
  expect(mockSendTurn).not.toHaveBeenCalled();expect(screen()).not.toContain('synthetic owner A speech');
  expect(renderer!.root.findAllByProps({testID:'call-retry-btn'})).toHaveLength(0);
});
