import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { AdminSettings } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { SettingsPage } from './SettingsPage.js';

afterEach(cleanup);

const base = (over: Partial<AdminSettings> = {}): AdminSettings => {
  const ceilings: AdminSettings['ceilings'] = {
    chat: true,
    liveCall: true,
    privateEvents: false,
    friendChallenges: true,
    diligence: true,
    push: false,
    GLOBAL_MAX_TURNS_PER_DAY: 1000,
    GLOBAL_MAX_LLM_TOKENS_PER_DAY: 500000,
    GLOBAL_MAX_STT_SECONDS_PER_DAY: 3600,
    GLOBAL_MAX_VISION_PER_DAY: 500,
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: 1800,
    LIVE_MAX_CALL_SECONDS: 300,
    LIVE_MAX_SECONDS_PER_DAY: 0,
    ...over.ceilings
  };
  const overrides: AdminSettings['overrides'] = { ...over.overrides };
  const effective: AdminSettings['effective'] = {
    chat: ceilings.chat && overrides.chat !== false,
    liveCall: ceilings.liveCall && overrides.liveCall !== false,
    privateEvents: ceilings.privateEvents && overrides.privateEvents !== false,
    friendChallenges: ceilings.friendChallenges && overrides.friendChallenges !== false,
    diligence: ceilings.diligence && overrides.diligence !== false,
    push: ceilings.push && overrides.push !== false,
    GLOBAL_MAX_TURNS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_TURNS_PER_DAY, overrides.GLOBAL_MAX_TURNS_PER_DAY ?? ceilings.GLOBAL_MAX_TURNS_PER_DAY),
    GLOBAL_MAX_LLM_TOKENS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_LLM_TOKENS_PER_DAY, overrides.GLOBAL_MAX_LLM_TOKENS_PER_DAY ?? ceilings.GLOBAL_MAX_LLM_TOKENS_PER_DAY),
    GLOBAL_MAX_STT_SECONDS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_STT_SECONDS_PER_DAY, overrides.GLOBAL_MAX_STT_SECONDS_PER_DAY ?? ceilings.GLOBAL_MAX_STT_SECONDS_PER_DAY),
    GLOBAL_MAX_VISION_PER_DAY: Math.min(ceilings.GLOBAL_MAX_VISION_PER_DAY, overrides.GLOBAL_MAX_VISION_PER_DAY ?? ceilings.GLOBAL_MAX_VISION_PER_DAY),
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_LIVE_SECONDS_PER_DAY, overrides.GLOBAL_MAX_LIVE_SECONDS_PER_DAY ?? ceilings.GLOBAL_MAX_LIVE_SECONDS_PER_DAY),
    LIVE_MAX_CALL_SECONDS: Math.min(ceilings.LIVE_MAX_CALL_SECONDS, overrides.LIVE_MAX_CALL_SECONDS ?? ceilings.LIVE_MAX_CALL_SECONDS),
    LIVE_MAX_SECONDS_PER_DAY: Math.min(ceilings.LIVE_MAX_SECONDS_PER_DAY, overrides.LIVE_MAX_SECONDS_PER_DAY ?? ceilings.LIVE_MAX_SECONDS_PER_DAY),
    ...over.effective
  };
  return { ceilings, effective, overrides };
};

function Toggle() {
  const { toggle } = useI18n();
  return <button type="button" onClick={toggle}>đổi</button>;
}

function renderPage(settings: ReturnType<typeof vi.fn>, updateSettings = vi.fn()) {
  const client = { settings, updateSettings } as unknown as AdminClient;
  render(
    <I18nProvider initial="vi">
      <Toggle />
      <SettingsPage client={client} />
    </I18nProvider>
  );
  return { settings, updateSettings };
}

describe('SettingsPage', () => {
  it('hiện trạng thái đang tải, khóa công tắc máy chủ chưa bật và hiện giá trị tối đa ở ô hạn mức', async () => {
    let resolve!: (v: AdminSettings) => void;
    const settings = vi.fn(() => new Promise<AdminSettings>((r) => (resolve = r)));
    renderPage(settings);

    expect(screen.getByRole('status').textContent).toContain('Đang tải');
    resolve(base());

    await screen.findByRole('heading', { name: 'Bật/tắt và giới hạn' });

    const chat = screen.getByRole('switch', { name: 'Trò chuyện' }) as HTMLInputElement;
    expect(chat.checked).toBe(true);
    expect(chat.disabled).toBe(false);

    const events = screen.getByRole('switch', { name: 'Sự kiện nhóm' }) as HTMLInputElement;
    expect(events.checked).toBe(false);
    expect(events.disabled).toBe(true);

    const push = screen.getByRole('switch', { name: 'Thông báo đẩy' }) as HTMLInputElement;
    expect(push.disabled).toBe(true);
    expect(screen.getAllByText('Máy chủ chưa bật tính năng này')).toHaveLength(2);
    expect(screen.getAllByText(/công tắc đang bị khóa/)).toHaveLength(2);

    const turns = screen.getByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)') as HTMLInputElement;
    expect(turns.value).toBe('');
    expect(turns.disabled).toBe(false);
    expect(screen.getByText(/Tối đa của máy chủ: 1\.000/)).toBeTruthy();

    const perLearnerLive = screen.getByLabelText('Số giây gọi AI mỗi ngày cho mỗi người học') as HTMLInputElement;
    expect(perLearnerLive.disabled).toBe(true);
    expect(screen.getByText('Mặc định của máy chủ là 0 nên chưa thể đặt mức thấp hơn.')).toBeTruthy();
  });

  it('xác nhận liệt kê đúng thay đổi và chỉ gửi các khóa thay đổi (false để tạm tắt, null để dùng mặc định)', async () => {
    const initial = base({ overrides: { liveCall: false, GLOBAL_MAX_VISION_PER_DAY: 200 } });
    const saved = base({ overrides: { chat: false, GLOBAL_MAX_TURNS_PER_DAY: 400 } });
    const settings = vi.fn(async () => initial);
    const updateSettings = vi.fn(async () => saved);
    renderPage(settings, updateSettings);

    await screen.findByRole('heading', { name: 'Bật/tắt và giới hạn' });

    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // Tạm tắt chat, bật lại liveCall (đang override false -> null), đặt turns = 400, xóa vision (200 -> null)
    fireEvent.click(screen.getByRole('switch', { name: 'Trò chuyện' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Cuộc gọi trực tiếp' }));
    fireEvent.change(screen.getByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)'), { target: { value: '400' } });
    fireEvent.change(screen.getByLabelText('Số lượt nhận diện hình ảnh mỗi ngày (toàn app)'), { target: { value: '' } });

    expect(screen.getAllByText(/Tạm tắt theo Trò chuyện/)).toHaveLength(2);
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(saveBtn);
    const dialog = screen.getByRole('dialog', { name: 'Xác nhận thay đổi?' });
    expect(within(dialog).getByText('Trò chuyện')).toBeTruthy();
    expect(within(dialog).getByText('Cuộc gọi trực tiếp')).toBeTruthy();
    expect(within(dialog).getByText('Số lượt trò chuyện AI mỗi ngày (toàn app)')).toBeTruthy();
    expect(within(dialog).getByText('Số lượt nhận diện hình ảnh mỗi ngày (toàn app)')).toBeTruthy();
    expect(within(dialog).getByText(/Tạm tắt Trò chuyện sẽ đồng thời tạm tắt/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận lưu' }));
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({
      chat: false,
      liveCall: null,
      GLOBAL_MAX_TURNS_PER_DAY: 400,
      GLOBAL_MAX_VISION_PER_DAY: null
    }));
    expect(await screen.findByText('Đã lưu thay đổi.')).toBeTruthy();
  });

  it('kiểm lỗi ô hạn mức: chặn số >= tối đa, số âm và chữ không hợp lệ', async () => {
    const settings = vi.fn(async () => base());
    const updateSettings = vi.fn();
    renderPage(settings, updateSettings);

    const turns = await screen.findByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)');
    fireEvent.change(turns, { target: { value: '1000' } });
    expect(screen.getByText(/Hãy nhập số nhỏ hơn 1\.000/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(turns, { target: { value: '-5' } });
    expect(screen.getByText(/Hãy nhập số nguyên không âm/)).toBeTruthy();

    fireEvent.change(turns, { target: { value: '12.5' } });
    expect(screen.getByText(/Hãy nhập số nguyên không âm/)).toBeTruthy();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('lỗi khi lưu: giữ nguyên giá trị đang nhập và hiện thông báo lỗi', async () => {
    const settings = vi.fn(async () => base());
    const updateSettings = vi.fn().mockRejectedValueOnce(new AdminRequestError('offline', 'network'));
    renderPage(settings, updateSettings);

    const turns = (await screen.findByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)')) as HTMLInputElement;
    const chat = screen.getByRole('switch', { name: 'Trò chuyện' }) as HTMLInputElement;
    fireEvent.click(chat);
    fireEvent.change(turns, { target: { value: '250' } });

    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận lưu' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Không kết nối được máy chủ');
    expect(chat.checked).toBe(false);
    expect(turns.value).toBe('250');
  });

  it('lỗi tải ban đầu: hiện nút Thử lại và tải lại thành công; đổi ngôn ngữ không gọi lại API', async () => {
    const settings = vi.fn()
      .mockRejectedValueOnce(new AdminRequestError('offline', 'network'))
      .mockResolvedValueOnce(base());
    renderPage(settings);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Không kết nối được máy chủ');
    fireEvent.click(within(alert).getByRole('button', { name: 'Thử lại' }));

    await screen.findByRole('switch', { name: 'Trò chuyện' });
    expect(settings).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    await screen.findByRole('heading', { name: 'Features & limits' });
    expect(screen.getByRole('switch', { name: 'Chat' })).toBeTruthy();
    expect(screen.getAllByText('Not enabled on server')).toHaveLength(2);
    expect(settings).toHaveBeenCalledTimes(2);
  });
});
