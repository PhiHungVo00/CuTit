import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockRequest = jest.fn();
const mockDispatch = jest.fn();
const mockDevice = { voiceConsent: true };

jest.mock('react-native', () => ({
  Image: 'Image',
  Linking: { openSettings: jest.fn(async () => undefined) },
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
}));
jest.mock('@vietlearning/api-client', () => ({
  request: (...args: unknown[]) => mockRequest(...args),
}));
jest.mock('@vietlearning/contracts/api', () => ({
  LiveStatusResponseSchema: {},
}));
jest.mock('../src/call/CallPage', () => ({
  CallPage: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/call/CallView', () => ({
  CallCaptions: 'CallCaptions',
  CallView: 'CallView',
  callViewStyles: { note: {}, extra: {}, menuNote: {} },
  menuItem: () => null,
}));
jest.mock('../src/call/LiveTutorCall', () => ({
  LiveTutorCall: 'LiveTutorCall',
}));
jest.mock('../src/call/useTurnCall', () => ({
  useTurnCall: () => ({
    state: { phase: 'idle', video: false, input: 'voice' },
    dispatch: mockDispatch,
    voice: { recording: false, transcribing: false, level: 0, cancel: jest.fn() },
    voiceError: null,
    words: [],
    turnsLeft: 10,
    slow: false,
    setSlow: jest.fn(),
    replaySlow: jest.fn(),
    messages: [],
  }),
}));
jest.mock('../src/chat/ChatIcon', () => ({ ChatIcon: 'ChatIcon' }));
jest.mock('../src/chat/SessionSummary', () => ({ SessionSummary: 'SessionSummary' }));
jest.mock('../src/chat/summaryItems', () => ({ buildSummary: () => [] }));
jest.mock('../src/i18n/tools', () => ({
  convCallMessages: { useT: () => (key: string) => key },
  conversationMessages: { useT: () => (key: string) => key },
  liveSummaryMessages: { useT: () => (key: string) => key },
}));
jest.mock('../src/more/DetailParts', () => ({ DetailButton: 'DetailButton' }));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice,
  updateDeviceSettings: jest.fn(async () => undefined),
  useDeviceSettings: () => mockDevice,
}));
jest.mock('../src/shell/serviceStatus', () => ({
  serviceMessages: { t: (key: string) => key },
}));
jest.mock('../src/theme', () => ({
  theme: {
    colors: {
      accent: '#286249',
      accentInk: '#fff',
      btnEdge: '#16432f',
      dangerInk: '#783d32',
      dangerSoft: '#fbede6',
      ink: '#29372f',
      inkMuted: '#54645b',
      inkSoft: '#40544a',
      lineStrong: '#c4ccb7',
      surface: '#fffefd',
      surface2: '#eef5eb',
    },
    fonts: { body: 'body', bodyBold: 'bodyBold', display: 'display' },
  },
}));
jest.mock('../src/ui/appAlert', () => ({ appAlert: jest.fn() }));

const { TutorCallScreen } = require('../src/screens/TutorCallScreen') as typeof import('../src/screens/TutorCallScreen');

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockDevice.voiceConsent = true;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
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

test('tapping type instead aborts a pending live status start and starts regular text call', async () => {
  let resolveStatus!: (status: { enabled: boolean; remainingSeconds: number; maxCallSeconds: number }) => void;
  mockRequest.mockReturnValueOnce(
    new Promise(resolve => {
      resolveStatus = resolve;
    }),
  );

  await act(async () => {
    renderer = create(<TutorCallScreen video={false} onBack={jest.fn()} onHome={jest.fn()} />);
  });

  await act(async () => {
    renderer!.root.findByProps({ testID: 'call-start-btn' }).props.onPress();
  });
  await act(async () => {
    renderer!.root.findByProps({ testID: 'call-type-instead-btn' }).props.onPress();
  });

  expect(mockDispatch).toHaveBeenCalledWith({ type: 'START', video: false });
  expect(mockDispatch).toHaveBeenCalledWith({ type: 'USE_TEXT' });

  await act(async () => {
    resolveStatus({ enabled: true, remainingSeconds: 300, maxCallSeconds: 300 });
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(renderer!.root.findAllByType('LiveTutorCall' as never)).toHaveLength(0);
});
