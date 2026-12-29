import React from 'react';
import { Buffer } from 'buffer';
import { act, create, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';

const mockArchive = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: { getItem: async (key: string) => mockArchive.get(key) ?? null, setItem: async (key: string, value: string) => void mockArchive.set(key, value), removeItem: async (key: string) => void mockArchive.delete(key) } }));

const mockRequest = jest.fn();
const mockPhoto = jest.fn(async () => ({ base64: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64'), uri: 'file:///fixture.jpg' }));
const mockCompleteLesson = jest.fn(() => ({ xp: 10 }));
const mockAddCard = jest.fn();
const mockCelebrate = jest.fn();
const mockGetUserToken = jest.fn(async () => 'test-only-owner-token');

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() }, NativeModules: {}, PermissionsAndroid: {},
  Platform: { OS: 'android' }, Linking: { openSettings: jest.fn() },
  Image: 'Image', Pressable: 'Pressable', ScrollView: 'ScrollView',
  Text: 'Text', TextInput: 'TextInput', View: 'View',
  StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  request: (path: string, options: unknown) => path === '/v1/sync'
    ? Promise.resolve({ snapshot: {
      userId: 'test-owner', consents: [{ key: 'camera', version:'2' }],
      profile: { level: 4, dialect: 'south' },
      preferences: { dialect: 'south', persona: 'co_giao', correctionLevel: 'strict' },
    } })
    : mockRequest(path, options),
}));
jest.mock('../src/sync/syncEngine', () => ({ flush: async () => true }));
jest.mock('../src/audio/playSample', () => ({
  playSample: jest.fn(async () => undefined), stopSample: jest.fn(),
  getSpeechPreferences: async () => ({ dialect: 'north', rate: 1 }),
}));
jest.mock('../src/more/deviceSettings', () => ({
  useReduceMotion: () => true,
  useDeviceSettings: () => ({ uiLanguage: 'vi', cameraConsent: true }),
  getDeviceSettings: () => ({ uiLanguage: 'vi', cameraConsent: true }),
  readDeviceSettings: async () => ({ uiLanguage: 'vi', cameraConsent: true }),
  subscribeDeviceSettingsChanges: () => () => undefined,
  updateDeviceSettings: async () => undefined,
}));
jest.mock('../src/auth/session', () => ({
  session: { getUserToken: (...args: []) => mockGetUserToken(...args), info: async () => ({ userId: 'test-owner', kind: 'guest' }), blockedReason: () => null, onUserChange: () => () => undefined },
}));
jest.mock('../src/chat/chatGateway', () => ({
  chatOwner: async () => ({ userId: 'test-owner', kind: 'guest' }),
}));
jest.mock('../src/chat/useChatVoice', () => ({
  useChatVoice: () => ({ note: '', recording: false, toggle: jest.fn(), toggleBound: jest.fn(), showFailure: jest.fn(), clearNote: jest.fn() }),
}));
jest.mock('../src/chat/studyPhoto', () => ({
  ...jest.requireActual('../src/chat/studyPhoto'),
  pickStudyPhoto: () => mockPhoto(),
}));
jest.mock('../src/lesson/learningStore', () => ({
  useLearningState: () => ({ srs: {} }),
  completeLesson: (...args: []) => mockCompleteLesson(...args),
  addCard: (...args: []) => mockAddCard(...args),
}));
jest.mock('../src/lesson/answerFeedback', () => ({
  currentStreak: () => 3,
  celebrateFinish: (...args: unknown[]) => mockCelebrate(...args),
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/chat/ChatIcon', () => ({ ChatIcon: 'ChatIcon' }));
jest.mock('../src/lesson/LessonIcons', () => ({ SpeakerIcon: 'SpeakerIcon' }));
jest.mock('../src/more/MoreParts', () => ({ MoreIcon: 'MoreIcon', MoreZoneHeader: 'MoreZoneHeader' }));
jest.mock('../src/more/moreData', () => ({
  CAST_IMAGES: { mai: 1, elder: 1, wave: 1, happy: 1, think: 1, coach: 1 },
}));
jest.mock('../src/more/DetailParts', () => ({ DetailPage: 'DetailPage' }));
jest.mock('../src/more/WebControls', () => ({ PrimaryButton: 'PrimaryButton', QuietButton: 'QuietButton' }));
jest.mock('../src/shell/serviceStatus', () => ({ serviceMessages: { t: (key: string) => key } }));

import { getRoleplayScenarios } from '../../../packages/content/src/scenarios/scenarios';
import { RoleplaySubScreen } from '../src/more/RoleplaySubScreen';
import { appendRealChatTurn, listChatHistory } from '../src/chat/historyStore';
import { CameraStudyPage } from '../src/more/CameraStudyPage';
import { studyPhotoMessages } from '../src/chat/studyPhoto';
import { conversationMessages } from '../src/i18n/tools';

let renderer: ReactTestRenderer;
const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const originalXHR = globalThis.XMLHttpRequest;

class MockXHR {
  static events: Array<Record<string, unknown>> = [];
  static lastBody: { history?: unknown[] } = {};
  status = 200;
  responseText = '';
  onprogress: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onload: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  abort() {}
  send(body: string) {
    MockXHR.lastBody = JSON.parse(body);
    this.responseText = MockXHR.events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('');
    queueMicrotask(() => this.onprogress?.());
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockArchive.clear();
  MockXHR.events = [];
  MockXHR.lastBody = {};
  env.IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as unknown as { XMLHttpRequest: typeof MockXHR }).XMLHttpRequest = MockXHR;
});
afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  (globalThis as unknown as { XMLHttpRequest: typeof originalXHR }).XMLHttpRequest = originalXHR;
  delete env.IS_REACT_ACT_ENVIRONMENT;
});

function renderedTexts(): string {
  return renderer.root.findAll(node => String(node.type) === 'Text').map(n => n.props.children).flat().join(' ');
}
function byId(id: string) { return renderer.root.findByProps({ testID: id }); }
function buttonWithText(label: string): ReactTestInstance[] {
  return renderer.root.findAll(node => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'button' &&
    node.findAll(child => String(child.type) === 'Text').some(child => child.props.children === label));
}
const scenario = getRoleplayScenarios()[0];
const events = (mock: boolean) => [
  { type: 'token', text: mock ? 'Câu trả lời giả' : 'Câu trả lời thật' },
  { type: 'correction', correction: { original: mock ? 'Từ giả' : 'Từ thật', corrected: mock ? 'Sửa giả' : 'Sửa thật', explanation: mock ? 'Giải thích giả' : 'Giải thích thật' } },
  { type: 'done', turnId: '00000000-0000-4000-8000-000000000001', reply: mock ? 'Câu trả lời giả' : 'Câu trả lời thật',
    mock, completedTasks: [0], newWords: [{ vi: mock ? 'Nhãn giả' : 'Nhãn thật', en: mock ? 'fake' : 'real' }] },
];
async function roleplay() {
  await act(async () => {
    renderer = create(<RoleplaySubScreen scenarioId={scenario.id} lessonId="test-lesson" route="/nhap-vai" open={jest.fn()} onBack={jest.fn()} />);
  });
}
async function sendRoleplay(text: string, mock: boolean) {
  MockXHR.events = events(mock);
  await act(async () => { byId('roleplay-input').props.onChangeText(text); });
  await act(async () => { byId('roleplay-send').props.onPress(); await Promise.resolve(); await Promise.resolve(); });
}

test('mock-only roleplay retains typed text, reports unavailable and cannot earn XP or SRS', async () => {
  await roleplay();
  await sendRoleplay('Người học gõ thật', true);
  expect(renderedTexts()).toContain('Người học gõ thật');
  expect(renderedTexts()).toContain('Cu Tít đang bận');
  expect(renderedTexts()).not.toContain('Câu trả lời giả');
  expect(renderedTexts()).not.toContain('Sửa giả');
  await act(async () => { byId('roleplay-finish').props.onPress(); });
  expect(renderedTexts()).toContain(conversationMessages.t('nothingToReview'));
  expect(renderedTexts()).not.toContain('Nhãn giả');
  expect(mockCompleteLesson).not.toHaveBeenCalled();
  expect(mockAddCard).not.toHaveBeenCalled();
});

test('roleplay excludes failed/mock history and counts only a subsequent true provider turn', async () => {
  await roleplay();
  await sendRoleplay('Câu gõ trước', true);
  await sendRoleplay('Câu gõ mới', false);
  expect(MockXHR.lastBody.history).toEqual([]);
  expect(MockXHR.lastBody).toMatchObject({
    targetDialect: scenario.targetDialect === 'all' ? 'south' : scenario.targetDialect,
    learnerLevel: 4, persona: 'co_giao', correctionLevel: 'strict',
  });
  expect(renderedTexts()).toContain('Câu trả lời thật');
  expect(renderedTexts()).toContain('Sửa thật');
  await act(async () => { byId('roleplay-finish').props.onPress(); });
  expect(mockCompleteLesson).toHaveBeenCalledWith('test-lesson', { total: scenario.tasks.length, firstTryCorrect: 1 });
  expect(mockCelebrate).toHaveBeenCalledWith(3);
  expect(renderedTexts()).toContain('nhãn thật');
  expect(renderedTexts()).not.toContain('nhãn giả');
  const review = buttonWithText(conversationMessages.t('addToReview'));
  expect(review).toHaveLength(2);
  await act(async () => { review[1].props.onPress(); });
  expect(mockAddCard).toHaveBeenCalledWith({ itemRef: 'conv:word:nhãn thật', front: 'nhãn thật', back: 'real', source: 'conversation' });
});

async function camera() {
  await act(async () => {
    renderer = create(<CameraStudyPage onBack={jest.fn()} />);
  });
}
async function choosePhoto() {
  const button = renderer.root.findByProps({ label: studyPhotoMessages.t('pick') });
  await act(async () => { button.props.onPress(); await Promise.resolve(); await Promise.resolve(); });
}
test('old-server mock image labels never render or provide a Save action; retry can save genuine label', async () => {
  await camera();
  mockRequest.mockResolvedValueOnce({ mock: true, items: [{ vi: 'Nhãn giả', en: 'fake' }] });
  await choosePhoto();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(renderedTexts()).toContain(studyPhotoMessages.t('error'));
  expect(renderedTexts()).not.toContain('Nhãn giả');
  expect(buttonWithText(studyPhotoMessages.t('save'))).toHaveLength(0);
  expect(mockAddCard).not.toHaveBeenCalled();
  mockRequest.mockResolvedValueOnce({ mock: false, items: [{ vi: 'cái cốc', en: 'cup' }] });
  await choosePhoto();
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(renderedTexts()).toContain('cái cốc');
  const save = buttonWithText(studyPhotoMessages.t('save'));
  expect(save).toHaveLength(1);
  await act(async () => { save[0].props.onPress(); });
  expect(mockAddCard).toHaveBeenCalledWith({ itemRef: 'vision:cái cốc', front: 'cái cốc', back: 'cup', source: 'vision' });
});

test('real empty recognition remains genuine empty result, not fabricated labels', async () => {
  await camera();
  mockRequest.mockResolvedValueOnce({ mock: false, items: [] });
  await choosePhoto();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(renderedTexts()).toContain(studyPhotoMessages.t('none'));
  expect(renderedTexts()).toContain(studyPhotoMessages.t('emptyHint'));
  expect(buttonWithText(studyPhotoMessages.t('save'))).toHaveLength(0);
});

test('roleplay archive restores the actual saved transcript and resumes without re-crediting a lesson', async () => {
  const id = '00000000-0000-4000-8000-000000000077';
  await appendRealChatTurn('test-owner', {
    id, scenarioId: scenario.id, turnsSince: 1, mock: false,
    user: { id: 1, role: 'user', text: 'Câu đã nhập vai thật' },
    tutor: { id: 2, role: 'tutor', text: 'Đáp lời đã lưu thật' },
  }, () => true);
  await act(async () => {
    renderer = create(<RoleplaySubScreen route={'/nhap-vai?cuoc=' + id} open={jest.fn()} onBack={jest.fn()} />);
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(renderedTexts()).toContain('Câu đã nhập vai thật');
  expect(renderedTexts()).toContain('Đáp lời đã lưu thật');
  await sendRoleplay('Lượt mới thật', false);
  expect(MockXHR.lastBody.history).toEqual([
    { role: 'user', text: 'Câu đã nhập vai thật' },
    { role: 'tutor', text: 'Đáp lời đã lưu thật' },
  ]);
  const rows = await listChatHistory('test-owner', () => true);
  expect(rows[0].messages).toHaveLength(4);
  expect(rows[0].scenarioId).toBe(scenario.id);
  await act(async () => { byId('roleplay-finish').props.onPress(); });
  expect(mockCompleteLesson).not.toHaveBeenCalled();
});

test('roleplay archive route cannot reveal another owner transcript', async () => {
  const id = '00000000-0000-4000-8000-000000000078';
  await appendRealChatTurn('other-owner', {
    id, scenarioId: scenario.id, turnsSince: 1, mock: false,
    user: { id: 1, role: 'user', text: 'Riêng của người khác' },
    tutor: { id: 2, role: 'tutor', text: 'Không được hiện' },
  }, () => true);
  await act(async () => {
    renderer = create(<RoleplaySubScreen route={'/nhap-vai?cuoc=' + id} open={jest.fn()} onBack={jest.fn()} />);
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  expect(renderedTexts()).not.toContain('Riêng của người khác');
  expect(renderedTexts()).toContain('Không mở được cuộc trò chuyện đã lưu.');
  expect(mockCompleteLesson).not.toHaveBeenCalled();
});
