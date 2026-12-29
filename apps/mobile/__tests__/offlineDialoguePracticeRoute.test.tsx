import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockStore = new Map<string, string>();
const mockRequest = jest.fn();
const mockCompleteLesson = jest.fn();
const mockUserToken = jest.fn();
const mockXHR = jest.fn();
const mockFetch = jest.fn();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStore.set(key, value),
    removeItem: async (key: string) => void mockStore.delete(key) },
}));
jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() }, NativeModules: {}, PermissionsAndroid: {}, Platform: { OS: 'android' },
  Linking: { openSettings: jest.fn() }, Image: 'Image', Pressable: 'Pressable',
  ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput', View: 'View',
  StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  request: (...args: unknown[]) => mockRequest(...args),
}));
jest.mock('../src/audio/playSample', () => ({
  playSample: jest.fn(async () => undefined), stopSample: jest.fn(),
  getSpeechPreferences: async () => ({ dialect: 'north', speed: 1 }),
}));
jest.mock('../src/more/deviceSettings', () => ({
  useReduceMotion: () => true, useDeviceSettings: () => ({ uiLanguage: 'vi', cameraConsent: false }),
  getDeviceSettings: () => ({ uiLanguage: 'vi', cameraConsent: false }), updateDeviceSettings: async () => undefined,
}));
jest.mock('../src/auth/session', () => ({
  session: { getUserToken: (...args: unknown[]) => mockUserToken(...args), info: async () => ({ userId: 'fixture-owner', kind: 'guest' }),
    blockedReason: () => null, onUserChange: () => () => undefined },
}));
jest.mock('../src/chat/chatGateway', () => ({ chatOwner: async () => ({ userId: 'fixture-owner', kind: 'guest' }) }));
jest.mock('../src/chat/useChatVoice', () => ({
  useChatVoice: () => ({ note: '', recording: false, toggle: jest.fn(), clearNote: jest.fn() }),
}));
jest.mock('../src/lesson/learningStore', () => ({ useLearningState: () => ({ srs: {} }),
  completeLesson: (...args: unknown[]) => mockCompleteLesson(...args), addCard: jest.fn() }));
jest.mock('../src/lesson/answerFeedback', () => ({ currentStreak: () => 0, celebrateFinish: jest.fn() }));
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
import { getContentSource, setContentSource } from '../../../packages/content/src/source';
import { RoleplaySubScreen } from '../src/more/RoleplaySubScreen';

let tree: ReactTestRenderer | undefined;
const originalXHR = globalThis.XMLHttpRequest;
const originalFetch = globalThis.fetch;
beforeEach(() => {
  jest.clearAllMocks();
  mockStore.clear();
  globalThis.XMLHttpRequest = mockXHR as unknown as typeof XMLHttpRequest;
  globalThis.fetch = mockFetch as unknown as typeof fetch;
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined; });
  globalThis.XMLHttpRequest = originalXHR;
  globalThis.fetch = originalFetch;
});
const renderedText = () => tree!.root.findAll(n => String(n.type) === 'Text').map(n => n.props.children).flat().join(' ');
const has = (testID: string) => tree!.root.findAll(n => n.props.testID === testID).length > 0;
const sessions = () => tree!.root.findAll(n => typeof n.type === 'function' && n.type.name === 'RoleplaySession');
async function mount(route: string, extra: { lessonId?: string; scenarioId?: string } = {}) {
  const onBack = jest.fn(), open = jest.fn();
  await act(async () => { tree = create(<RoleplaySubScreen route={route} onBack={onBack} open={open} {...extra} />); });
  return { onBack, open };
}
function untouched() {
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockXHR).not.toHaveBeenCalled();
  expect(mockUserToken).not.toHaveBeenCalled();
  expect(mockCompleteLesson).not.toHaveBeenCalled();
}

test.each(['sc5', 'sc6', 'sc7'])('optional route opens exact reviewed %s with no lesson or automatic AI', async id => {
  const scenario = getRoleplayScenarios().find(s => s.id === id)!;
  expect(scenario.reviewed).toBe(true);
  await mount('/nhap-vai?tinh-huong=' + id);
  expect(sessions()).toHaveLength(1);
  expect(sessions()[0].props.scenario.id).toBe(id);
  expect(sessions()[0].props.lessonId).toBeUndefined();
  expect(sessions()[0].props.archived).toBeUndefined();
  expect(renderedText()).toContain(scenario.title);
  expect(has('roleplay-input')).toBe(true);
  expect(has('roleplay-scenario-sc5')).toBe(false);
  untouched();
});

test.each([
  '?tinh-huong=', '?tinh-huong=sc1', '?tinh-huong=unknown',
  '?tinh-huong=sc5&tinh-huong=sc6', '?cuoc=00000000-0000-4000-8000-000000000001&tinh-huong=sc5',
  '?tinh-huong=sc5&extra=x', '?tinh-huong=sc5?x=y', '?tinh-huong=%73c5',
])('rejects invalid/mixed explicit target %s instead of generic scenario or history', async query => {
  await mount('/nhap-vai' + query);
  expect(renderedText()).toContain('Không mở được tình huống này.');
  expect(sessions()).toHaveLength(0);
  expect(has('roleplay-input')).toBe(false);
  expect(has('roleplay-scenario-sc5')).toBe(false);
  untouched();
});

test('mixed lesson props and explicit practice cannot award the old mandatory roleplay lesson', async () => {
  await mount('/nhap-vai?tinh-huong=sc5', { lessonId: 'u1l5', scenarioId: 'sc5' });
  expect(sessions()).toHaveLength(0);
  expect(renderedText()).toContain('Không mở được tình huống này.');
  untouched();
});

test('published scenario that is no longer reviewed cannot open via the explicit practice route', async () => {
  const original = getContentSource();
  const scenario = getRoleplayScenarios().find(s => s.id === 'sc5')!;
  try {
    setContentSource({ ...original, roleplayScenarios: [
      ...(original.roleplayScenarios ?? []).filter(s => s.id !== scenario.id), { ...scenario, reviewed: false },
    ] });
    await mount('/nhap-vai?tinh-huong=sc5');
    expect(renderedText()).toContain('Không mở được tình huống này.');
    expect(sessions()).toHaveLength(0);
    untouched();
  } finally { setContentSource(original); }
});

test('ordinary existing roleplay route still shows chooser and selects the tapped scenario', async () => {
  await mount('/nhap-vai');
  expect(sessions()).toHaveLength(0);
  const picker = tree!.root.findByProps({ testID: 'roleplay-scenario-sc6' });
  await act(async () => { picker.props.onPress(); });
  expect(sessions()).toHaveLength(1);
  expect(sessions()[0].props.scenario.id).toBe('sc6');
  expect(sessions()[0].props.lessonId).toBeUndefined();
  untouched();
});
