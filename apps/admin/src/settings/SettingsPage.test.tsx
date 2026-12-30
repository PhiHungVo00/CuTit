import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import { AdminSettingsSchema, AdminSettingsUpdateSchema, type AdminSettings } from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { SettingsPage } from './SettingsPage.js';

afterEach(cleanup);

const defaultAppFile = (): AdminSettings['appVersions']['file'] => ({
  web: { latestBuild: 10, latestVersion: '1.2.0', minBuild: 2, notes: { vi: 'Ghi chú gốc', en: 'Original note' } },
  play: { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, notes: null },
  apk: { latestBuild: 5, latestVersion: '1.0.5', minBuild: 1, notes: null }
});

const base = (over: Partial<AdminSettings> = {}): AdminSettings => {
  const ceilings: AdminSettings['ceilings'] = {
    chat: true,
    liveCall: true,
    privateEvents: false,
    friendChallenges: true,
    diligence: true,
    push: false,
    tutor: true,
    stt: true,
    tts: false,
    vision: true,
    aiImport: false,
    privateEventSharing: false,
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
    tutor: ceilings.tutor && overrides.tutor !== false,
    stt: ceilings.stt && overrides.stt !== false,
    tts: ceilings.tts && overrides.tts !== false,
    vision: ceilings.vision && overrides.vision !== false,
    aiImport: ceilings.aiImport && overrides.aiImport !== false,
    privateEventSharing: ceilings.privateEventSharing && overrides.privateEventSharing !== false,
    GLOBAL_MAX_TURNS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_TURNS_PER_DAY, overrides.GLOBAL_MAX_TURNS_PER_DAY ?? ceilings.GLOBAL_MAX_TURNS_PER_DAY),
    GLOBAL_MAX_LLM_TOKENS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_LLM_TOKENS_PER_DAY, overrides.GLOBAL_MAX_LLM_TOKENS_PER_DAY ?? ceilings.GLOBAL_MAX_LLM_TOKENS_PER_DAY),
    GLOBAL_MAX_STT_SECONDS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_STT_SECONDS_PER_DAY, overrides.GLOBAL_MAX_STT_SECONDS_PER_DAY ?? ceilings.GLOBAL_MAX_STT_SECONDS_PER_DAY),
    GLOBAL_MAX_VISION_PER_DAY: Math.min(ceilings.GLOBAL_MAX_VISION_PER_DAY, overrides.GLOBAL_MAX_VISION_PER_DAY ?? ceilings.GLOBAL_MAX_VISION_PER_DAY),
    GLOBAL_MAX_LIVE_SECONDS_PER_DAY: Math.min(ceilings.GLOBAL_MAX_LIVE_SECONDS_PER_DAY, overrides.GLOBAL_MAX_LIVE_SECONDS_PER_DAY ?? ceilings.GLOBAL_MAX_LIVE_SECONDS_PER_DAY),
    LIVE_MAX_CALL_SECONDS: Math.min(ceilings.LIVE_MAX_CALL_SECONDS, overrides.LIVE_MAX_CALL_SECONDS ?? ceilings.LIVE_MAX_CALL_SECONDS),
    LIVE_MAX_SECONDS_PER_DAY: Math.min(ceilings.LIVE_MAX_SECONDS_PER_DAY, overrides.LIVE_MAX_SECONDS_PER_DAY ?? ceilings.LIVE_MAX_SECONDS_PER_DAY),
    ...over.effective
  };
  const file = over.appVersions?.file ?? defaultAppFile();
  const vOver = over.appVersions?.overrides ?? {};
  const effCh = (ch: 'web' | 'play' | 'apk') => ({
    ...file[ch],
    minBuild: vOver[ch]?.minBuild === undefined ? file[ch].minBuild : Math.min(file[ch].latestBuild, Math.max(file[ch].minBuild, vOver[ch]!.minBuild!)),
    notes: vOver[ch]?.notes ?? file[ch].notes
  });
  const appVersions: AdminSettings['appVersions'] = over.appVersions ?? {
    file,
    effective: { web: effCh('web'), play: effCh('play'), apk: effCh('apk') },
    overrides: vOver
  };
  return { ceilings, effective, overrides, appVersions, providers: over.providers };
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
  it('đọc phản hồi Gateway cũ và ẩn các mục Gateway chưa hỗ trợ', async () => {
    const oldResponse = AdminSettingsSchema.parse(base());
    renderPage(vi.fn().mockResolvedValue(oldResponse));
    expect(await screen.findByRole('switch', { name: 'Trò chuyện' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Gọi bạn bè' })).toBeNull();
    expect(screen.queryByLabelText('Hệ số hạn mức tài khoản khách')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Video trong cuộc gọi Cu Tít' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Gọi thoại bạn bè' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Gọi video bạn bè' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Camera học từ vựng' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Ảnh gửi trong chat Cu Tít' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Nhiệm vụ hôm nay' })).toBeNull();
    expect(screen.queryByLabelText('Trần mềm thành viên mỗi nhóm học')).toBeNull();
    expect(screen.queryByLabelText('Tỉ lệ thư dành riêng cho đặt lại mật khẩu')).toBeNull();
  });

  it('hiển thị và lưu công tắc nhiệm vụ độc lập với chat, bật lại bằng null', async () => {
    const old = base();
    const on = base({ ceilings: { ...old.ceilings, chat: false, dailyQuest: true }, effective: { ...old.effective, chat: false, dailyQuest: true } });
    const off = { ...on, effective: { ...on.effective, dailyQuest: false }, overrides: { dailyQuest: false as const } };
    const update = vi.fn().mockResolvedValueOnce(off).mockResolvedValueOnce(on);
    renderPage(vi.fn().mockResolvedValue(on), update);
    const toggle = await screen.findByRole('switch', { name: 'Nhiệm vụ hôm nay' }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(false);
    fireEvent.click(toggle);
    fireEvent.submit(toggle.closest('form')!);
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(update).toHaveBeenNthCalledWith(1, { dailyQuest: false }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const disabled = screen.getByRole('switch', { name: 'Nhiệm vụ hôm nay' }) as HTMLInputElement;
    expect(disabled.checked).toBe(false);
    expect(disabled.disabled).toBe(false);
    fireEvent.click(disabled);
    fireEvent.submit(disabled.closest('form')!);
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(update).toHaveBeenNthCalledWith(2, { dailyQuest: null }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    expect((await screen.findByRole('switch', { name: 'Daily quests' }) as HTMLInputElement).checked).toBe(true);
  });

  it('báo máy chủ chưa hỗ trợ khi Gateway cũ trả 404', async () => {
    renderPage(vi.fn().mockRejectedValueOnce(new AdminRequestError('not-found', 'not found')));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Máy chủ chưa hỗ trợ cài đặt này.');
  });

  it('kiểm ràng buộc các công tắc tách riêng và trần vận hành mới (số nguyên dương, tỉ lệ mail)', async () => {
    const old = base();
    const data = base({
      ceilings: {
        ...old.ceilings,
        liveVideo: true,
        friendCalls: true,
        friendVoiceCalls: true,
        friendVideoCalls: true,
        visionCamera: true,
        visionChatImage: true,
        GROUP_SOFT_CAP: 100,
        MAIL_RESET_RESERVE_RATIO: 0.2,
        AUTH_RATE_LIMIT_PER_MINUTE: 20
      }
    });
    const update = vi.fn().mockResolvedValue(data);
    renderPage(vi.fn().mockResolvedValue(data), update);

    fireEvent.click(await screen.findByRole('switch', { name: 'Cuộc gọi trực tiếp' }));
    expect(screen.getByText(/Tạm tắt theo Cuộc gọi trực tiếp/)).toBeTruthy();

    fireEvent.click(screen.getByRole('switch', { name: 'Nhận diện hình ảnh (Vision)' }));
    expect(screen.getAllByText(/Tạm tắt theo Nhận diện hình ảnh/)).toHaveLength(2);

    fireEvent.click(screen.getByRole('switch', { name: 'Gọi thoại bạn bè' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Gọi video bạn bè' }));
    expect(screen.getByText(/Đang tắt cả gọi thoại và gọi video/)).toBeTruthy();

    const groupCap = screen.getByLabelText('Trần mềm thành viên mỗi nhóm học');
    const ratioField = screen.getByLabelText('Tỉ lệ thư dành riêng cho đặt lại mật khẩu');
    const authLimit = screen.getByLabelText('Yêu cầu đăng nhập/đăng ký mỗi IP/phút');

    fireEvent.change(groupCap, { target: { value: '0' } });
    expect(screen.getByText(/số nguyên dương \(tối thiểu 1\)/)).toBeTruthy();
    fireEvent.change(groupCap, { target: { value: '50' } });

    fireEvent.change(ratioField, { target: { value: '0,95' } });
    expect(screen.getByText('Nhập một tỉ lệ từ 0 đến 0,9.')).toBeTruthy();
    fireEvent.change(ratioField, { target: { value: '0,1' } });

    fireEvent.change(authLimit, { target: { value: '5' } });
    expect(screen.getByText(/từ 10 trở lên/)).toBeTruthy();
    fireEvent.change(authLimit, { target: { value: '10' } });

    fireEvent.submit(groupCap.closest('form')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(update).toHaveBeenCalledWith({
      liveCall: false,
      vision: false,
      friendVoiceCalls: false,
      friendVideoCalls: false,
      GROUP_SOFT_CAP: 50,
      MAIL_RESET_RESERVE_RATIO: 0.1,
      AUTH_RATE_LIMIT_PER_MINUTE: 10
    }));
  });

  it('cho hạ hệ số khách theo dấu phẩy và hiển thị trạng thái nhà cung cấp chỉ đọc', async () => {
    const old = base();
    const data = base({
      ceilings: { ...old.ceilings, GUEST_QUOTA_FACTOR: 0.5 },
      providers: { mailConfigured: true, googleConfigured: false }
    });
    const update = vi.fn().mockResolvedValue(data);
    renderPage(vi.fn().mockResolvedValue(data), update);
    const field = await screen.findByLabelText('Hệ số hạn mức tài khoản khách');
    expect(screen.getByText('Đã cấu hình')).toBeTruthy();
    expect(screen.getByText('Chưa cấu hình')).toBeTruthy();
    fireEvent.change(field, { target: { value: '0,25' } });
    fireEvent.submit(field.closest('form')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(update).toHaveBeenCalledWith({ GUEST_QUOTA_FACTOR: 0.25 }));
  });

  it('shows independent actual configured capabilities and unknown older fields, without editable provider settings', async () => {
    const data = AdminSettingsSchema.parse(base({ providers: {
      mailConfigured: true, googleConfigured: false, tutorConfigured: false,
      visionConfigured: true, sttConfigured: false, sttConsent4Configured: true,
      learnerTtsConfigured: false, contentTtsConfigured: true,
      liveConfigured: false, pushConfigured: false, turnConfigured: true
      // AI import absent from an older response and not assumed false.
    } }));
    const { updateSettings } = renderPage(vi.fn().mockResolvedValue(data));
    const provider = await screen.findByRole('region', { name: 'Cấu hình nhà cung cấp' });
    const status = (name: string, expected: string) => {
      const row = within(provider).getByText(name).closest('li')!;
      expect(within(row).getByText(expected)).toBeTruthy();
      expect(within(row).queryByRole('switch')).toBeNull();
    };
    status('Gia sư AI — văn bản', 'Chưa cấu hình');
    status('Chép lời (STT)', 'Chưa cấu hình');
    status('Chuỗi STT riêng cho đồng ý v4', 'Đã cấu hình');
    status('Tạo âm thanh mới cho người học', 'Chưa cấu hình');
    status('Tạo âm thanh khi soạn nội dung', 'Đã cấu hình');
    status('Giao thông báo đẩy Android', 'Chưa cấu hình');
    status('Máy chuyển tiếp cuộc gọi (TURN)', 'Đã cấu hình');
    status('Nhập nội dung qua AI', 'Máy chủ chưa báo');
    expect(within(provider).getByText(/không kiểm kết nối, hạn mức/)).toBeTruthy();
    // The existing feature permit is separate from whether a provider is configured.
    expect((screen.getByRole('switch', { name: 'Gia sư AI' }) as HTMLInputElement).checked).toBe(true);
    expect(updateSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    expect(await screen.findByRole('region', { name: 'Provider configuration' })).toBeTruthy();
    expect(screen.getByText('Dedicated consent-v4 STT chain')).toBeTruthy();
    expect(screen.getByText('Not reported by this server')).toBeTruthy();
  });

  it('reports every provider as unknown on a legacy Gateway that did not send status metadata', async () => {
    renderPage(vi.fn().mockResolvedValue(AdminSettingsSchema.parse(base())));
    const provider = await screen.findByRole('region', { name: 'Cấu hình nhà cung cấp' });
    expect(within(provider).getAllByText('Máy chủ chưa báo')).toHaveLength(12);
    expect(within(provider).queryByText('Chưa cấu hình')).toBeNull();
    expect(within(provider).queryByText('Đã cấu hình')).toBeNull();
  });

  it('bỏ khóa ghi đè chưa biết khi đọc và từ chối khóa lạ, bật vượt env hoặc trần gọi dưới 2 khi ghi', () => {
    expect(AdminSettingsSchema.shape.overrides.parse({ liveCall: false, future: false })).toEqual({ liveCall: false });
    for (const body of [{ liveCall: false, future: false }, { googleSignIn: true }, { CALL_MAX_PARTICIPANTS: 1 }]) {
      expect(AdminSettingsUpdateSchema.safeParse(body).success).toBe(false);
    }
  });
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

    const tutor = screen.getByRole('switch', { name: 'Gia sư AI' }) as HTMLInputElement;
    expect(tutor.checked).toBe(true);
    expect(tutor.disabled).toBe(false);

    const stt = screen.getByRole('switch', { name: 'Nhận diện giọng nói (STT)' }) as HTMLInputElement;
    expect(stt.checked).toBe(true);
    expect(stt.disabled).toBe(false);

    const vision = screen.getByRole('switch', { name: 'Nhận diện hình ảnh (Vision)' }) as HTMLInputElement;
    expect(vision.checked).toBe(true);
    expect(vision.disabled).toBe(false);

    const events = screen.getByRole('switch', { name: 'Sự kiện nhóm' }) as HTMLInputElement;
    expect(events.checked).toBe(false);
    expect(events.disabled).toBe(true);

    const push = screen.getByRole('switch', { name: 'Thông báo đẩy' }) as HTMLInputElement;
    expect(push.disabled).toBe(true);
    expect(screen.getAllByText('Máy chủ chưa bật tính năng này')).toHaveLength(5);
    expect(screen.getAllByText(/công tắc đang bị khóa/)).toHaveLength(5);
    expect(screen.getByText(/Thư mã OTP không thể tắt ở đây/)).toBeTruthy();

    const turns = screen.getByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)') as HTMLInputElement;
    expect(turns.value).toBe('');
    expect(turns.disabled).toBe(false);
    expect(screen.getByText(/Tối đa của máy chủ: 1\.000/)).toBeTruthy();

    const perLearnerLive = screen.getByLabelText('Số giây gọi AI mỗi ngày cho mỗi người học') as HTMLInputElement;
    expect(perLearnerLive.disabled).toBe(true);
    expect(screen.getByText('Mặc định của máy chủ là 0 nên chưa thể đặt mức thấp hơn.')).toBeTruthy();

    // Kênh play chưa có bản mới hơn (0/0) => khóa ô minBuild
    const playMin = screen.getByLabelText('Build tối thiểu (Google Play)') as HTMLInputElement;
    expect(playMin.disabled).toBe(true);
    expect(screen.getByText('Chưa có bản mới hơn trong tệp phát hành nên chưa thể nâng build tối thiểu.')).toBeTruthy();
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

  it('ép cập nhật app: kiểm khoảng minBuild, bắt nhập đủ ghi chú vi/en, cảnh báo trước khi xác nhận và cho xóa ghi chú về mặc định', async () => {
    const initial = base({
      appVersions: {
        file: defaultAppFile(),
        effective: {
          web: { latestBuild: 10, latestVersion: '1.2.0', minBuild: 2, notes: { vi: 'Ghi chú gốc', en: 'Original note' } },
          play: { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, notes: null },
          apk: { latestBuild: 5, latestVersion: '1.0.5', minBuild: 1, notes: { vi: 'Cũ', en: 'Old' } }
        },
        overrides: { apk: { notes: { vi: 'Cũ', en: 'Old' } } }
      }
    });
    const settings = vi.fn(async () => initial);
    const updateSettings = vi.fn(async () => initial);
    renderPage(settings, updateSettings);

    const webMin = await screen.findByLabelText('Build tối thiểu (Web)');
    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement;

    // Ngoài khoảng [2, 10]
    fireEvent.change(webMin, { target: { value: '1' } });
    expect(screen.getByText(/trong khoảng từ 2 đến 10/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(webMin, { target: { value: '11' } });
    expect(screen.getByText(/trong khoảng từ 2 đến 10/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    // Hợp lệ + cảnh báo ép ngay
    fireEvent.change(webMin, { target: { value: '6' } });
    expect(screen.getByText(/Sẽ ép cập nhật ngay lập tức/)).toBeTruthy();

    // Chỉ nhập ghi chú tiếng Việt -> báo lỗi cần cả hai ngôn ngữ
    const webVi = screen.getByLabelText('Ghi chú tiếng Việt (Web)');
    const webEn = screen.getByLabelText('Ghi chú tiếng Anh (Web)');
    fireEvent.change(webVi, { target: { value: 'Cập nhật gấp' } });
    expect(screen.getByText(/Hãy nhập cả ghi chú tiếng Việt và tiếng Anh/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(webEn, { target: { value: 'Update now' } });
    expect(saveBtn.disabled).toBe(false);

    // Xóa ghi chú APK về mặc định
    const apkGroup = screen.getByRole('group', { name: 'APK' });
    fireEvent.click(within(apkGroup).getByRole('button', { name: 'Dùng ghi chú mặc định' }));

    fireEvent.click(saveBtn);
    const dialog = screen.getByRole('dialog', { name: 'Xác nhận thay đổi?' });
    expect(within(dialog).getByRole('note').textContent).toContain('Cảnh báo ép cập nhật');
    expect(within(dialog).getByRole('note').textContent).toContain('Web');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận lưu' }));
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({
      appVersions: {
        web: { minBuild: 6, notes: { vi: 'Cập nhật gấp', en: 'Update now' } },
        apk: { notes: null }
      }
    }));
  });

  it('tạm tắt sự kiện nhóm làm hiện chú thích tạm tắt theo sự kiện nhóm cho chia sẻ bảng điểm', async () => {
    const settings = vi.fn(async () => base({ ceilings: { ...base().ceilings, privateEvents: true, privateEventSharing: true } }));
    renderPage(settings);

    const events = await screen.findByRole('switch', { name: 'Sự kiện nhóm' });
    fireEvent.click(events);
    expect(screen.getByText(/Tạm tắt theo Sự kiện nhóm/)).toBeTruthy();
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
    expect(screen.getByRole('switch', { name: 'AI tutor' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Force app update' })).toBeTruthy();
    expect(screen.getAllByText('Not enabled on server')).toHaveLength(5);
    expect(settings).toHaveBeenCalledTimes(2);
  });

  it('thông báo bảo trì: kiểm bắt buộc đủ vi/en/thời gian, chặn endsAt <= startsAt, lưu và xóa về mặc định', async () => {
    const startLocal = '2026-12-27T10:00';
    const endLocal = '2026-12-27T12:00';
    const expectedStart = new Date(startLocal).toISOString();
    const expectedEnd = new Date(endLocal).toISOString();
    const saved = base({
      overrides: {
        maintenance: {
          enabled: true,
          vi: 'Bảo trì hệ thống',
          en: 'Scheduled maintenance',
          startsAt: expectedStart,
          endsAt: expectedEnd
        }
      }
    });
    const settings = vi.fn(async () => base());
    const updateSettings = vi.fn(async () => saved);
    renderPage(settings, updateSettings);

    const toggle = (await screen.findByRole('switch', { name: 'Bật thông báo bảo trì' })) as HTMLInputElement;
    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement;
    const viBox = screen.getByLabelText('Nội dung tiếng Việt');
    const enBox = screen.getByLabelText('Nội dung tiếng Anh');
    const startBox = screen.getByLabelText('Bắt đầu');
    const endBox = screen.getByLabelText('Kết thúc');

    fireEvent.click(toggle);
    expect(screen.getByText(/Hãy nhập đủ nội dung tiếng Việt, tiếng Anh/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(viBox, { target: { value: 'Bảo trì hệ thống' } });
    fireEvent.change(enBox, { target: { value: 'Scheduled maintenance' } });
    fireEvent.change(startBox, { target: { value: endLocal } });
    fireEvent.change(endBox, { target: { value: startLocal } });
    expect(screen.getByText('Thời điểm kết thúc phải sau thời điểm bắt đầu.')).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(startBox, { target: { value: startLocal } });
    fireEvent.change(endBox, { target: { value: endLocal } });
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(saveBtn);
    const dialog = screen.getByRole('dialog', { name: 'Xác nhận thay đổi?' });
    expect(within(dialog).getByText('Thông báo bảo trì')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận lưu' }));

    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({
      maintenance: {
        enabled: true,
        vi: 'Bảo trì hệ thống',
        en: 'Scheduled maintenance',
        startsAt: expectedStart,
        endsAt: expectedEnd
      }
    }));

    // Xóa thông báo bảo trì -> gửi maintenance: null
    updateSettings.mockResolvedValueOnce(base());
    fireEvent.click(screen.getByRole('button', { name: 'Xóa thông báo bảo trì' }));
    fireEvent.click(saveBtn);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận lưu' }));
    await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith({ maintenance: null }));
  });
});
