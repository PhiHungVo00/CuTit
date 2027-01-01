import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AuthErrorCode, passwordProblem } from '@vietlearning/contracts/api';
import { learnerStore } from '@vietlearning/state';
import { AuthScreen } from './AuthScreen';
import { makeDeps, renderAt } from './testkit';
import { authError } from './parts';
import { t as accountT } from './i18n';

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});

const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const registerPath = '/dang-nhap?tab=dang-ky';
const fields = () => {
  const username = screen.getByLabelText('Tên đăng nhập') as HTMLInputElement;
  const password = screen.getByLabelText('Mật khẩu') as HTMLInputElement;
  return { username, password, form: password.form! };
};

describe('AuthScreen', () => {
  it('Google lần đầu mở ngay, không hỏi tuổi', async () => {
    const f = makeDeps();
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục với Google' }));
    await waitFor(() => expect(f.session.signInWithGoogle).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Xác nhận tuổi')).toBeNull();
  });

  it('bấm Google: beginGoogleSignIn gọi trước signInWithGoogle, hàm dọn gọi khi xong', async () => {
    const f = makeDeps();
    const order: string[] = [];
    const end = vi.fn(() => { order.push('end'); });
    const begin = vi.fn(() => { order.push('begin'); return end; });
    f.deps.beginGoogleSignIn = begin;
    f.session.signInWithGoogle.mockImplementationOnce(async () => {
      order.push('google');
      return { status: 'signed_in', isGuest: false, providers: ['google'], accessToken: 'a'.repeat(12), refreshToken: 'r'.repeat(24), expiresIn: 900, userId: '00000000-0000-4000-8000-000000000001' };
    });
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục với Google' }));
    await waitFor(() => expect(end).toHaveBeenCalledTimes(1));
    expect(begin).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['begin', 'google', 'end']);
    expect(screen.getByTestId('where').textContent).toBe('/ho-so');
  });

  it('Google bị hủy (google_cancelled): không hiện role alert và nút bấm lại được', async () => {
    const f = makeDeps();
    f.session.signInWithGoogle.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'google_cancelled' }));
    renderAt(<AuthScreen deps={f.deps} />);
    const btn = screen.getByRole('button', { name: 'Tiếp tục với Google' }) as HTMLButtonElement;
    fireEvent.click(btn);
    await waitFor(() => expect(f.session.signInWithGoogle).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(btn.disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(f.session.signInWithGoogle).toHaveBeenCalledTimes(2));
  });

  it.each([
    ['google_popup_blocked', 'Trình duyệt đang chặn cửa sổ Google. Hãy cho phép cửa sổ bật lên rồi bấm lại, hoặc dùng tên đăng nhập.'],
    ['google_failed', 'Chưa đăng nhập được bằng Google. Bạn thử lại hoặc dùng tên đăng nhập nhé.']
  ])('%s: hiện đúng câu lỗi và nút bấm lại được', async (code, message) => {
    const f = makeDeps();
    f.session.signInWithGoogle.mockRejectedValueOnce(Object.assign(new Error('x'), { code }));
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục với Google' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    const btn = screen.getByRole('button', { name: 'Tiếp tục với Google' }) as HTMLButtonElement;
    await waitFor(() => expect(btn.disabled).toBe(false));
    fireEvent.click(btn);
    await waitFor(() => expect(f.session.signInWithGoogle).toHaveBeenCalledTimes(2));
  });

  it('có nút Google, hai tab, hiện/ẩn mật khẩu và link Quên mật khẩu (vi)', async () => {
    renderAt(<AuthScreen deps={makeDeps().deps} />);
    expect(screen.getByRole('button', { name: 'Tiếp tục với Google' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đăng nhập', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tạo tài khoản', pressed: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quên mật khẩu?' })).toBeTruthy();
    const pw = screen.getByLabelText('Mật khẩu') as HTMLInputElement;
    expect(pw.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));
    expect(pw.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn mật khẩu' }));
    expect(pw.type).toBe('password');
  });

  it('mở từ nút "Tạo tài khoản" của màn chào (?tab=dang-ky): vào thẳng tab đăng ký', () => {
    renderAt(<AuthScreen deps={makeDeps().deps} />, '/dang-nhap?tab=dang-ky');
    expect(screen.getByRole('button', { name: 'Tạo tài khoản', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đăng nhập', pressed: false })).toBeTruthy();
    const password = screen.getByLabelText('Mật khẩu');
    const hint = document.getElementById(password.getAttribute('aria-describedby')!);
    expect(hint?.textContent).toBe('Từ 8 ký tự trở lên.');
    expect(hint?.classList.contains('text-ink-muted')).toBe(true);
  });

  it.each([
    ['hung2', 'Còn thiếu 3 ký tự', 'text-ink-muted'],
    ['hung2005', '✓ Dùng được', 'text-accent'],
    ['12345678', 'Mật khẩu này rất phổ biến.', 'text-danger-ink'],
    ['hung.hung', 'Mật khẩu trùng tên đăng nhập.', 'text-danger-ink'],
    ['aaaaaaaa', 'Mật khẩu chỉ lặp một ký tự.', 'text-danger-ink']
  ])('báo ngay khi nhập %s', (value, message, colorClass) => {
    renderAt(<AuthScreen deps={makeDeps().deps} />, registerPath);
    type('Tên đăng nhập', value === 'hung.hung' ? 'HUNG_HUNG ' : 'hung');
    type('Mật khẩu', value);
    const form = within(fields().form);
    const status = form.getByRole('status');
    expect(status.textContent).toBe(message);
    expect(status.classList.contains(colorClass)).toBe(true);
    expect(form.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Từ 8 ký tự trở lên.')).toBeNull();
    expect(screen.queryByText(/Tạm được/)).toBeNull();
  });

  it('đổi tên đăng nhập cập nhật trạng thái mật khẩu ngay', () => {
    renderAt(<AuthScreen deps={makeDeps().deps} />, registerPath);
    type('Tên đăng nhập', 'hung');
    type('Mật khẩu', 'hung2005');
    expect(within(fields().form).getByRole('status').textContent).toBe('✓ Dùng được');
    type('Tên đăng nhập', 'Hung.2005');
    expect(within(fields().form).getByRole('status').textContent).toBe('Mật khẩu trùng tên đăng nhập.');
    fireEvent.submit(fields().form);
    expect(within(fields().form).getByRole('alert').textContent).toBe('Mật khẩu trùng tên đăng nhập.');
    type('Tên đăng nhập', 'hung');
    expect(within(fields().form).queryByRole('alert')).toBeNull();
    expect(within(fields().form).getByRole('status').textContent).toBe('✓ Dùng được');
  });

  it.each(['hung', '12345678', 'hung2005', 'aaaaaaaa'])('chặn mật khẩu %s tại máy và focus ô mật khẩu', (value) => {
    const f = makeDeps();
    renderAt(<AuthScreen deps={f.deps} />, registerPath);
    type('Tên đăng nhập', 'hung2005');
    type('Mật khẩu', value);
    const { form, password } = fields();
    const message = within(form).getByRole('status').textContent;
    fireEvent.submit(form);
    const error = within(form).getByRole('alert');
    expect(error.textContent).toBe(message);
    expect(password.getAttribute('aria-describedby')).toBe(error.id);
    expect(within(form).queryByRole('status')).toBeNull();
    expect(document.activeElement).toBe(password);
    expect(f.session.register).not.toHaveBeenCalled();
    type('Mật khẩu', 'mat-khau-du-dai');
    expect(within(form).queryByRole('alert')).toBeNull();
  });

  it('gợi ý mật khẩu hợp lệ, hiện chữ và nhắc ghi lại', () => {
    const f = makeDeps();
    renderAt(<AuthScreen deps={f.deps} />, registerPath);
    type('Tên đăng nhập', 'hung');
    const { form, password } = fields();
    const suggest = within(form).getByRole('button', { name: 'Gợi ý mật khẩu' });
    expect(suggest.getAttribute('type')).toBe('button');
    fireEvent.click(suggest);
    expect(password.value).toMatch(/^[a-z]+-[a-z]+-[a-z]+-[1-9]\d{2}$/);
    expect(passwordProblem(password.value, 'hung')).toBeNull();
    expect(password.type).toBe('text');
    expect(within(form).getByRole('status').textContent).toBe('✓ Dùng được');
    expect(within(form).getByText('Ghi lại mật khẩu này nhé.')).toBeTruthy();
    expect(f.session.register).not.toHaveBeenCalled();
  });

  it('tab Đăng nhập không có trạng thái hoặc nút gợi ý', () => {
    renderAt(<AuthScreen deps={makeDeps().deps} />);
    type('Mật khẩu', '12345678');
    const form = within(fields().form);
    expect(form.queryByRole('status')).toBeNull();
    expect(form.queryByRole('button', { name: 'Gợi ý mật khẩu' })).toBeNull();
  });

  it('tab Tạo tài khoản có trạng thái và gợi ý tiếng Anh', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    renderAt(<AuthScreen deps={makeDeps().deps} />, registerPath);
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    const form = within(password.form!);
    expect(form.getByText('At least 8 characters.')).toBeTruthy();
    type('Password', 'hung200');
    expect(form.getByRole('status').textContent).toBe('1 more character needed');
    type('Password', '12345678');
    expect(form.getByRole('status').textContent).toBe('This password is very common.');
    fireEvent.click(form.getByRole('button', { name: 'Suggest a password' }));
    const status = form.getByRole('status');
    expect(status.textContent).toBe('✓ Looks good');
    expect(within(status).getByText('✓').getAttribute('aria-hidden')).toBe('true');
    expect(form.getByText('Remember to write this password down.')).toBeTruthy();
  });

  it('weak_password từ Gateway hiện dưới ô mật khẩu và focus ô này', async () => {
    const f = makeDeps();
    f.session.register.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'weak_password' }));
    renderAt(<AuthScreen deps={f.deps} />, '/dang-nhap?tab=dang-ky');
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'mai.le1234');
    const { form, password } = fields();
    fireEvent.submit(form);
    const error = await within(form).findByRole('alert');
    expect(error.textContent).toBe('Mật khẩu này quá phổ biến hoặc trùng tên đăng nhập. Chọn mật khẩu khác hoặc bấm Gợi ý mật khẩu nhé.');
    expect(password.getAttribute('aria-describedby')).toBe(error.id);
    expect(within(form).queryByRole('status')).toBeNull();
    expect(document.activeElement).toBe(password);
    type('Mật khẩu', 'mat-khau-du-dai');
    expect(within(form).queryByRole('alert')).toBeNull();
  });

  it('tiếng Anh: Continue with Google', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    renderAt(<AuthScreen deps={makeDeps().deps} />);
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
  });

  it('chưa có OAuth client Google => ẩn nút Google, form vẫn dùng được', () => {
    renderAt(<AuthScreen deps={makeDeps({ google: false }).deps} />);
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull();
    expect(screen.getByLabelText('Tên đăng nhập')).toBeTruthy();
  });

  it('đăng nhập sai: một câu chung, không nói tên có tồn tại hay không', async () => {
    const f = makeDeps();
    f.session.login.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'unauthorized', code: 'invalid_credentials' }));
    renderAt(<AuthScreen deps={f.deps} />);
    type('Tên đăng nhập', 'Mai.Le ');
    type('Mật khẩu', 'sai-mat-khau');
    fireEvent.submit(screen.getByLabelText('Tên đăng nhập').closest('form')!);
    expect((await screen.findByRole('alert')).textContent).toBe('Tên đăng nhập hoặc mật khẩu không đúng.');
    // tên được chuẩn hóa trước khi gửi
    expect(f.session.login).toHaveBeenCalledWith('mai.le', 'sai-mat-khau');
  });

  it('đăng nhập đúng => về Hồ sơ và đồng bộ', async () => {
    const f = makeDeps();
    renderAt(<AuthScreen deps={f.deps} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Đăng nhập' })).toBeTruthy();
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'dung-mat-khau-1');
    fireEvent.submit(screen.getByLabelText('Tên đăng nhập').closest('form')!);
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/ho-so'));
    expect(f.calls).toContain('login');
    expect(f.calls).toContain('flush');
  });

  it('hiện tiêu đề Account created sau khi đăng ký bằng tiếng Anh', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    renderAt(<AuthScreen deps={makeDeps().deps} />, registerPath);
    type('Username', 'mai.le');
    type('Password', 'mat-khau-du-dai');
    fireEvent.submit(screen.getByLabelText('Username').closest('form')!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Account created' })).toBeTruthy();
  });

  it('tạo tài khoản: gửi ngay với tên và mật khẩu; xong => màn mã dự phòng, nút tiếp tục chỉ bật sau khi tick "Tôi đã lưu mã"', async () => {
    const f = makeDeps();
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'mat-khau-du-dai');
    const form = screen.getByLabelText('Tên đăng nhập').closest('form')!;
    expect(form.querySelector('input[type="checkbox"]')).toBeNull();
    fireEvent.submit(form);
    expect((await screen.findByTestId('backup-code')).textContent).toBe('ABCD-EFGH-JKMN-PQRS');
    expect(screen.getByRole('heading', { level: 1, name: 'Đã tạo tài khoản' })).toBeTruthy();
    const go = screen.getByRole('button', { name: 'Tiếp tục' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Tôi đã lưu mã'));
    expect(go.disabled).toBe(false);
    fireEvent.click(go);
    expect(screen.getByTestId('where').textContent).toBe('/ho-so');
  });

  it('mật khẩu quá ngắn / tên không hợp lệ bị chặn ở máy, không gọi mạng', async () => {
    const f = makeDeps();
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    type('Tên đăng nhập', 'maì');
    type('Mật khẩu', 'ngan');
    fireEvent.submit(screen.getByLabelText('Tên đăng nhập').closest('form')!);
    expect(await screen.findByText(/Tên đăng nhập chưa hợp lệ/)).toBeTruthy();
    expect(screen.getByText('Còn thiếu 4 ký tự')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Tên đăng nhập'));
    expect(f.session.register).not.toHaveBeenCalled();
  });

  it('tên đã có người dùng (chỉ ở đăng ký) báo rõ', async () => {
    const f = makeDeps();
    f.session.register.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'invalid-request', code: 'username_taken' }));
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'mat-khau-du-dai');
    const { username, form } = fields();
    fireEvent.submit(form);
    const error = await within(form).findByRole('alert');
    expect(error.textContent).toMatch(/đã có người dùng/);
    expect(username.getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
    expect(document.activeElement).toBe(username);
    type('Tên đăng nhập', 'mai.le2');
    expect(within(form).queryByRole('alert')).toBeNull();
  });

  it('Google trả needs_merge => hộp 2 nút; "Gộp" chạy mergeInto, "Chỉ dùng tài khoản" chạy pullAndReplace', async () => {
    const f = makeDeps({ progress: true });
    f.session.signInWithGoogle.mockResolvedValueOnce({ status: 'needs_merge', mergeTicket: 't'.repeat(20), target: { createdAt: '2026-11-01T00:00:00.000Z', hasProgress: true } } as never);
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục với Google' }));
    expect(await screen.findByRole('button', { name: 'Gộp tiến độ máy này vào tài khoản' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chỉ dùng tiến độ của tài khoản' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gộp tiến độ máy này vào tài khoản' }));
    await waitFor(() => expect(f.calls).toContain('mergeInto'));
    expect(f.session.merge).toHaveBeenCalledWith('t'.repeat(20), 'merge');
  });

  it('Google trả needs_merge => "Chỉ dùng tiến độ của tài khoản" bỏ tiến độ máy (discard_device + pullAndReplace)', async () => {
    const f = makeDeps({ progress: true });
    f.session.signInWithGoogle.mockResolvedValueOnce({ status: 'needs_merge', mergeTicket: 't'.repeat(20), target: { createdAt: '2026-11-01T00:00:00.000Z', hasProgress: true } } as never);
    renderAt(<AuthScreen deps={f.deps} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục với Google' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Chỉ dùng tiến độ của tài khoản' }));
    await waitFor(() => expect(f.calls).toContain('pullAndReplace'));
    expect(f.session.merge).toHaveBeenCalledWith('t'.repeat(20), 'discard_device');
  });

  it('đăng nhập mật khẩu trên máy khách có tiến độ => hỏi gộp/thay TRƯỚC khi đổi tài khoản', async () => {
    const f = makeDeps({ progress: true });
    renderAt(<AuthScreen deps={f.deps} />);
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'dung-mat-khau-1');
    fireEvent.submit(screen.getByLabelText('Tên đăng nhập').closest('form')!);
    expect(await screen.findByText('Máy này đã có tiến độ học')).toBeTruthy();
    expect(f.session.login).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Chỉ dùng tiến độ của tài khoản' }));
    await waitFor(() => expect(f.calls).toEqual(['login', 'pullAndReplace']));
    expect(f.calls).not.toContain('flush');
  });

  it('tài khoản chờ xóa (restorable) => "Khôi phục tài khoản?" TRƯỚC khi kéo dữ liệu; khôi phục rồi mới đồng bộ', async () => {
    const f = makeDeps();
    f.session.login.mockResolvedValueOnce({ status: 'signed_in', isGuest: false, providers: ['password'], accessToken: 'a'.repeat(12), refreshToken: 'r'.repeat(24), expiresIn: 900, userId: 'u', restorable: { deleteAt: '2026-12-20T00:00:00.000Z' } } as never);
    renderAt(<AuthScreen deps={f.deps} />);
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'dung-mat-khau-1');
    fireEvent.submit(screen.getByLabelText('Tên đăng nhập').closest('form')!);
    expect(await screen.findByText('Khôi phục tài khoản?')).toBeTruthy();
    expect(f.calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục tài khoản' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/ho-so'));
    expect(f.calls).toEqual(['restore', 'flush']);
  });

  it('không khôi phục => đăng xuất, không kéo dữ liệu', async () => {
    const f = makeDeps();
    f.session.login.mockResolvedValueOnce({ status: 'signed_in', isGuest: false, providers: ['password'], accessToken: 'a'.repeat(12), refreshToken: 'r'.repeat(24), expiresIn: 900, userId: 'u', restorable: { deleteAt: '2026-12-20T00:00:00.000Z' } } as never);
    renderAt(<AuthScreen deps={f.deps} />);
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'dung-mat-khau-1');
    fireEvent.submit(screen.getByLabelText('Tên đăng nhập').closest('form')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Không, đăng xuất' }));
    await waitFor(() => expect(f.calls).toEqual(['logout']));
    expect(screen.getByTestId('where').textContent).toBe('/dang-nhap');
  });

  it('merged-elsewhere: báo rõ và đăng nhập đi qua mergeInto({ guestGone: true })', async () => {
    const f = makeDeps({ blocked: 'merged_elsewhere', progress: true });
    renderAt(<AuthScreen deps={f.deps} />);
    expect(await screen.findByText(/đã gộp vào tài khoản ở máy khác/)).toBeTruthy();
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'dung-mat-khau-1');
    fireEvent.submit(screen.getByLabelText('Tên đăng nhập').closest('form')!);
    await waitFor(() => expect(f.calls).toContain('mergeInto:guestGone'));
    expect(f.session.login).toHaveBeenCalled();
  });

  it('tạm đóng đăng ký (vi): báo rõ, khóa nút đăng ký; đăng nhập và Google vẫn dùng được', async () => {
    const f = makeDeps({ passwordRegistrationOpen: async () => false });
    renderAt(<AuthScreen deps={f.deps} />, registerPath);
    const notice = await screen.findByText(/Tạm đóng đăng ký tài khoản mới/);
    expect(notice.getAttribute('role')).toBe('status');
    const submitBtn = fields().form.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Tiếp tục với Google' }) as HTMLButtonElement).disabled).toBe(false);
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'mat-khau-du-dai');
    fireEvent.submit(fields().form);
    expect(f.session.register).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(screen.queryByText(/Tạm đóng đăng ký tài khoản mới/)).toBeNull();
    const loginBtn = fields().form.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(loginBtn.disabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Quên mật khẩu?' })).toBeTruthy();
    fireEvent.submit(fields().form);
    await waitFor(() => expect(f.session.login).toHaveBeenCalledWith('mai.le', 'mat-khau-du-dai'));
  });

  it('tạm đóng đăng ký (en): hiển thị câu tiếng Anh và khóa nút tạo tài khoản', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    const f = makeDeps({ passwordRegistrationOpen: async () => false });
    renderAt(<AuthScreen deps={f.deps} />, registerPath);
    const notice = await screen.findByText(/New account registration is temporarily closed/);
    expect(notice.getAttribute('role')).toBe('status');
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    const submitBtn = password.form!.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Continue with Google' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('khi gửi đăng ký mà máy chủ trả registration_closed: báo một lần bằng alert và khóa nút', async () => {
    const f = makeDeps();
    f.session.register.mockRejectedValueOnce(Object.assign(new Error('closed'), { kind: 'unavailable', status: 503, code: AuthErrorCode.registrationClosed }));
    renderAt(<AuthScreen deps={f.deps} />, registerPath);
    type('Tên đăng nhập', 'mai.le');
    type('Mật khẩu', 'mat-khau-du-dai');
    const { form } = fields();
    fireEvent.submit(form);
    const alerts = await within(form).findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].textContent).toContain('Tạm đóng đăng ký tài khoản mới');
    expect((form.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(form);
    expect(f.session.register).toHaveBeenCalledTimes(1);
  });

  it('kiểm tra mở/đóng đăng ký bị lỗi: vẫn giữ mở để không chặn oan', async () => {
    const f = makeDeps({ passwordRegistrationOpen: async () => { throw new Error('network'); } });
    renderAt(<AuthScreen deps={f.deps} />, registerPath);
    await waitFor(() => expect(f.passwordRegistrationOpen).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/Tạm đóng đăng ký tài khoản mới/)).toBeNull();
    const submitBtn = fields().form.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
  });

  it('authError dịch mã registration_closed theo vi và en', () => {
    expect(authError({ kind: 'unavailable', status: 503, code: AuthErrorCode.registrationClosed }, accountT, 'auth')).toContain('Tạm đóng đăng ký tài khoản mới');
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    expect(authError({ kind: 'unavailable', status: 503, code: AuthErrorCode.registrationClosed }, accountT, 'auth')).toContain('New account registration is temporarily closed');
  });
});
