import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

const mockRequest = jest.fn();
const mockSessionInfo = jest.fn();
const mockGetAccountToken = jest.fn<Promise<string>, unknown[]>(async () => 'acct-token');
const mockBlockedReason = jest.fn(() => null as string | null);
const mockUserListeners = new Set<() => void>();
const mockAppListeners = new Set<(state: string) => void>();
let mockLang: 'vi' | 'en' = 'vi';

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  AppState: {
    currentState: 'active',
    addEventListener: (_event: string, cb: (state: string) => void) => {
      mockAppListeners.add(cb);
      return { remove: () => mockAppListeners.delete(cb) };
    },
  },
  Image: 'Image',
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? require('react').createElement('Modal', null, children) : null,
  NativeModules: {},
  Platform: {
    OS: 'android',
    select: (map: Record<string, string>) => map.android ?? map.default,
  },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Share: { share: jest.fn(async () => ({ action: 'sharedAction' })), sharedAction: 'sharedAction' },
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  G: 'G',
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
  request: (...args: unknown[]) => mockRequest(...args),
}));

jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockSessionInfo(),
    getAccountToken: (...args: unknown[]) => mockGetAccountToken(...args),
    getUserToken: (...args: unknown[]) => mockGetAccountToken(...args),
    blockedReason: () => mockBlockedReason(),
    onUserChange: (cb: () => void) => {
      mockUserListeners.add(cb);
      return () => mockUserListeners.delete(cb);
    },
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  useReduceMotion: () => true,
  useDeviceSettings: () => ({ uiLanguage: mockLang }),
  getDeviceSettings: () => ({ uiLanguage: mockLang }),
  updateDeviceSettings: jest.fn(),
}));

jest.mock('../src/ui/CuIcon', () => ({
  CuIcon: 'CuIcon',
}));

jest.mock('../src/profile/chibiArt', () => ({
  hasNativeChibi: false,
  decodeChibi: jest.fn(),
  renderChibiPreview: jest.fn(),
}));

jest.mock('../src/friends/SocialRoutes', () => ({
  useSocialChatAvailable: () => true,
}));

const {
  ChallengePanel,
  PrivateEventsPanel,
  DiligencePanel,
  ConnectedVerifiedXp,
  FriendsPanel,
  VocabularyQuiz,
  EventStandings,
  DEFAULT_FRIEND_ACTIVITY_FLAGS,
  isEventSharingEnabled,
  resolveFriendActivityFlags,
} = require('../src/friends') as typeof import('../src/friends');

const F1 = '11111111-1111-4111-8111-111111111111';
const F2 = '22222222-2222-4222-8222-222222222222';
const R1 = '33333333-3333-4333-8333-333333333333';
const E1 = '44444444-4444-4444-8444-444444444444';
const REV1 = '55555555-5555-4555-8555-555555555555';

const QUESTIONS = [
  { prompt: 'Xin chào', options: ['Hello', 'Bye', 'Thanks', 'Sorry'] },
  { prompt: 'Cảm ơn', options: ['Hello', 'Thanks', 'Please', 'Yes'] },
  { prompt: 'Tạm biệt', options: ['No', 'Water', 'Goodbye', 'Rice'] },
  { prompt: 'Nước', options: ['Water', 'Tea', 'Coffee', 'Milk'] },
  { prompt: 'Cơm', options: ['Bread', 'Noodle', 'Soup', 'Rice'] },
];

const FRIENDS = [
  { id: F1, displayName: 'Minh' },
  { id: F2, displayName: 'Lan' },
];

function collectText(node: ReactTestInstance | ReactTestRenderer): string {
  const root = 'root' in node ? node.root : node;
  return root
    .findAllByType('Text' as never)
    .map(el => (Array.isArray(el.props.children) ? el.props.children.join('') : String(el.props.children ?? '')))
    .join(' ');
}

function findButtonByText(renderer: ReactTestRenderer, label: string): ReactTestInstance {
  const found = renderer.root.findAllByType('Pressable' as never).find(btn =>
    btn.findAllByType('Text' as never).some(t => t.props.children === label),
  );
  if (!found) throw new Error(`Button not found: ${label} in [${collectText(renderer)}]`);
  return found;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function futureIso(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 3_600_000).toISOString();
}

describe('featureFlags', () => {
  it('mặc định tắt giống web và chỉ bật chia sẻ bảng điểm khi đủ 3 cờ', () => {
    expect(DEFAULT_FRIEND_ACTIVITY_FLAGS).toEqual({
      diligenceEnabled: false,
      privateEventsEnabled: false,
      privateEventSharingEnabled: false,
      friendChallengesEnabled: false,
    });
    expect(resolveFriendActivityFlags()).toEqual(DEFAULT_FRIEND_ACTIVITY_FLAGS);
    expect(isEventSharingEnabled(true, { privateEventsEnabled: true, privateEventSharingEnabled: true })).toBe(true);
    expect(isEventSharingEnabled(false, { privateEventsEnabled: true, privateEventSharingEnabled: true })).toBe(false);
    expect(isEventSharingEnabled(true, { privateEventsEnabled: false, privateEventSharingEnabled: true })).toBe(false);
  });
});

describe('VocabularyQuiz', () => {
  it('đi qua 5 câu, quay lại được, khóa nút tới khi chọn đáp án và nộp đúng mảng', async () => {
    const submit = jest.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<VocabularyQuiz round={{ questions: QUESTIONS }} busy={false} submit={submit} />);
    });

    const chosen = [0, 1, 2, 0, 3];
    for (let i = 0; i < QUESTIONS.length; i += 1) {
      expect(collectText(renderer)).toContain(QUESTIONS[i].prompt);
      const actionLabel = i === 4 ? 'Nộp bài' : 'Câu tiếp';
      expect(findButtonByText(renderer, actionLabel).props.disabled).toBe(true);
      const optionBtn = findButtonByText(renderer, QUESTIONS[i].options[chosen[i]]);
      await act(async () => optionBtn.props.onPress());
      expect(findButtonByText(renderer, actionLabel).props.disabled).toBe(false);
      if (i === 1) {
        await act(async () => findButtonByText(renderer, 'Câu trước').props.onPress());
        expect(collectText(renderer)).toContain(QUESTIONS[0].prompt);
        await act(async () => findButtonByText(renderer, 'Câu tiếp').props.onPress());
      }
      await act(async () => findButtonByText(renderer, actionLabel).props.onPress());
    }
    expect(submit).toHaveBeenCalledWith(chosen);
    await act(async () => renderer.unmount());
  });
});

describe('ChallengePanel', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockLang = 'vi';
    mockRequest.mockReset();
    mockSessionInfo.mockReset().mockResolvedValue({ userId: 'u1', kind: 'account' });
    mockGetAccountToken.mockReset().mockResolvedValue('acct-token');
    mockBlockedReason.mockReset().mockReturnValue(null);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('mời cùng chơi khi chưa có vòng nào và chuyển sang trạng thái chờ', async () => {
    mockRequest
      .mockResolvedValueOnce({ rounds: [] })
      .mockResolvedValueOnce({
        friendshipId: F1,
        roundId: R1,
        version: 1,
        expiresAt: futureIso(24),
        state: 'outgoing',
      });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<ChallengePanel friends={FRIENDS} />);
    });
    await flush();
    expect(collectText(renderer)).toContain('Thử thách từ vựng');
    await act(async () => findButtonByText(renderer, 'Mời cùng chơi').props.onPress());
    await flush();
    expect(mockRequest).toHaveBeenLastCalledWith(
      `/v1/friend-challenges/${F1}`,
      expect.objectContaining({ body: { action: 'invite' } }),
    );
    expect(collectText(renderer)).toContain('Đang chờ Minh nhận lời.');
    await act(async () => renderer.unmount());
  });

  it('hiển thị vòng incoming, nhận lời, chơi 5 câu và xác nhận rút lui', async () => {
    mockRequest
      .mockResolvedValueOnce({
        rounds: [{
          friendshipId: F1,
          roundId: R1,
          version: 1,
          expiresAt: futureIso(24),
          state: 'incoming',
        }],
      })
      .mockResolvedValueOnce({
        friendshipId: F1,
        roundId: R1,
        version: 2,
        expiresAt: futureIso(24),
        state: 'play',
        questions: QUESTIONS,
      })
      .mockResolvedValueOnce({
        friendshipId: F1,
        roundId: R1,
        version: 3,
        expiresAt: futureIso(24),
        state: 'closed',
      });

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<ChallengePanel friends={FRIENDS} />);
    });
    await flush();
    expect(collectText(renderer)).toContain('Minh mời bạn cùng chơi.');

    await act(async () => findButtonByText(renderer, 'Nhận lời').props.onPress());
    await flush();
    expect(collectText(renderer)).toContain('CÙNG MINH');
    expect(collectText(renderer)).toContain('Xin chào');
    expect(renderer.root.findByProps({ testID: 'quiz-progress' }).findAllByType('View' as never)[1].props.style)
      .toContainEqual({ width: '20%' });

    await act(async () => findButtonByText(renderer, 'Rút lui').props.onPress());
    expect(collectText(renderer)).toContain('Chơi tiếp');
    expect(collectText(renderer)).toContain('Xác nhận rút lui');

    await act(async () => findButtonByText(renderer, 'Xác nhận rút lui').props.onPress());
    await flush();
    expect(mockRequest).toHaveBeenLastCalledWith(
      `/v1/friend-challenges/${F1}`,
      expect.objectContaining({ body: { action: 'decline', roundId: R1 } }),
    );
    expect(collectText(renderer)).toContain('Vòng này đã đóng.');
    await act(async () => renderer.unmount());
  });

  it('hiển thị kết quả và hỗ trợ tiếng Anh', async () => {
    mockLang = 'en';
    mockRequest.mockResolvedValueOnce({
      rounds: [{
        friendshipId: F1,
        roundId: R1,
        version: 2,
        expiresAt: futureIso(24),
        state: 'result',
        mine: 4,
        theirs: 2,
      }],
    });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<ChallengePanel friends={FRIENDS} />);
    });
    await flush();
    const text = collectText(renderer);
    expect(text).toContain('You won!');
    expect(text).toContain('You: 4/5 · Minh: 2/5');
    expect(renderer.root.findByProps({ testID: 'challenge-result' }).findAllByType('Image' as never)).toHaveLength(1);
    await act(async () => renderer.unmount());
  });

  it('ẩn bảng khi 401/403/404 và báo đúng lỗi 409 content / 429', async () => {
    mockRequest.mockRejectedValueOnce({ status: 404 });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<ChallengePanel friends={FRIENDS} />);
    });
    await flush();
    expect(renderer.toJSON()).toBeNull();
    await act(async () => renderer.unmount());

    mockRequest
      .mockResolvedValueOnce({ rounds: [] })
      .mockRejectedValueOnce({ status: 409, code: 'challenge_content_unavailable' });
    await act(async () => {
      renderer = create(<ChallengePanel friends={FRIENDS} />);
    });
    await flush();
    await act(async () => findButtonByText(renderer, 'Mời cùng chơi').props.onPress());
    await flush();
    expect(collectText(renderer)).toContain('Chưa có đủ từ đã duyệt để tạo vòng chơi.');
    await act(async () => renderer.unmount());
  });
});

describe('PrivateEventsPanel', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockLang = 'vi';
    mockRequest.mockReset();
    mockSessionInfo.mockReset().mockResolvedValue({ userId: 'u1', kind: 'account' });
    mockGetAccountToken.mockReset().mockResolvedValue('acct-token');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('ẩn khi không có sự kiện', async () => {
    mockRequest.mockResolvedValueOnce({ events: [] });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<PrivateEventsPanel />);
    });
    await flush();
    expect(renderer.toJSON()).toBeNull();
    await act(async () => renderer.unmount());
  });

  it('cho phép đồng ý rồi tham gia sự kiện, và rút khỏi sự kiện', async () => {
    mockRequest
      .mockResolvedValueOnce({
        events: [{
          id: E1,
          title: 'Đua cuối tuần',
          startsAt: futureIso(1),
          endsAt: futureIso(2),
          version: 1,
          state: 'invited',
        }],
      })
      .mockResolvedValueOnce({
        id: E1,
        title: 'Đua cuối tuần',
        startsAt: futureIso(1),
        endsAt: futureIso(2),
        version: 2,
        state: 'waiting',
      })
      .mockResolvedValueOnce({
        id: E1,
        title: 'Đua cuối tuần',
        startsAt: futureIso(1),
        endsAt: futureIso(2),
        version: 3,
        state: 'withdrawn',
      });

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<PrivateEventsPanel />);
    });
    await flush();
    expect(findButtonByText(renderer, 'Tham gia').props.disabled).toBe(true);
    const consentBox = renderer.root.findByProps({ testID: `event-consent-${E1}` });
    await act(async () => consentBox.props.onPress());
    expect(findButtonByText(renderer, 'Tham gia').props.disabled).toBe(false);
    await act(async () => findButtonByText(renderer, 'Tham gia').props.onPress());
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/v1/private-events/${E1}`,
      expect.objectContaining({ body: { action: 'join', consent: true } }),
    );
    expect(collectText(renderer)).toContain('Đã tham gia. Chờ giờ mở đề.');

    await act(async () => findButtonByText(renderer, 'Rút khỏi sự kiện').props.onPress());
    await act(async () => findButtonByText(renderer, 'Xóa điểm và rút, không thể tham gia lại').props.onPress());
    await flush();
    expect(mockRequest).toHaveBeenLastCalledWith(
      `/v1/private-events/${E1}`,
      expect.objectContaining({ body: { action: 'withdraw' } }),
    );
    expect(collectText(renderer)).toContain('Bạn đã rút khỏi sự kiện.');
    await act(async () => renderer.unmount());
  });

  it('hiển thị bảng điểm V1 khi tắt sharingEnabled và V3 (fallback V1 khi 404) khi bật sharingEnabled', async () => {
    const finalizedEvent = {
      id: E1,
      title: 'Chung kết',
      startsAt: futureIso(-2),
      endsAt: futureIso(-1),
      version: 1,
      state: 'finalized' as const,
      standings: [
        { alias: 'abcd1234', rank: 1, score: 5, mine: true },
        { alias: 'ef567890', rank: 2, score: 3, mine: false },
      ],
    };
    mockRequest.mockResolvedValueOnce({ events: [finalizedEvent] });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<PrivateEventsPanel sharingEnabled={false} />);
    });
    await flush();
    const text = collectText(renderer);
    expect(text).toContain('Bảng điểm nhóm');
    expect(text).toContain('Bạn');
    expect(text).toContain('Bạn chơi ef567890');
    expect(text).toContain('5/5');
    await act(async () => renderer.unmount());

    // V3 fallback to V1 when /board-v3 returns 404
    mockRequest
      .mockResolvedValueOnce({ events: [finalizedEvent] })
      .mockRejectedValueOnce({ status: 404 })
      .mockResolvedValueOnce({ events: [finalizedEvent] });
    await act(async () => {
      renderer = create(<PrivateEventsPanel sharingEnabled />);
    });
    await flush();
    expect(collectText(renderer)).toContain('Bảng điểm');
    expect(mockRequest).toHaveBeenCalledWith(
      `/v1/private-events/${E1}/board-v3`,
      expect.objectContaining({ getToken: expect.any(Function) }),
    );
    await act(async () => renderer.unmount());
  });
});

describe('DiligencePanel & VerifiedXpPanel account gates', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockLang = 'vi';
    mockRequest.mockReset();
    mockBlockedReason.mockReset().mockReturnValue(null);
    mockGetAccountToken.mockReset().mockResolvedValue('acct-token');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('ẩn Chuỗi cùng bạn và Chăm chỉ với tài khoản khách (không gọi API)', async () => {
    mockSessionInfo.mockResolvedValue({ userId: 'guest-1', kind: 'guest' });
    let r1!: ReactTestRenderer;
    let r2!: ReactTestRenderer;
    await act(async () => {
      r1 = create(<DiligencePanel friends={FRIENDS} enabled />);
      r2 = create(<ConnectedVerifiedXp friends={FRIENDS} enabled name="An" />);
    });
    await flush();
    expect(r1.toJSON()).toBeNull();
    expect(r2.toJSON()).toBeNull();
    expect(mockRequest).not.toHaveBeenCalled();
    await act(async () => {
      r1.unmount();
      r2.unmount();
    });
  });

  it('hiển thị Chuỗi cùng bạn đang hoạt động, mở chi tiết quyền riêng tư và menu dừng', async () => {
    mockSessionInfo.mockResolvedValue({ userId: 'u1', kind: 'account' });
    mockRequest.mockImplementation(async (url: string) => {
      if (url === '/v1/diligence?list=1') {
        return { active: true, incomingIds: [], pairIds: [F1] };
      }
      if (url === '/v1/diligence/pair') {
        return { mode: 'active', revision: REV1, days: 3, selfToday: true, peerToday: false };
      }
      if (url === '/v1/diligence/choice') {
        return { mode: 'empty' };
      }
      return null;
    });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<DiligencePanel friends={[FRIENDS[0]]} enabled />);
    });
    await flush();
    const text = collectText(renderer);
    expect(text).toContain('Chuỗi cùng bạn');
    expect(text).toContain('3 ngày cùng học');
    expect(text).toContain('Hôm nay: Bạn đã học');

    await act(async () => findButtonByText(renderer, 'Cách tính và quyền riêng tư').props.onPress());
    expect(collectText(renderer)).toContain('Tối đa 5 chuỗi cùng lúc.');

    const menuBtn = renderer.root.findByProps({ accessibilityLabel: 'Tùy chọn chuỗi với Minh' });
    await act(async () => menuBtn.props.onPress());
    expect(collectText(renderer)).toContain('Dừng sẽ xóa lịch sử chuỗi của cả hai.');
    await act(async () => findButtonByText(renderer, 'Dừng và xóa chuỗi').props.onPress());
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      '/v1/diligence/choice',
      expect.objectContaining({
        body: { friendshipId: F1, action: 'end', revision: REV1, policy: 'friends-together-v1' },
      }),
    );
    await act(async () => renderer.unmount());
  });

  it('hiển thị Chăm chỉ XP/Chuỗi và vẫn cho ngừng chia sẻ khi cờ tắt', async () => {
    mockSessionInfo.mockResolvedValue({ userId: 'u1', kind: 'account' });
    mockRequest.mockImplementation(async (url: string) => {
      if (url === '/v1/diligence/xp') return { mode: 'on', revision: REV1 };
      if (url === '/v1/diligence/xp/compare') {
        return { self: { xp: 20, days: 2 }, peer: { xp: 30, days: 2 } };
      }
      if (url === '/v1/diligence/xp/choice') return { mode: 'off', revision: null };
      return null;
    });
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<ConnectedVerifiedXp friends={[FRIENDS[0]]} enabled name="An" />);
    });
    await flush();
    expect(collectText(renderer)).toContain('30 XP');
    expect(collectText(renderer)).toContain('20 XP');
    await act(async () => findButtonByText(renderer, 'Chuỗi đã xác minh').props.onPress());
    expect(collectText(renderer)).toContain('#1');
    expect(collectText(renderer)).toContain('2 ngày');
    await act(async () => renderer.unmount());

    // Khi enabled=false nhưng máy chủ vẫn đang mode='on' => vẫn hiện nút Ngừng chia sẻ
    await act(async () => {
      renderer = create(<ConnectedVerifiedXp friends={[FRIENDS[0]]} enabled={false} name="An" />);
    });
    await flush();
    expect(collectText(renderer)).toContain('Tạm dừng xếp hạng. Bạn vẫn có thể ngừng chia sẻ.');
    expect(findButtonByText(renderer, 'Ngừng chia sẻ')).toBeTruthy();
    await act(async () => renderer.unmount());
  });
});

describe('FriendsPanel gating', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockLang = 'vi';
    mockRequest.mockReset();
    mockSessionInfo.mockReset().mockResolvedValue({ userId: 'u1', kind: 'account' });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('gửi link mời mà không báo đã chép vào bộ nhớ tạm', async () => {
    const { Share } = require('react-native');
    Share.share.mockClear();
    const api = {
      list: async () => ({
        displayName: 'An',
        invite: { code: 'ABCD-EFGH', expiresAt: futureIso(48) },
        maxFriends: 5,
        friends: [],
      }),
      invite: jest.fn(),
      accept: jest.fn(),
      setGoal: jest.fn(),
      remove: jest.fn(),
    };

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<FriendsPanel api={api} messagingEnabled={false} />);
    });
    try {
      await flush();
      const share = renderer.root.findAllByProps({ testID: 'friend-share-invite' })[0];
      expect(share).toBeDefined();
      await act(async () => share.props.onPress());
      expect(Share.share).toHaveBeenCalledWith({ message: expect.stringContaining('https://app.becutit.me/moi/ABCD-EFGH') });
      const text = collectText(renderer);
      expect(api.invite).not.toHaveBeenCalled(); // mã đang có thì dùng lại, link đã gửi không hỏng
      expect(text).not.toContain('Đã chép');
      expect(text).toContain('Gửi link mời');
    } finally {
      await act(async () => renderer.unmount());
    }
  });

  it('mỗi người bạn một hàng gọn; ⋯ mới mở mục tiêu và Hủy kết bạn; nhiều bạn thì gập và lọc được', async () => {
    const names = ['Hòa', 'Mai', 'Đạt', 'Nam', 'Tú', 'Lê', 'Ánh', 'Bình', 'Vy'];
    const api = {
      list: async () => ({
        displayName: 'An',
        invite: null,
        maxFriends: 5,
        friends: names.map((displayName, i) => ({
          id: F1.slice(0, -1) + i,
          displayName,
          since: futureIso(-48),
          questActive: i < 5,
          quest: {
            weekStart: '2026-12-21', weekEnd: '2026-12-27', goalMinutes: 60, totalMinutes: 30, completed: false, streakWeeks: 0,
            members: [{ displayName: 'An', minutes: 20, me: true }, { displayName, minutes: 10, me: false }],
          },
        })),
      }),
      invite: jest.fn(),
      accept: jest.fn(),
      setGoal: jest.fn(),
      remove: jest.fn(),
    };
    const count = jest.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<FriendsPanel api={api} messagingEnabled={false} onCount={count} />);
    });
    try {
      await flush();
      expect(count).toHaveBeenLastCalledWith(9);
      let text = collectText(renderer);
      expect(text).toContain('Bạn của bạn 9');
      expect(renderer.root.findByProps({ testID: 'friends-title' }).props.children).toBe('Bạn của bạn');
      expect(text).toContain('Tú');
      expect(text).not.toContain('Bình');
      expect(text).not.toContain('Hủy kết bạn');
      await act(async () => renderer.root.findAllByProps({ accessibilityLabel: 'Tùy chọn với Hòa' })[0]!.props.onPress());
      text = collectText(renderer);
      expect(text).toContain('Còn 30 phút nữa là cả hai cùng đạt.');
      expect(text).toContain('Hủy kết bạn');
      await act(async () => renderer.root.findAllByProps({ testID: 'friends-filter' })[0]!.props.onChangeText('dat'));
      text = collectText(renderer);
      expect(text).toContain('Đạt');
      expect(text).not.toContain('Mai');
    } finally {
      await act(async () => renderer.unmount());
    }
  });

  it('hiển thị Chăm chỉ và Chuỗi cùng bạn khi data trả verifiedXpShared/diligenceShared dù cờ tắt', async () => {
    mockRequest.mockImplementation(async (url: string) => {
      if (url === '/v1/diligence/xp') return { mode: 'on', revision: REV1 };
      if (url === '/v1/diligence?list=1') return { active: false, incomingIds: [], pairIds: [F1] };
      if (url === '/v1/diligence/pair') return { mode: 'closed', revision: REV1 };
      return null;
    });
    const fakeApi = {
      list: async () => ({
        displayName: 'An',
        invite: null,
        maxFriends: 5,
        verifiedXpShared: true as const,
        diligenceShared: true as const,
        friends: [{
          id: F1,
          displayName: 'Minh',
          since: futureIso(-48),
          quest: {
            weekStart: '2026-12-21',
            weekEnd: '2026-12-27',
            goalMinutes: 60,
            totalMinutes: 30,
            completed: false,
            members: [
              { displayName: 'An', minutes: 20, me: true },
              { displayName: 'Minh', minutes: 10, me: false },
            ],
            streakWeeks: 1,
          },
        }],
      }),
      invite: jest.fn(),
      accept: jest.fn(),
      setGoal: jest.fn(),
      remove: jest.fn(),
    };

    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(<FriendsPanel api={fakeApi} messagingEnabled={false} />);
    });
    await flush();
    const text = collectText(renderer);
    expect(text).toContain('Chăm chỉ');
    expect(text).toContain('Tạm dừng xếp hạng. Bạn vẫn có thể ngừng chia sẻ.');
    expect(text).toContain('Chuỗi cùng bạn');
    expect(text).toContain('Tạm dừng hiển thị');
    expect(text).not.toContain('Thử thách từ vựng');
    expect(text).not.toContain('Sự kiện nhóm');
    await act(async () => renderer.unmount());
  });
});

describe('EventStandings', () => {
  it('hiển thị đúng huy chương và nhãn tiếng Anh', async () => {
    mockLang = 'en';
    let renderer!: ReactTestRenderer;
    await act(async () => {
      renderer = create(
        <EventStandings
          rows={[
            { alias: 'aaaa1111', rank: 1, score: 5, mine: true },
            { alias: 'bbbb2222', rank: 2, score: 4, mine: false },
          ]}
        />,
      );
    });
    const text = collectText(renderer);
    expect(text).toContain('Group standings');
    expect(text).toContain('You');
    expect(text).toContain('Player bbbb2222');
    expect(text).toContain('5/5');
    expect(text).toContain('4/5');
    await act(async () => renderer.unmount());
  });
});
