import ReactTestRenderer, { act } from 'react-test-renderer';
import { Modal } from 'react-native';
import { AccountNotice, useAccountNotice } from '../src/shell/AccountNotice';
import { UpdateAction } from '../src/update/UpdateDialog';
import { UpdateModalOpen } from '../src/update/updateModal';

let mockLang: 'vi' | 'en' = 'vi';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('../src/auth/session', () => ({
  onAccountLocked: jest.fn(() => jest.fn()),
  session: {
    onUserChange: jest.fn(() => jest.fn()),
    blockedReason: jest.fn(() => null),
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLang, reducedMotion: false }),
  getDeviceSettings: () => ({ uiLanguage: mockLang, reducedMotion: false }),
  updateDeviceSettings: jest.fn(async () => undefined),
  useReduceMotion: () => false,
}));

const flushMicrotasks = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

const findDialog = (tree: ReactTestRenderer.ReactTestRenderer, testID = 'account-notice') =>
  tree.root.findAll(
    node => typeof node.type === 'string' && node.props.testID === testID,
  );

const findButton = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  tree.root.find(
    node =>
      node.props.accessibilityRole === 'button' &&
      node.props.accessibilityLabel === label &&
      typeof node.props.onPress === 'function',
  );

const allTexts = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(node => String(node.type) === 'Text').map(node => node.props.children);

beforeEach(() => {
  mockLang = 'vi';
  jest.clearAllMocks();
});

test.each([
  {
    notice: 'signedOut' as const,
    viTitle: 'Phiên đăng nhập đã hết hạn',
    viBody: 'Phiên đăng nhập đã hết hạn. Dữ liệu trên máy vẫn còn; hãy đăng nhập lại để đồng bộ.',
    enTitle: 'Sign-in expired',
  },
  {
    notice: 'mergedElsewhere' as const,
    viTitle: 'Tiến độ đã được gộp',
    viBody: 'Tiến độ máy này đã gộp vào tài khoản ở máy khác. Hãy đăng nhập để tiếp tục.',
    enTitle: 'Progress merged',
  },
])('$notice hiện hộp thoại với nút Đăng nhập chính và Đã hiểu phụ', ({ notice, viTitle, viBody, enTitle }) => {
  const clear = jest.fn();
  const open = jest.fn();
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(
      <AccountNotice notice={notice} clear={clear} path="/" open={open} />,
    );
  });

  expect(findDialog(tree)).toHaveLength(1);
  expect(allTexts(tree)).toContain(viTitle);
  expect(allTexts(tree)).toContain(viBody);

  const actions = tree.root.findAllByType(UpdateAction);
  expect(actions).toHaveLength(2);
  expect(actions[0].props.label).toBe('Đã hiểu');
  expect(actions[0].props.secondary).toBe(true);
  expect(actions[1].props.label).toBe('Đăng nhập');
  expect(actions[1].props.secondary).toBeFalsy();

  // Nhấn Đăng nhập: xóa thông báo và mở /dang-nhap
  act(() => {
    findButton(tree, 'Đăng nhập').props.onPress();
  });
  expect(clear).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith('/dang-nhap');

  // Nhấn Đã hiểu: chỉ xóa thông báo
  act(() => {
    findButton(tree, 'Đã hiểu').props.onPress();
  });
  expect(clear).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledTimes(1);

  // Android Back: đóng tương đương Đã hiểu
  act(() => {
    tree.root.findByType(Modal).props.onRequestClose();
  });
  expect(clear).toHaveBeenCalledTimes(3);

  // Kiểm tra tiêu đề tiếng Anh
  mockLang = 'en';
  act(() => {
    tree.update(
      <AccountNotice notice={notice} clear={clear} path="/" open={open} />,
    );
  });
  expect(allTexts(tree)).toContain(enTitle);

  act(() => {
    tree.unmount();
  });
});

test('accountDeleted hiện hộp thoại chỉ có nút chính Đã hiểu', () => {
  const clear = jest.fn();
  const open = jest.fn();
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(
      <AccountNotice notice="accountDeleted" clear={clear} path="/" open={open} />,
    );
  });

  expect(findDialog(tree)).toHaveLength(1);
  expect(allTexts(tree)).toContain('Tài khoản đã bị xóa');
  expect(allTexts(tree)).toContain(
    'Tài khoản đã bị xóa trên thiết bị khác nên dữ liệu học trên máy này cũng đã được xóa. Bạn bắt đầu lại như người mới.',
  );

  const actions = tree.root.findAllByType(UpdateAction);
  expect(actions).toHaveLength(1);
  expect(actions[0].props.label).toBe('Đã hiểu');
  expect(actions[0].props.secondary).toBeFalsy();

  act(() => {
    findButton(tree, 'Đã hiểu').props.onPress();
  });
  expect(clear).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();

  act(() => {
    tree.root.findByType(Modal).props.onRequestClose();
  });
  expect(clear).toHaveBeenCalledTimes(2);

  mockLang = 'en';
  act(() => {
    tree.update(
      <AccountNotice notice="accountDeleted" clear={clear} path="/" open={open} />,
    );
  });
  expect(allTexts(tree)).toContain('Account deleted');

  act(() => {
    tree.unmount();
  });
});

test.each(['signedOut', 'mergedElsewhere', 'accountDeleted'] as const)(
  '%s ẩn trên /dang-nhap (kể cả query) và không tự xóa',
  notice => {
    const clear = jest.fn();
    const open = jest.fn();
    let tree!: ReactTestRenderer.ReactTestRenderer;

    for (const path of ['/dang-nhap', '/dang-nhap?tab=dang-ky']) {
      act(() => {
        tree = ReactTestRenderer.create(
          <AccountNotice notice={notice} clear={clear} path={path} open={open} />,
        );
      });
      expect(findDialog(tree)).toHaveLength(0);
      expect(clear).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
      act(() => {
        tree.unmount();
      });
    }
  },
);

test('accountLocked vẫn dùng hộp thoại account-locked-dialog và ẩn trên /tai-khoan-bi-khoa', () => {
  const clear = jest.fn();
  const open = jest.fn();
  let tree!: ReactTestRenderer.ReactTestRenderer;

  act(() => {
    tree = ReactTestRenderer.create(
      <AccountNotice notice="accountLocked" clear={clear} path="/" open={open} />,
    );
  });
  expect(findDialog(tree, 'account-locked-dialog')).toHaveLength(1);

  act(() => {
    tree.update(
      <AccountNotice
        notice="accountLocked"
        clear={clear}
        path="/tai-khoan-bi-khoa"
        open={open}
      />,
    );
  });
  expect(findDialog(tree, 'account-locked-dialog')).toHaveLength(0);
  expect(clear).not.toHaveBeenCalled();

  act(() => {
    tree.unmount();
  });
});

test('useAccountNotice không còn trả về banner', async () => {
  let result!: ReturnType<typeof useAccountNotice>;
  function Probe() {
    result = useAccountNotice();
    return null;
  }

  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<Probe />);
  });
  await flushMicrotasks();

  expect(result.notice).toBeNull();
  expect(typeof result.clear).toBe('function');
  expect('banner' in result).toBe(false);

  act(() => {
    tree.unmount();
  });
});

test('chờ hộp cập nhật và màn chào đóng rồi mới hiện, không chồng', () => {
  const view = (update: boolean, held: boolean) => (
    <UpdateModalOpen.Provider value={update}>
      <AccountNotice notice="mergedElsewhere" clear={jest.fn()} path="/" open={jest.fn()} held={held} />
    </UpdateModalOpen.Provider>
  );
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(view(true, false));
  });
  expect(findDialog(tree)).toHaveLength(0);
  act(() => tree.update(view(false, true)));
  expect(findDialog(tree)).toHaveLength(0);
  act(() => tree.update(view(false, false)));
  expect(findDialog(tree)).toHaveLength(1);
  act(() => tree.unmount());
});
