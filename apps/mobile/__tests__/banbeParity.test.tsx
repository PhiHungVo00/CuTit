import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockAttachmentUrl = jest.fn();
const mockPlayRemoteAudio = jest.fn<Promise<void>, [string]>(async () => undefined);
const mockStopSample = jest.fn();
const mockShare = jest.fn();
const mockAcceptInvite = jest.fn();
const mockGetSocialMe = jest.fn();
const mockListFriends = jest.fn();
const mockListConversations = jest.fn();
const mockCreateGroup = jest.fn();
const mockRequest = jest.fn();

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Linking: { openSettings: jest.fn(async () => undefined) },
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? require('react').createElement('Modal', null, children) : null,
  NativeModules: {},
  Platform: { OS: 'android', select: (map: Record<string, string>) => map.android ?? map.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Share: { share: (...args: unknown[]) => mockShare(...args), sharedAction: 'sharedAction' },
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
}));

jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    kind: string;
    status?: number;
    code?: string;
    constructor(kind: string, message: string, status?: number, code?: string) {
      super(message);
      this.kind = kind;
      this.status = status;
      this.code = code;
    }
  },
  gatewayBaseUrl: () => 'https://gw.example',
  request: (...args: unknown[]) => mockRequest(...args),
}));

jest.mock('@vietlearning/api-client/feedback', () => ({
  listMyFeedback: jest.fn(async () => { throw Object.assign(new Error('offline'), { kind: 'offline' }); }),
}));

jest.mock('@vietlearning/api-client/social', () => ({
  createSocialRest: () => ({
    attachmentUrl: (...args: unknown[]) => mockAttachmentUrl(...args),
    getSocialMe: (...args: unknown[]) => mockGetSocialMe(...args),
    listFriends: (...args: unknown[]) => mockListFriends(...args),
    createGroup: (...args: unknown[]) => mockCreateGroup(...args),
    listGroupMembers: jest.fn(async () => ({ members: [], nextCursor: null })),
    muteConversation: jest.fn(async () => undefined),
    getConversation: jest.fn(),
  }),
  createRealtime: () => ({
    state: 'online',
    onState: () => () => undefined,
    on: () => () => undefined,
    connect: () => undefined,
    close: () => undefined,
  }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

jest.mock('../src/audio/playSample', () => ({
  playRemoteAudio: (url: string) => mockPlayRemoteAudio(url),
  stopSample: () => mockStopSample(),
}));

jest.mock('../src/auth/session', () => ({
  authErrorMessage: (e: unknown) => String(e),
  session: {
    info: async () => ({ userId: '11111111-1111-4111-8111-111111111111', kind: 'account' }),
    getToken: async () => 'tok',
    getAccountToken: async () => 'tok',
    getUserToken: async () => 'tok',
    blockedReason: () => null,
    onUserChange: () => () => undefined,
    onBeforeEnd: () => () => undefined,
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => ({ uiLanguage: 'vi', sfx: true }),
  useDeviceSettings: () => ({ uiLanguage: 'vi', sfx: true }),
  updateDeviceSettings: jest.fn(async () => undefined),
  useReduceMotion: () => true,
}));

jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/friends/FriendAvatar', () => ({ FriendAvatar: 'FriendAvatar' }));
jest.mock('../src/friends/FriendDiscovery', () => ({
  FriendDiscovery: () => null,
  SuggestMeSwitch: () => null,
}));
jest.mock('../src/friends/friendsApi', () => ({
  dayKey: () => '2026-12-30',
  friendsApi: {
    accept: (...args: unknown[]) => mockAcceptInvite(...args),
    list: (...args: unknown[]) => mockListFriends(...args),
    invite: jest.fn(async () => ({ code: 'ABCD-2345', expiresAt: '2026-12-31T00:00:00Z' })),
  },
  loadFriendActivityFlags: jest.fn(async () => ({})),
}));
jest.mock('../src/friends/useInboxRealtime', () => ({
  useInboxRealtime: () => ({
    items: mockListConversations(),
    cursor: null,
    busy: false,
    notice: '',
    offline: true,
    connState: 'reconnecting',
    load: jest.fn(),
  }),
  invalidateInboxFromRealtime: jest.fn(),
  publishRealtimeConnectionState: jest.fn(),
}));
jest.mock('../src/push/PushPromptCard', () => ({ SocialPushCard: () => null }));
jest.mock('../src/more/DetailParts', () => ({
  DetailButton: ({ label, onPress, disabled }: { label: string; onPress?: () => void; disabled?: boolean }) =>
    require('react').createElement('DetailButton', { label, onPress, disabled }),
  DetailCard: ({ children }: { children?: React.ReactNode }) => require('react').createElement('DetailCard', null, children),
  DetailField: 'DetailField',
  DetailPage: ({ children, title }: { children?: React.ReactNode; title?: string }) =>
    require('react').createElement('DetailPage', { title }, children),
  DetailText: ({ children }: { children?: React.ReactNode }) => require('react').createElement('DetailText', null, children),
}));
jest.mock('../src/more/WebControls', () => ({
  PrimaryButton: ({ label, onPress, disabled, testID }: { label: string; onPress?: () => void; disabled?: boolean; testID?: string }) =>
    require('react').createElement('PrimaryButton', { label, onPress, disabled, testID }),
  QuietButton: ({ label, onPress, disabled, testID }: { label: string; onPress?: () => void; disabled?: boolean; testID?: string }) =>
    require('react').createElement('QuietButton', { label, onPress, disabled, testID }),
  SettingPaper: ({ children }: { children?: React.ReactNode }) => require('react').createElement('SettingPaper', null, children),
  WebField: 'WebField',
  MockHeroArt: 'MockHeroArt',
}));

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));

import { deepLinkRoute } from '../src/shell/deepLink';
import { ChatAttachment } from '../src/friends/ChatAttachment';
import { shareInvite } from '../src/friends/InviteCard';
import { SocialRoutes } from '../src/friends/SocialRoutes';
import { InboxPage } from '../src/friends/SocialChat';
import { loadInbox } from '../src/notifications/inbox';
import { GatewayRequestError } from '@vietlearning/api-client';

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  mockListConversations.mockReturnValue([]);
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('deepLinkRoute (#23)', () => {
  test('allows /thong-bao, /thi-dua, /ban-be/tim, /tin-nhan', () => {
    expect(deepLinkRoute('becutit://app/thong-bao')).toBe('/thong-bao');
    expect(deepLinkRoute('becutit://app/thi-dua')).toBe('/thi-dua');
    expect(deepLinkRoute('becutit://app/ban-be/tim')).toBe('/ban-be/tim');
    expect(deepLinkRoute('becutit://app/tin-nhan')).toBe('/tin-nhan');
    expect(deepLinkRoute('becutit://app/khong-hop-le')).toBeNull();
  });
});

describe('shareInvite (#17)', () => {
  test('returns shared, dismissed, or failed instead of swallowing', async () => {
    mockShare.mockResolvedValueOnce({ action: 'sharedAction' });
    expect(await shareInvite('ABCD2345', 'Moi')).toBe('shared');

    mockShare.mockResolvedValueOnce({ action: 'dismissedAction' });
    expect(await shareInvite('ABCD2345', 'Moi')).toBe('dismissed');

    mockShare.mockRejectedValueOnce(new Error('share unavailable'));
    expect(await shareInvite('ABCD2345', 'Moi')).toBe('failed');
  });
});

describe('ChatAttachment (#4 & #5)', () => {
  test('renders VoiceBubble with waveform, duration and play/pause toggle', async () => {
    mockAttachmentUrl.mockResolvedValueOnce({
      url: '/v1/chat/attachments/a1/file',
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        <ChatAttachment
          attachment={{ id: 'a1', media: 'voice', durationMs: 12000, waveform: [10, 80, 160, 220] }}
        />,
      );
    });
    await flush();

    expect(tree.root.findByProps({ testID: 'voice-bubble-waveform' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'voice-bubble-duration' }).props.children).toBe('0:12');

    let resolvePlay!: () => void;
    mockPlayRemoteAudio.mockReturnValueOnce(new Promise<void>(r => { resolvePlay = r; }));
    const toggle = tree.root.findByProps({ testID: 'voice-bubble-toggle' });
    await act(async () => {
      toggle.props.onPress();
    });
    expect(mockPlayRemoteAudio).toHaveBeenCalledWith('https://gw.example/v1/chat/attachments/a1/file');
    expect(toggle.props.accessibilityLabel).toBe('Tạm dừng tin thoại');

    await act(async () => {
      toggle.props.onPress();
    });
    expect(mockStopSample).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolvePlay();
      tree.unmount();
    });
  });

  test('refreshes signed image URL 20s before expiry and retries once on onError', async () => {
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    mockAttachmentUrl
      .mockResolvedValueOnce({ url: 'https://cdn.example/1.webp', expiresAt })
      .mockResolvedValueOnce({ url: 'https://cdn.example/2.webp', expiresAt: new Date(Date.now() + 300_000).toISOString() })
      .mockResolvedValueOnce({ url: 'https://cdn.example/3.webp', expiresAt: new Date(Date.now() + 300_000).toISOString() });

    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        <ChatAttachment attachment={{ id: 'img1', media: 'image', width: 200, height: 150 }} />,
      );
    });
    await flush();

    let img = tree.root.findByType('Image' as React.ElementType);
    expect(img.props.source.uri).toBe('https://cdn.example/1.webp');

    await act(async () => {
      jest.advanceTimersByTime(40_500);
    });
    await flush();
    expect(mockAttachmentUrl).toHaveBeenCalledTimes(2);
    img = tree.root.findByType('Image' as React.ElementType);
    expect(img.props.source.uri).toBe('https://cdn.example/2.webp');

    await act(async () => {
      img.props.onError();
    });
    await flush();
    expect(mockAttachmentUrl).toHaveBeenCalledTimes(3);
    expect(tree.root.findByType('Image' as React.ElementType).props.source.uri).toBe('https://cdn.example/3.webp');

    await act(async () => {
      tree.unmount();
    });
  });
});

describe('SocialRoutes InvitePage (#3 & #18) and Gate (#16)', () => {
  test('cleans hyphenated invite code and replaces screen on success', async () => {
    mockAcceptInvite.mockResolvedValueOnce({ displayName: 'Lan' });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        <SocialRoutes route="/moi/abcd-2345" onBack={jest.fn()} open={jest.fn()} />,
      );
    });
    const field = tree.root.findByProps({ testID: 'invite-code-input' });
    expect(field.props.maxLength).toBe(12);
    expect(field.props.value).toBe('ABCD2345');

    const submit = tree.root.findByType('PrimaryButton' as React.ElementType);
    await act(async () => {
      submit.props.onPress();
    });
    await flush();
    expect(mockAcceptInvite).toHaveBeenCalledWith('ABCD2345', '2026-12-30', expect.any(Object));
    expect(tree.root.findAllByProps({ testID: 'invite-code-input' })).toHaveLength(0);
    expect(tree.root.findByType('PrimaryButton' as React.ElementType).props.label).toBe('Về màn Bạn bè');
    await act(async () => { tree.unmount(); });
  });

  test('Gate shows offline message when fetchMe fails offline', async () => {
    mockGetSocialMe.mockRejectedValueOnce(new GatewayRequestError('offline', 'No network'));
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        <SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />,
      );
    });
    await flush();
    const texts = tree.root.findAllByType('Text' as React.ElementType).map(n => n.props.children);
    expect(texts.some(t => typeof t === 'string' && t.toLowerCase().includes('ngoại tuyến'))).toBe(true);
    await act(async () => { tree.unmount(); });
  });
});

describe('InboxPage ConnectionBar (#8) and empty search frame (#9)', () => {
  test('renders offline banner and hides empty rowsCard when search matches nothing', async () => {
    mockListConversations.mockReturnValue([
      { id: 'c1', kind: 'dm', title: null, unread: 0, lastSeq: 1, muted: false, peer: { id: 'p1', displayName: 'Minh' } },
    ]);
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<InboxPage route="/tin-nhan" onBack={jest.fn()} open={jest.fn()} />);
    });
    expect(tree.root.findByProps({ testID: 'inbox-connection-bar' }).props.children).toContain('ngoại tuyến');

    const input = tree.root.findByType('TextInput' as React.ElementType);
    await act(async () => {
      input.props.onChangeText('khong-ton-tai');
    });
    expect(tree.root.findAllByType('FriendAvatar' as React.ElementType)).toHaveLength(0);
    await act(async () => { tree.unmount(); });
  });
});

describe('loadInbox (#20)', () => {
  test('marks error with kind offline when all 4 sources fail offline', async () => {
    mockRequest.mockRejectedValue(Object.assign(new Error('offline'), { kind: 'offline' }));
    await expect(loadInbox(new AbortController().signal)).rejects.toMatchObject({ kind: 'offline' });
  });
});
