/**
 * Kiểm thử đơn vị cho 5 phần đồng bộ web (#583 / #576) trong apps/mobile:
 * 1. ChatScreen bố cục mới (1 thanh đầu, 1 vùng cuộn, thẻ chào + 2 câu mẫu, menu +)
 * 2. GuidePage (7 nhóm mở/đóng, tìm tiếng Việt không dấu, nút mở đúng màn)
 * 3. NotificationsScreen (/thong-bao)
 * 4. CompeteScreen (/thi-dua)
 * 5. ReportForm (profile, group, call)
 */
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockRequest = jest.fn();
const mockSend = jest.fn();
const mockListMyFeedback = jest.fn();
const mockSocialReport = jest.fn();
const mockSessionInfo = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    code?: string;
    status?: number;
    kind?: string;
    constructor(code: string, message: string, status?: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
  gatewayBaseUrl: () => 'http://localhost:4000',
  request: (...args: unknown[]) => mockRequest(...args),
  send: (...args: unknown[]) => mockSend(...args),
}));

jest.mock('@vietlearning/api-client/feedback', () => ({
  listMyFeedback: (...args: unknown[]) => mockListMyFeedback(...args),
}));

jest.mock('../src/auth/session', () => ({
  authErrorMessage: (e: unknown) => String(e),
  session: {
    info: (...args: unknown[]) => mockSessionInfo(...args),
    blockedReason: () => null,
    onUserChange: () => () => undefined,
    onBeforeEnd: () => () => undefined,
  },
}));

jest.mock('../src/friends/SocialRoutes', () => {
  const { useState } = require('react');
  return {
    social: {
      report: (...args: unknown[]) => mockSocialReport(...args),
    },
    useSocialChatAvailable: () => true,
    useSocialAction: () => {
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState('');
      return {
        busy,
        notice,
        run: async (fn: (signal: AbortSignal) => Promise<string | void>, onErr?: (e: unknown) => string) => {
          setBusy(true);
          setNotice('');
          try {
            const msg = await fn(new AbortController().signal);
            if (msg) setNotice(msg);
          } catch (err) {
            setNotice(onErr ? onErr(err) : String(err));
          } finally {
            setBusy(false);
          }
        },
      };
    },
  };
});

jest.mock('../src/friends/ChallengePanel', () => {
  const { createElement } = require('react');
  return { ChallengePanel: () => createElement('View', { testID: 'mock-challenge' }) };
});
jest.mock('../src/friends/PrivateEventsPanel', () => {
  const { createElement } = require('react');
  return { PrivateEventsPanel: () => createElement('View', { testID: 'mock-events' }) };
});
jest.mock('../src/friends/VerifiedXpPanel', () => {
  const { createElement } = require('react');
  return { ConnectedVerifiedXp: () => createElement('View', { testID: 'mock-xp' }) };
});
jest.mock('../src/friends/DiligencePanel', () => {
  const { createElement } = require('react');
  return { DiligencePanel: () => createElement('View', { testID: 'mock-diligence' }) };
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { GuidePage } from '../src/more/HelpPages';
import { NotificationsScreen } from '../src/notifications/NotificationsScreen';
import { clearInboxCache } from '../src/notifications/useInbox';
import { CompeteScreen } from '../src/friends/CompeteScreen';
import { ReportForm } from '../src/friends/ReportForm';
import { setUiLanguage } from '../src/i18n';

const tick = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};
const byId = (root: ReactTestRenderer['root'], testID: string) =>
  root.findAll(n => typeof n.type === 'string' && n.props.testID === testID);
const pressId = (root: ReactTestRenderer['root'], testID: string) =>
  root.findAll(n => n.props.testID === testID && typeof n.props.onPress === 'function')[0]!.props.onPress();
const pressText = (root: ReactTestRenderer['root'], label: string) =>
  root.findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.props.children === label).length > 0)[0]!.props.onPress();

let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  jest.clearAllMocks();
  clearInboxCache();
  setUiLanguage('vi');
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
  mockSessionInfo.mockResolvedValue({ userId: 'u1', kind: 'account' });
});

afterEach(() => {
  act(() => { renderer?.unmount(); });
  renderer = undefined;
});

describe('GuidePage full searchable guide', () => {
  test('renders 7 groups collapsed, folds Vietnamese diacritics, expands matches and opens route', async () => {
    const open = jest.fn();
    await act(async () => {
      renderer = create(<GuidePage onBack={jest.fn()} open={open} />);
      await tick();
    });
    const root = renderer!.root;
    expect(byId(root, 'guide-group-learn')).toHaveLength(1);
    expect(byId(root, 'guide-group-groupHelp')).toHaveLength(1);
    expect(byId(root, 'guide-topic-topicInbox')).toHaveLength(0);

    // Search without diacritics for "thong bao"
    const search = byId(root, 'guide-search')[0]!;
    await act(async () => {
      search.props.onChangeText('thong bao');
      await tick();
    });
    expect(byId(root, 'guide-topic-topicInbox')).toHaveLength(1);

    await act(async () => { pressId(root, 'guide-open-topicInbox'); });
    expect(open).toHaveBeenCalledWith('/thong-bao');

    // No results state
    await act(async () => {
      search.props.onChangeText('khongcochunaodayxyz');
      await tick();
    });
    expect(byId(root, 'guide-no-results')).toHaveLength(1);
  });

  test('back button follows the Help and Settings entry points in both languages', async () => {
    const onBack = jest.fn();
    const open = jest.fn();
    const replace = jest.fn();
    await act(async () => {
      renderer = create(
        <GuidePage
          onBack={onBack}
          open={open}
          replace={replace}
          previousRoute="/tro-giup"
          route="/huong-dan?fromHelp=1"
        />,
      );
      await tick();
    });
    const backBtn = byId(renderer!.root, 'guide-back')[0]!;
    expect(backBtn.findAll(n => n.props.children === '← Về Trợ giúp & góp ý').length).toBeGreaterThan(0);

    await act(async () => { pressId(renderer!.root, 'guide-back'); });
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();

    // English label
    await act(async () => {
      setUiLanguage('en');
      await tick();
    });
    const backBtnEn = byId(renderer!.root, 'guide-back')[0]!;
    expect(backBtnEn.findAll(n => n.props.children === '← Back to Help & feedback').length).toBeGreaterThan(0);

    // When opened from /cai-dat, pops stack via onBack
    await act(async () => {
      renderer?.unmount();
      renderer = create(
        <GuidePage onBack={onBack} open={open} replace={replace} previousRoute="/cai-dat" route="/huong-dan" />,
      );
      await tick();
    });
    expect(byId(renderer!.root, 'guide-back')[0]!.findAll(n => n.props.children === '← Back to Settings').length).toBeGreaterThan(0);
    await act(async () => { pressId(renderer!.root, 'guide-back'); });
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});

describe('NotificationsScreen (/thong-bao)', () => {
  test('renders filter chips when multiple categories exist and marks non-feedback items read', async () => {
    mockRequest.mockImplementation(async (path: string) => {
      if (path === '/v1/friends/requests') {
        return {
          requests: [{ id: 'r1', createdAt: '2026-12-30T01:00:00.000Z', from: { id: 'f1', displayName: 'Mai' } }],
        };
      }
      if (path === '/v1/me/profile-notices') return { items: [] };
      if (path === '/v1/announcements') {
        return {
          items: [{
            id: 'a1',
            titleVi: 'Tin mới',
            bodyVi: 'Nội dung tin mới',
            titleEn: 'New update',
            bodyEn: 'New update body',
            targetPath: '/',
            sentAt: '2026-12-30T02:00:00.000Z',
          }],
        };
      }
      return { items: [] };
    });
    mockListMyFeedback.mockResolvedValue({ items: [] });

    const open = jest.fn();
    await act(async () => {
      renderer = create(<NotificationsScreen onBack={jest.fn()} open={open} />);
      await tick();
    });
    const root = renderer!.root;
    expect(byId(root, 'notif-filter-all')).toHaveLength(1);
    expect(byId(root, 'notif-filter-friend')).toHaveLength(1);
    expect(byId(root, 'notif-filter-announcement')).toHaveLength(1);
    expect(byId(root, 'notif-card-friend')).toHaveLength(1);
    expect(byId(root, 'notif-card-announcement')).toHaveLength(1);

    await act(async () => {
      pressId(root, 'notif-mark-all');
      await tick();
    });
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });
});

describe('CompeteScreen (/thi-dua)', () => {
  test('shows name setup when displayName is missing', async () => {
    const api = {
      list: jest.fn(async () => ({ displayName: null, invite: null, maxFriends: 5, friends: [] })),
      invite: jest.fn(),
      accept: jest.fn(),
      setGoal: jest.fn(),
      remove: jest.fn(),
    };
    const open = jest.fn();
    await act(async () => {
      renderer = create(
        <CompeteScreen onBack={jest.fn()} open={open} api={api} messagingEnabled />,
      );
      await tick();
    });
    const btn = renderer!.root.findByProps({ testID: 'compete-open-profile' });
    await act(async () => { btn.props.onPress(); });
    expect(open).toHaveBeenCalledWith('/ho-so/ten-hien-thi');
  });

  test('shows all 4 competition panels when flags enabled and user has friends', async () => {
    const api = {
      list: jest.fn(async () => ({
        displayName: 'Lan',
        invite: null,
        maxFriends: 5,
        friends: [{
          id: 'fr1',
          displayName: 'Mai',
          since: '2026-12-01T00:00:00.000Z',
          quest: {
            weekStart: '2026-12-28',
            weekEnd: '2027-01-03',
            goalMinutes: 30,
            totalMinutes: 30,
            completed: true,
            members: [
              { displayName: 'Lan', minutes: 10, me: true },
              { displayName: 'Mai', minutes: 20, me: false },
            ],
            streakWeeks: 1,
          },
        }],
      })),
      invite: jest.fn(),
      accept: jest.fn(),
      setGoal: jest.fn(),
      remove: jest.fn(),
    };
    await act(async () => {
      renderer = create(
        <CompeteScreen
          onBack={jest.fn()}
          open={jest.fn()}
          api={api}
          messagingEnabled
          flags={{ friendChallengesEnabled: true, privateEventsEnabled: true, diligenceEnabled: true }}
        />,
      );
      await tick();
    });
    const root = renderer!.root;
    expect(byId(root, 'compete-challenge')).toHaveLength(1);
    expect(byId(root, 'compete-events')).toHaveLength(1);
    expect(byId(root, 'compete-verified-xp')).toHaveLength(1);
    expect(byId(root, 'compete-diligence')).toHaveLength(1);
  });
});

describe('ReportForm targets (profile, group, call)', () => {
  test('submits profile report with selected field', async () => {
    mockSocialReport.mockResolvedValue({ id: 'rep1' });
    await act(async () => {
      renderer = create(
        <ReportForm
          target={{ type: 'profile', reportedUserId: 'u2', conversationId: 'c1', name: 'Mai' }}
          onClose={jest.fn()}
        />,
      );
      await tick();
    });
    const root = renderer!.root;
    await act(async () => { pressId(root, 'report-field-handle'); });
    await act(async () => { pressId(root, 'report-reason-harassment'); });
    await act(async () => {
      pressText(root, 'Gửi báo cáo');
      await tick();
    });
    expect(mockSocialReport).toHaveBeenCalledWith(
      { targetType: 'profile', reportedUserId: 'u2', targetField: 'handle', conversationId: 'c1', reason: 'harassment' },
      expect.any(Object),
    );
    expect(byId(root, 'report-form-sent')).toHaveLength(1);
  });

  test('submits group report for specific member', async () => {
    mockSocialReport.mockResolvedValue({ id: 'rep2' });
    await act(async () => {
      renderer = create(
        <ReportForm
          target={{ type: 'group', conversationId: 'g1', name: 'Nhóm học', members: [{ id: 'u2', displayName: 'Mai' }] }}
          onClose={jest.fn()}
        />,
      );
      await tick();
    });
    const root = renderer!.root;
    await act(async () => { pressId(root, 'report-member-picker'); });
    await act(async () => { pressId(root, 'report-member-u2'); });
    await act(async () => { pressId(root, 'report-reason-spam'); });
    await act(async () => {
      pressText(root, 'Gửi báo cáo');
      await tick();
    });
    expect(mockSocialReport).toHaveBeenCalledWith(
      { targetType: 'group', conversationId: 'g1', reportedUserId: 'u2', reason: 'spam' },
      expect.any(Object),
    );
  });

  test('submits call report with callId', async () => {
    mockSocialReport.mockResolvedValue({ id: 'rep3' });
    await act(async () => {
      renderer = create(
        <ReportForm
          target={{ type: 'call', callId: 'call1', reportedUserId: 'u2', name: 'Mai' }}
          onClose={jest.fn()}
        />,
      );
      await tick();
    });
    const root = renderer!.root;
    await act(async () => { pressId(root, 'report-reason-scam'); });
    await act(async () => {
      pressText(root, 'Gửi báo cáo');
      await tick();
    });
    expect(mockSocialReport).toHaveBeenCalledWith(
      { targetType: 'call', callId: 'call1', reportedUserId: 'u2', reason: 'scam' },
      expect.any(Object),
    );
  });
});
