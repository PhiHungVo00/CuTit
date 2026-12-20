import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { avatarUrl, removeAvatar, uploadAvatar } from '@vietlearning/api-client/avatar';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AvatarEditor } from './AvatarEditor';
import ChibiAvatarBuilder from './ChibiAvatarBuilder';
import { compressAvatar } from './compressAvatar';
import { avatarImage, exportChibi, initialAvatarImage, initialChibi } from './chibiArt';
import type { AuthDeps } from '../account/deps';

vi.mock('@vietlearning/api-client/avatar', () => ({ avatarUrl: vi.fn(async () => null), uploadAvatar: vi.fn(), removeAvatar: vi.fn() }));
vi.mock('./compressAvatar', () => ({ compressAvatar: vi.fn() }));
vi.mock('./chibiArt', async (original) => {
  const real = await original<typeof import('./chibiArt')>();
  return { ...real, avatarImage: vi.fn(async (pick) => real.initialAvatarImage(pick)), exportChibi: vi.fn() };
});

const picture = new Blob(['jpeg fixture'], { type: 'image/jpeg' });
const makeDeps = (kind: 'account' | 'guest', userId = 'u1') => ({ session: async () => ({ info: async () => ({ userId, kind }), onUserChange: () => () => {} }) }) as unknown as AuthDeps;
const choose = /Chọn ảnh|Choose photo/;
const generate = /Tạo nhân vật|Create a character/;
const save = /Lưu làm ảnh đại diện|Save as profile picture/;
const remove = /Xóa ảnh|Remove photo/;
const preview = /Xem trước nhân vật|Character preview/;
const imgSrc = (img: HTMLElement) => img.getAttribute('src');
function Profiles({ deps }: { deps: AuthDeps }) {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const studio = pathname.endsWith('/nhan-vat');
  return <AvatarEditor key={pathname} deps={deps} saved={state?.avatarSaved === true} finish={studio ? (saved) => navigate('/ho-so', { state: { avatarSaved: saved } }) : undefined} />;
}
const start = (deps: AuthDeps) => render(<MemoryRouter initialEntries={['/ho-so']}><Routes><Route path="/ho-so/*" element={<Profiles deps={deps} />} /></Routes></MemoryRouter>);
const edit = () => {
  const summary = screen.getByText(/Sửa hồ sơ|Edit profile/);
  if (!summary.parentElement?.hasAttribute('open')) fireEvent.click(summary);
};
const open = async () => {
  edit();
  fireEvent.click(screen.getByRole('link', { name: generate }));
  return screen.findByRole('img', { name: preview });
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(avatarUrl).mockResolvedValue(null);
  vi.mocked(uploadAvatar).mockResolvedValue();
  vi.mocked(removeAvatar).mockResolvedValue();
  vi.mocked(exportChibi).mockResolvedValue(picture);
  vi.mocked(compressAvatar).mockResolvedValue(picture);
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AvatarEditor', () => {
  it('chỉ hiển thị một ảnh và giữ nét mặt mới nhất khi ảnh trước tải xong muộn', async () => {
    const renderAvatar = vi.mocked(avatarImage);
    let finishWink!: (url: string) => void;
    const slowWink = new Promise<string>((resolve) => { finishWink = resolve; });
    renderAvatar.mockImplementation((pick) => {
      if (pick.face === 1) return slowWink;
      if (pick.face === 3) return Promise.resolve('blob:surprised');
      return Promise.resolve(initialAvatarImage(pick));
    });
    try {
      render(<ChibiAvatarBuilder canSave={false} online busy={false} onSave={async () => false} onCancel={() => {}} />);
      fireEvent.click(screen.getByRole('radio', { name: /^Khuôn mặt$|^Face$/ }));
      fireEvent.click(screen.getByRole('radio', { name: /Nháy mắt|Wink/ }));
      fireEvent.click(screen.getByRole('radio', { name: /Ngạc nhiên|Surprised/ }));
      await waitFor(() => expect(imgSrc(screen.getByRole('img', { name: preview }))).toBe('blob:surprised'));
      await act(async () => finishWink('blob:wink'));
      expect(imgSrc(screen.getByRole('img', { name: preview }))).toBe('blob:surprised');
      expect(screen.getByRole('img', { name: preview }).parentElement?.querySelectorAll('img')).toHaveLength(1);
    } finally {
      renderAvatar.mockImplementation(async (pick) => initialAvatarImage(pick));
    }
  });

  it('khách tự phối được, không thể tải, lưu hay xóa', async () => {
    start(makeDeps('guest'));
    const img = await open();
    const before = imgSrc(img);
    fireEvent.click(screen.getByRole('radio', { name: /^Tóc$|^Hair$/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Mái gợn|Wavy bangs/ }));
    await waitFor(() => expect(imgSrc(img)).not.toBe(before));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: save }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: choose })).toBeNull();
    expect(avatarUrl).not.toHaveBeenCalled();
    expect(uploadAvatar).not.toHaveBeenCalled();
  });
  it('mất mạng vẫn phối được; nút lưu đổi trạng thái khi có mạng', async () => {
    start(makeDeps('account'));
    const img = await open();
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: save }).disabled).toBe(false));
    const before = img.parentElement?.style.backgroundColor;
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    fireEvent(window, new Event('offline'));
    fireEvent.click(screen.getByRole('radio', { name: /^Nền$|^Background$/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Kem ấm|Warm cream/ }));
    expect(img.parentElement?.style.backgroundColor).not.toBe(before);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: save }).disabled).toBe(true);
    expect(exportChibi).not.toHaveBeenCalled();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
    fireEvent(window, new Event('online'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: save }).disabled).toBe(false);
  });
  it('hủy thử kiểu không thay ảnh cũ', async () => {
    vi.mocked(avatarUrl).mockResolvedValue('blob:old');
    const { container } = start(makeDeps('account'));
    edit();
    await screen.findByRole('button', { name: remove });
    await open();
    fireEvent.click(screen.getByRole('radio', { name: /^Trang phục$|^Outfit$/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Áo vàng|Gold top/ }));
    fireEvent.click(screen.getByRole('button', { name: /Hủy|Cancel/ }));
    await waitFor(() => expect(container.querySelector('img')?.src).toBe('blob:old'));
    expect(uploadAvatar).not.toHaveBeenCalled();
  });
  it('lưu đúng lựa chọn sau bấm, tải lại ảnh, đóng trình tạo', async () => {
    vi.mocked(avatarUrl).mockResolvedValue('blob:old');
    vi.mocked(uploadAvatar).mockImplementationOnce(async () => { vi.mocked(avatarUrl).mockResolvedValue('blob:new'); });
    const { container } = start(makeDeps('account'));
    edit();
    await screen.findByRole('button', { name: remove });
    await open();
    fireEvent.click(screen.getByRole('radio', { name: /^Khuôn mặt$|^Face$/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Nháy mắt|Wink/ }));
    expect(uploadAvatar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: save }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(exportChibi).toHaveBeenCalledWith({ ...initialChibi, face: 1 });
    expect(uploadAvatar).toHaveBeenCalledExactlyOnceWith(picture, { userId: 'u1', chibi: '01000110' });
    expect(screen.queryByRole('img', { name: preview })).toBeNull();
    await waitFor(() => expect(container.querySelector('img')?.src).toBe('blob:new'));
  });
  it('lỗi lưu không mất ảnh cũ hoặc bản đang phối', async () => {
    vi.mocked(avatarUrl).mockResolvedValue('blob:old');
    vi.mocked(uploadAvatar).mockRejectedValue(new Error('server'));
    const { container } = start(makeDeps('account'));
    edit();
    await screen.findByRole('button', { name: remove });
    const img = await open();
    fireEvent.click(screen.getByRole('radio', { name: /^Phụ kiện$|^Accessories$/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Kính tròn|Round glasses/ }));
    await waitFor(() => expect(imgSrc(img)).toMatch(/glasses/));
    const draft = imgSrc(img);
    fireEvent.click(screen.getByRole('button', { name: save }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(imgSrc(img)).toBe(draft);
    fireEvent.click(screen.getByRole('button', { name: /Hủy|Cancel/ }));
    await waitFor(() => expect(container.querySelector('img[src="blob:old"]')).toBeTruthy());
  });
  it('tài khoản đổi trong lúc dựng ảnh thì không gửi ảnh sang tài khoản mới', async () => {
    const first = makeDeps('account');
    vi.mocked(exportChibi).mockImplementationOnce(async () => {
      first.session = makeDeps('account', 'u2').session;
      return picture;
    });
    start(first);
    edit();
    await screen.findByRole('button', { name: choose });
    await open();
    fireEvent.click(screen.getByRole('button', { name: save }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(uploadAvatar).not.toHaveBeenCalled();
  });
  it('vẫn tải ảnh từ tệp và xóa ảnh như trước', async () => {
    vi.mocked(avatarUrl).mockResolvedValueOnce(null).mockResolvedValue('blob:uploaded');
    start(makeDeps('account'));
    edit();
    await screen.findByRole('button', { name: choose });
    const f = new File(['fixture'], 'qa.png', { type: 'image/png' });
    const section = await screen.findByRole('region', { name: /Bạn học tiếng Việt|Vietnamese learner/ });
    fireEvent.change(within(section).getByLabelText(choose), { target: { files: [f] } });
    const button = await screen.findByRole('button', { name: remove });
    expect(compressAvatar).toHaveBeenCalledExactlyOnceWith(f);
    expect(uploadAvatar).toHaveBeenCalledExactlyOnceWith(picture, { userId: 'u1', chibi: undefined });
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole('button', { name: remove })).toBeNull());
    expect(removeAvatar).toHaveBeenCalledTimes(1);
  });
  it('cửa sổ khác đổi tài khoản thì xóa ảnh cũ; đổi token cùng tài khoản vẫn giữ ảnh', async () => {
    const deps = makeDeps('account');
    vi.mocked(avatarUrl).mockResolvedValue('blob:old');
    const { container } = start(deps);
    edit();
    await screen.findByRole('button', { name: remove });
    const changed = () => act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'becutit.auth' })); });
    await changed();
    expect(container.querySelector('img[src="blob:old"]')).toBeTruthy();
    vi.mocked(avatarUrl).mockResolvedValue(null);
    deps.session = makeDeps('account', 'u2').session;
    await changed();
    await waitFor(() => expect(container.querySelector('img[src="blob:old"]')).toBeNull());
    expect(screen.queryByRole('button', { name: remove })).toBeNull();
  });
  it('xóa phiên ở cửa sổ khác bỏ bản phối dở, không chuyển cho chủ mới', async () => {
    const deps = makeDeps('account');
    start(deps);
    edit();
    await screen.findByRole('button', { name: choose });
    await open();
    const glasses = () => screen.getByRole('checkbox', { name: /Kính tròn|Round glasses/ }) as HTMLInputElement;
    fireEvent.click(screen.getByRole('radio', { name: /^Phụ kiện$|^Accessories$/ }));
    fireEvent.click(glasses());
    expect(glasses().checked).toBe(true);
    deps.session = makeDeps('guest').session;
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: null })); });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: save }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /^Phụ kiện$|^Accessories$/ }));
    expect(glasses().checked).toBe(false);
    expect(uploadAvatar).not.toHaveBeenCalled();
  });
});
