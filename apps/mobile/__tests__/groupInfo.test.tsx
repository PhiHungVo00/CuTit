import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Pressable } from 'react-native';
import type { Conversation } from '@vietlearning/contracts/api/chat-social';

let mockLang: 'vi' | 'en' = 'vi';
const mockSocial = {
  listGroupMembers: jest.fn(),
  setGroupTitle: jest.fn(),
  addGroupMembers: jest.fn(),
  removeGroupMember: jest.fn(),
  setGroupRole: jest.fn(),
  muteConversation: jest.fn(),
  leaveGroup: jest.fn(),
  report: jest.fn(),
};

jest.mock('react-native', () => ({
  Image: 'Image',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Modal: 'Modal',
  Platform: { OS: 'android' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Path: 'Path',
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    code?: string;
    status?: number;
    constructor(code: string, message: string, status?: number) {
      super(message);
      this.code = code;
      this.status = status;
    }
  },
}));
jest.mock('@vietlearning/contracts/api/chat-social', () => ({
  CHAT_LIMITS: { bodyMax: 4000, groupTitleMax: 60, reportNoteMax: 500 },
  REPORT_REASONS: ['spam', 'harassment', 'sexual', 'minor_safety', 'scam', 'other'],
}));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLang }),
  getDeviceSettings: () => ({ uiLanguage: mockLang }),
  updateDeviceSettings: jest.fn(),
}));
jest.mock('../src/more/WebControls', () => ({
  PrimaryButton: 'PrimaryButton',
  QuietButton: 'QuietButton',
  WebField: 'WebField',
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/friends/FriendAvatar', () => ({ FriendAvatar: 'FriendAvatar' }));
jest.mock('../src/friends/SocialRoutes', () => ({
  get social() {
    return mockSocial;
  },
  useSocialAction: () => {
    const React = require('react') as typeof import('react');
    const [busy, setBusy] = React.useState(false);
    const [notice, setNotice] = React.useState('');
    const run = async (
      work: (signal: AbortSignal) => Promise<string | void>,
      errorText?: (err: unknown) => string,
    ) => {
      setBusy(true);
      setNotice('');
      try {
        const msg = await work(new AbortController().signal);
        if (msg) setNotice(msg);
      } catch (err) {
        setNotice(errorText ? errorText(err) : String(err));
      } finally {
        setBusy(false);
      }
    };
    return { busy, notice, run };
  },
}));

const { GatewayRequestError } = require('@vietlearning/api-client') as {
  GatewayRequestError: new (code: string, message: string, status?: number) => Error;
};
const { GroupInfoScreen } = require('../src/friends/GroupInfoScreen') as typeof import('../src/friends/GroupInfoScreen');

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let tree: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const baseConv = (over: Partial<Conversation> = {}): Conversation => ({
  id: 'g1',
  kind: 'group',
  title: 'Nhóm Học',
  memberCount: 3,
  lastSeq: 1,
  unread: 0,
  muted: false,
  myRole: 'owner',
  ...over,
});

const defaultMembers = [
  { id: 'u1', displayName: 'An', role: 'owner', joinedAt: '2026-12-27T00:00:00.000Z' },
  { id: 'u2', displayName: 'Bình', role: 'admin', joinedAt: '2026-12-27T00:00:00.000Z' },
  { id: 'u3', displayName: 'Chi', role: 'member', joinedAt: '2026-12-27T00:00:00.000Z' },
];

const nodeText = (node: ReactTestInstance) =>
  node
    .findAll(n => String(n.type) === 'Text')
    .map(n => [n.props.children].flat().join(''))
    .join(' ');

const findButtonsByLabel = (label: string) =>
  tree!.root.findAll(n => {
    if (typeof n.type !== 'string') return false;
    const isBtn =
      n.props.accessibilityRole === 'button' ||
      String(n.type) === 'PrimaryButton' ||
      String(n.type) === 'QuietButton';
    if (!isBtn) return false;
    if (n.props.accessibilityLabel === label || n.props.label === label) return true;
    return !n.props.accessibilityLabel && !n.props.label && nodeText(n).trim() === label;
  });

const pressLabel = async (label: string) => {
  const hits = findButtonsByLabel(label);
  if (hits.length !== 1) {
    throw new Error(`Expected 1 button for "${label}", found ${hits.length}`);
  }
  await act(async () => {
    hits[0].props.onPress();
  });
  await flush();
};

const mount = async (
  conv: Conversation = baseConv(),
  overProps: Partial<React.ComponentProps<typeof GroupInfoScreen>> = {},
) => {
  const onClose = jest.fn();
  const onChanged = jest.fn();
  const onLeft = jest.fn();
  await act(async () => {
    tree = create(
      <GroupInfoScreen
        conversation={conv}
        renderFriendPicker={({ picked, setPicked }) => (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel="Dũng"
            onPress={() =>
              setPicked(picked.includes('f4') ? picked.filter(id => id !== 'f4') : [...picked, 'f4'])
            }
          />
        )}
        resolvePeerIds={async friendships => friendships.map(() => 'u4')}
        onClose={onClose}
        onChanged={onChanged}
        onLeft={onLeft}
        {...overProps}
      />,
    );
  });
  await flush();
  return { onClose, onChanged, onLeft };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLang = 'vi';
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
  mockSocial.listGroupMembers.mockResolvedValue({ members: defaultMembers, nextCursor: null });
  mockSocial.setGroupTitle.mockResolvedValue(undefined);
  mockSocial.addGroupMembers.mockResolvedValue(undefined);
  mockSocial.removeGroupMember.mockResolvedValue(undefined);
  mockSocial.setGroupRole.mockResolvedValue(undefined);
  mockSocial.muteConversation.mockResolvedValue(undefined);
  mockSocial.leaveGroup.mockResolvedValue(undefined);
  mockSocial.report.mockResolvedValue({ id: 'rep1' });
});

afterEach(async () => {
  await act(async () => {
    tree?.unmount();
  });
  tree = undefined;
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('owner sees Messenger layout with single header title, unique buttons and role-gated rows', async () => {
  await mount(baseConv({ myRole: 'owner' }));

  expect(tree!.root.findByProps({ testID: 'group-info-screen' })).toBeTruthy();
  expect(findButtonsByLabel('Quay lại')).toHaveLength(1);
  expect(findButtonsByLabel('Thêm thành viên')).toHaveLength(1);
  expect(findButtonsByLabel('Đổi tên nhóm')).toHaveLength(1);
  expect(findButtonsByLabel('Tắt thông báo')).toHaveLength(1);

  const headers = tree!.root.findAll(n => n.props.accessibilityRole === 'header');
  expect(headers).toHaveLength(1);
  expect(headers[0].props.children).toBe('Nhóm Học');
  expect(tree!.root.findByProps({ testID: 'group-info-count' }).props.children).toBe('3 thành viên');

  const list = tree!.root.findByProps({ testID: 'group-member-list' });
  expect(list.props.accessibilityLabel).toBe('3 thành viên');
  expect(nodeText(list)).toContain('Chủ nhóm');
  expect(nodeText(list)).toContain('Quản trị');
  expect(nodeText(list)).toContain('Thành viên');

  expect(tree!.root.findByProps({ testID: 'group-member-u1' }).props.accessibilityRole).toBeUndefined();
  expect(tree!.root.findByProps({ testID: 'group-member-u2' }).props.accessibilityRole).toBe('button');
  expect(tree!.root.findByProps({ testID: 'group-member-u3' }).props.accessibilityRole).toBe('button');

  expect(findButtonsByLabel('Báo cáo nhóm')).toHaveLength(1);
  expect(findButtonsByLabel('Rời nhóm')).toHaveLength(1);
});

test('member only sees mute button, static member rows, and big-group muted note', async () => {
  await mount(baseConv({ myRole: 'member', memberCount: 250, muted: true }));

  expect(findButtonsByLabel('Thêm thành viên')).toHaveLength(0);
  expect(findButtonsByLabel('Đổi tên nhóm')).toHaveLength(0);
  expect(findButtonsByLabel('Bật thông báo')).toHaveLength(1);
  expect(tree!.root.findByProps({ testID: 'group-muted-big' })).toBeTruthy();

  for (const id of ['u1', 'u2', 'u3']) {
    expect(tree!.root.findByProps({ testID: `group-member-${id}` }).props.accessibilityRole).toBeUndefined();
  }
});

test('admin can only manage regular members, not owner or other admins', async () => {
  await mount(baseConv({ myRole: 'admin' }));

  expect(findButtonsByLabel('Thêm thành viên')).toHaveLength(1);
  expect(findButtonsByLabel('Đổi tên nhóm')).toHaveLength(1);
  expect(tree!.root.findByProps({ testID: 'group-member-u1' }).props.accessibilityRole).toBeUndefined();
  expect(tree!.root.findByProps({ testID: 'group-member-u2' }).props.accessibilityRole).toBeUndefined();
  expect(tree!.root.findByProps({ testID: 'group-member-u3' }).props.accessibilityRole).toBe('button');
});

test('rename sheet pre-fills current title, updates immediately, and back closes only the sheet', async () => {
  const { onClose, onChanged } = await mount();

  await pressLabel('Đổi tên nhóm');
  const field = () => tree!.root.findByProps({ accessibilityLabel: 'Tên nhóm' });
  expect(field().props.value).toBe('Nhóm Học');

  // Android back closes only the bottom sheet
  await act(async () => {
    tree!.root.findByType('Modal' as never).props.onRequestClose();
  });
  expect(onClose).not.toHaveBeenCalled();
  expect(tree!.root.findAllByProps({ testID: 'group-sheet-rename' })).toHaveLength(0);

  // Reopen, save new title, verify live update and re-open pre-fill
  await pressLabel('Đổi tên nhóm');
  await act(async () => {
    field().props.onChangeText('Nhóm Mới');
  });
  await pressLabel('Lưu tên');

  expect(mockSocial.setGroupTitle).toHaveBeenCalledWith('g1', 'Nhóm Mới', expect.anything());
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(tree!.root.findByProps({ testID: 'group-info-title' }).props.children).toBe('Nhóm Mới');

  await pressLabel('Đổi tên nhóm');
  expect(field().props.value).toBe('Nhóm Mới');
});

test('add members sheet keeps unique button names, shows errors inside sheet, and updates count immediately', async () => {
  await mount();
  await pressLabel('Thêm thành viên');

  expect(findButtonsByLabel('Thêm thành viên')).toHaveLength(1);
  expect(findButtonsByLabel('Quay lại')).toHaveLength(1);
  expect(nodeText(tree!.root.findByProps({ testID: 'group-sheet-add' }))).toContain(
    'Người mới vào sẽ không thấy tin cũ của nhóm.',
  );

  await act(async () => {
    tree!.root.findByProps({ accessibilityLabel: 'Dũng' }).props.onPress();
  });

  mockSocial.addGroupMembers.mockRejectedValueOnce(new GatewayRequestError('group_full', 'full'));
  await pressLabel('Thêm vào nhóm');
  const addSheet = tree!.root.findByProps({ testID: 'group-sheet-add' });
  expect(nodeText(addSheet)).toContain('Nhóm đã đủ người, không thêm được nữa.');

  mockSocial.listGroupMembers.mockResolvedValueOnce({
    members: [
      ...defaultMembers,
      { id: 'u4', displayName: 'Dũng', role: 'member', joinedAt: '2026-12-27T00:00:00.000Z' },
    ],
    nextCursor: null,
  });
  await pressLabel('Thêm vào nhóm');
  expect(tree!.root.findByProps({ testID: 'group-info-count' }).props.children).toBe('4 thành viên');
});

test('member sheet supports role change and two-step remove with immediate count update', async () => {
  const { onChanged } = await mount();

  await act(async () => {
    tree!.root.findByProps({ testID: 'group-member-u3' }).props.onPress();
  });
  await pressLabel('Cho Chi làm quản trị');
  expect(mockSocial.setGroupRole).toHaveBeenCalledWith('g1', 'u3', 'admin', expect.anything());
  expect(nodeText(tree!.root.findByProps({ testID: 'group-member-u3' }))).toContain('Quản trị');

  await act(async () => {
    tree!.root.findByProps({ testID: 'group-member-u3' }).props.onPress();
  });
  await pressLabel('Xóa Chi khỏi nhóm');
  const memberSheet = tree!.root.findByProps({ testID: 'group-sheet-member' });
  expect(nodeText(memberSheet)).toContain('Xóa Chi khỏi nhóm?');

  mockSocial.removeGroupMember.mockRejectedValueOnce(new GatewayRequestError('not_a_member', 'gone'));
  await pressLabel('Có, xóa');
  expect(nodeText(tree!.root.findByProps({ testID: 'group-sheet-member' }))).toContain(
    'Bạn không còn trong cuộc trò chuyện này.',
  );
  expect(onChanged).not.toHaveBeenCalled();

  await pressLabel('Có, xóa');
  expect(mockSocial.removeGroupMember).toHaveBeenCalledWith('g1', 'u3', expect.anything());
  expect(onChanged).toHaveBeenCalledTimes(1);
  expect(tree!.root.findAllByProps({ testID: 'group-member-u3' })).toHaveLength(0);
  expect(tree!.root.findByProps({ testID: 'group-info-count' }).props.children).toBe('2 thành viên');
});

test('report sheet embeds untouched ReportForm and closes independently', async () => {
  const { onClose } = await mount();

  await pressLabel('Báo cáo nhóm');
  const reportSheet = tree!.root.findByProps({ testID: 'group-sheet-report' });
  expect(reportSheet.findByProps({ testID: 'report-form-group' })).toBeTruthy();
  expect(reportSheet.findByType('ScrollView' as never).props.keyboardShouldPersistTaps).toBe('handled');
  expect(nodeText(reportSheet)).toContain('Báo cáo ai?');

  await act(async () => {
    tree!.root.findByType('Modal' as never).props.onRequestClose();
  });
  expect(onClose).not.toHaveBeenCalled();
  expect(tree!.root.findAllByProps({ testID: 'group-sheet-report' })).toHaveLength(0);
  expect(tree!.root.findByProps({ testID: 'group-info-screen' })).toBeTruthy();
});

test('leave sheet requires successor for owner', async () => {
  const { onLeft } = await mount(baseConv({ myRole: 'owner' }));

  await pressLabel('Rời nhóm');
  const leaveYes = () => findButtonsByLabel('Có, rời nhóm')[0];
  expect(leaveYes().props.disabled).toBe(true);
  expect(tree!.root.findByProps({ accessibilityLabel: 'Người kế nhiệm' })).toBeTruthy();

  const radios = tree!.root.findAll(n => n.props.accessibilityRole === 'radio');
  expect(radios.length).toBeGreaterThan(0);
  await act(async () => {
    radios[0].props.onPress();
  });
  expect(leaveYes().props.disabled).toBe(false);

  await pressLabel('Có, rời nhóm');
  expect(mockSocial.leaveGroup).toHaveBeenCalledWith('g1', 'u2', expect.anything());
  expect(onLeft).toHaveBeenCalledTimes(1);
});

test('renders English labels properly', async () => {
  mockLang = 'en';
  await mount(baseConv({ myRole: 'owner' }));

  expect(findButtonsByLabel('Back')).toHaveLength(1);
  expect(findButtonsByLabel('Add members')).toHaveLength(1);
  expect(findButtonsByLabel('Rename group')).toHaveLength(1);
  expect(findButtonsByLabel('Mute notifications')).toHaveLength(1);
  expect(findButtonsByLabel('Report group')).toHaveLength(1);
  expect(findButtonsByLabel('Leave group')).toHaveLength(1);
  expect(nodeText(tree!.root)).toContain('Members');
});
