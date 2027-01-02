import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import {
  ADMIN_RUNTIME_LIMIT_FLOORS,
  AdminFeatureKeySchema,
  AdminRuntimeLimitKeySchema,
  AdminSettingsSchema,
  AdminSettingsUpdateSchema,
  CHAT_LIMITS,
  type AdminSettings
} from '@vietlearning/contracts/api';
import { I18nProvider, useI18n } from '../i18n.js';
import { FEATURE_TABS } from './groups.js';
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

const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

describe('SettingsPage', () => {
  it('4 thẻ lọc chứa đủ mọi khóa công tắc và hạn mức, không trùng lặp hay bỏ sót', () => {
    const features: string[] = [];
    const limits: string[] = [];
    for (const tab of FEATURE_TABS) {
      for (const group of tab.groups) {
        if (group.parent) features.push(group.parent);
        features.push(...group.children);
        limits.push(...group.limits);
      }
    }
    expect(new Set(features).size).toBe(features.length);
    expect(new Set(limits).size).toBe(limits.length);
    expect([...features].sort()).toEqual([...AdminFeatureKeySchema.options].sort());
    expect([...limits].sort()).toEqual([...AdminRuntimeLimitKeySchema.options].sort());
  });

  it('hiện nhãn vi/en và lưu hạn mức 2F cho mỗi người học', async () => {
    const original = base();
    const settings = {
      ...original,
      ceilings: { ...original.ceilings, MAX_VISION_PER_DAY: 200 },
      effective: { ...original.effective, MAX_VISION_PER_DAY: 200 }
    };
    const update = vi.fn(async () => ({
      ...settings,
      effective: { ...settings.effective, MAX_VISION_PER_DAY: 100 },
      overrides: { MAX_VISION_PER_DAY: 100 }
    }));
    renderPage(vi.fn(async () => settings), update);
    const vision = await screen.findByLabelText('Lượt nhận diện ảnh mỗi người/ngày');
    fireEvent.change(vision, { target: { value: '100' } });
    fireEvent.click(screen.getByText('đổi'));
    expect((screen.getByLabelText('Vision requests per learner/day') as HTMLInputElement).value).toBe('100');
    fireEvent.click(screen.getByText('đổi'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu 1 thay đổi' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận lưu' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ MAX_VISION_PER_DAY: 100 }));
  });

  it('đọc phản hồi Gateway cũ và ẩn các mục Gateway chưa hỗ trợ (kể cả passwordRegistration)', async () => {
    const oldResponse = AdminSettingsSchema.parse(base());
    renderPage(vi.fn().mockResolvedValue(oldResponse));
    await screen.findByRole('tab', { name: 'AI' });
    openTab('Bạn bè & chat');
    expect(screen.getByRole('switch', { name: 'Trò chuyện' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Gọi bạn bè' })).toBeNull();
    openTab('AI');
    expect(screen.queryByLabelText('Hệ số hạn mức tài khoản khách')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Camera học từ vựng' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Ảnh gửi trong chat Cu Tít' })).toBeNull();
    openTab('Gọi');
    expect(screen.queryByRole('switch', { name: 'Video trong cuộc gọi Cu Tít' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Gọi thoại bạn bè' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Gọi video bạn bè' })).toBeNull();
    openTab('Tài khoản, thư & thông báo');
    expect(screen.queryByRole('switch', { name: 'Cho đăng ký tài khoản mật khẩu mới' })).toBeNull();
    expect(screen.queryByLabelText('Tỉ lệ thư dành riêng cho đặt lại mật khẩu')).toBeNull();
  });

  it('báo máy chủ chưa hỗ trợ khi Gateway cũ trả 404', async () => {
    renderPage(vi.fn().mockRejectedValueOnce(new AdminRequestError('not-found', 'not found')));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Máy chủ chưa hỗ trợ cài đặt này.');
  });

  it('báo tạm dừng đúng cho công tắc con khi tắt Gia sư AI, Thông báo đẩy hoặc Gọi bạn bè', async () => {
    const old = base();
    const data = base({
      ceilings: {
        ...old.ceilings,
        tutorCards: true,
        tutorQuiz: true,
        tutorQuickReplies: true,
        push: true,
        messagePush: true,
        callPush: true,
        broadcastPush: true,
        friendCalls: true,
        friendVoiceCalls: true,
        friendVideoCalls: true
      }
    });
    renderPage(vi.fn().mockResolvedValue(data));

    // Tắt tutor -> 3 công tắc con báo tạm tắt theo Gia sư AI
    fireEvent.click(await screen.findByRole('switch', { name: 'Gia sư AI' }));
    expect(screen.getAllByText(/Tạm tắt theo Gia sư AI/)).toHaveLength(3);
    expect(screen.getAllByText('Tạm dừng')).toHaveLength(3);

    // Tắt push -> 3 công tắc con báo tạm tắt theo Thông báo đẩy
    openTab('Tài khoản, thư & thông báo');
    fireEvent.click(screen.getByRole('switch', { name: 'Thông báo đẩy' }));
    expect(screen.getAllByText(/Tạm tắt theo Thông báo đẩy/)).toHaveLength(3);

    // Tắt tiếp friendCalls -> callPush báo tạm tắt theo cả hai
    openTab('Gọi');
    fireEvent.click(screen.getByRole('switch', { name: 'Gọi bạn bè' }));
    openTab('Tài khoản, thư & thông báo');
    expect(screen.getByText(/Tạm tắt theo Thông báo đẩy và Gọi bạn bè/)).toBeTruthy();

    // Bật lại push -> callPush vẫn tạm tắt theo Gọi bạn bè
    fireEvent.click(screen.getByRole('switch', { name: 'Thông báo đẩy' }));
    expect(screen.getByText(/Tạm tắt theo Gọi bạn bè/)).toBeTruthy();
  });

  it('kiểm ràng buộc các công tắc tách riêng, passwordRegistration và trần vận hành mới qua nhiều thẻ lọc', async () => {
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
        passwordRegistration: true,
        GROUP_SOFT_CAP: 100,
        MAIL_RESET_RESERVE_RATIO: 0.2,
        AUTH_RATE_LIMIT_PER_MINUTE: 20
      }
    });
    const update = vi.fn().mockResolvedValue(data);
    renderPage(vi.fn().mockResolvedValue(data), update);

    fireEvent.click(await screen.findByRole('switch', { name: 'Nhận diện hình ảnh' }));
    expect(screen.getAllByText(/Tạm tắt theo Nhận diện hình ảnh/)).toHaveLength(2);

    openTab('Gọi');
    fireEvent.click(screen.getByRole('switch', { name: 'Cuộc gọi trực tiếp' }));
    expect(screen.getByText(/Tạm tắt theo Cuộc gọi trực tiếp/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Gọi thoại bạn bè' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Gọi video bạn bè' }));
    expect(screen.getByText(/Đang tắt cả gọi thoại và gọi video/)).toBeTruthy();

    openTab('Bạn bè & chat');
    const groupCap = screen.getByLabelText('Trần mềm thành viên mỗi nhóm học');
    fireEvent.change(groupCap, { target: { value: '0' } });
    expect(screen.getByText(/số nguyên dương \(tối thiểu 1\)/)).toBeTruthy();
    fireEvent.change(groupCap, { target: { value: '50' } });

    openTab('Tài khoản, thư & thông báo');
    fireEvent.click(screen.getByRole('switch', { name: 'Cho đăng ký tài khoản mật khẩu mới' }));
    const ratioField = screen.getByLabelText('Tỉ lệ thư dành riêng cho đặt lại mật khẩu');
    const authLimit = screen.getByLabelText('Yêu cầu đăng nhập/đăng ký mỗi IP/phút');

    fireEvent.change(ratioField, { target: { value: '0,95' } });
    expect(screen.getByText('Nhập một tỉ lệ từ 0 đến 0,9.')).toBeTruthy();
    fireEvent.change(ratioField, { target: { value: '0,1' } });

    fireEvent.change(authLimit, { target: { value: '5' } });
    expect(screen.getByText(/từ 10 trở lên/)).toBeTruthy();
    fireEvent.change(authLimit, { target: { value: '10' } });

    const dirtySave = screen.getByRole('button', { name: 'Lưu 8 thay đổi' });
    fireEvent.click(dirtySave);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(update).toHaveBeenCalledWith({
      liveCall: false,
      vision: false,
      friendVoiceCalls: false,
      friendVideoCalls: false,
      passwordRegistration: false,
      GROUP_SOFT_CAP: 50,
      MAIL_RESET_RESERVE_RATIO: 0.1,
      AUTH_RATE_LIMIT_PER_MINUTE: 10
    }));
  });

  it('ô tìm kiếm không dấu tìm xuyên cả 4 thẻ lọc và tự mở công tắc bị máy chủ khóa', async () => {
    const old = base();
    const data = base({
      ceilings: {
        ...old.ceilings,
        passwordRegistration: true,
        friendSuggestions: true,
        tts: false
      }
    });
    renderPage(vi.fn().mockResolvedValue(data));
    const search = await screen.findByRole('searchbox', { name: 'Tìm tính năng hoặc hạn mức' });

    fireEvent.change(search, { target: { value: 'goi y ket ban' } });
    expect(screen.getByRole('switch', { name: 'Gợi ý kết bạn' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'doc van ban' } });
    expect(screen.getByRole('switch', { name: 'Đọc văn bản' })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'khong ton tai xyz' } });
    expect(screen.getByText('Không tìm thấy tính năng hoặc hạn mức phù hợp.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tìm kiếm' }));
    expect(screen.getByRole('switch', { name: 'Gia sư AI' })).toBeTruthy();
  });

  it('cho hạ hệ số khách theo dấu phẩy và hiển thị trạng thái dịch vụ chỉ đọc', async () => {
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
    expect(screen.getByRole('button', { name: 'Lưu 1 thay đổi' })).toBeTruthy();
    fireEvent.submit(field.closest('form')!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(update).toHaveBeenCalledWith({ GUEST_QUOTA_FACTOR: 0.25 }));
  });

  it('hiển thị đúng trạng thái dịch vụ đã cấu hình bằng lời thường và không cho chỉnh sửa', async () => {
    const data = AdminSettingsSchema.parse(base({ providers: {
      mailConfigured: true, googleConfigured: false, tutorConfigured: false,
      visionConfigured: true, sttConfigured: false, sttConsent4Configured: true,
      learnerTtsConfigured: false, contentTtsConfigured: true,
      liveConfigured: false, pushConfigured: false, turnConfigured: true
    } }));
    const { updateSettings } = renderPage(vi.fn().mockResolvedValue(data));
    const provider = await screen.findByRole('region', { name: 'Dịch vụ đã cấu hình' });
    const status = (name: string, expected: string) => {
      const row = within(provider).getByText(name).closest('li')!;
      expect(within(row).getByText(expected)).toBeTruthy();
      expect(within(row).queryByRole('switch')).toBeNull();
    };
    status('Gia sư AI — văn bản', 'Chưa cấu hình');
    status('Đăng nhập Google trên máy chủ', 'Chưa cấu hình');
    status('Chép lời nói thành chữ', 'Chưa cấu hình');
    status('Chép lời riêng cho đồng ý mới', 'Đã cấu hình');
    status('Tạo âm thanh mới cho người học', 'Chưa cấu hình');
    status('Tạo âm thanh khi soạn nội dung', 'Đã cấu hình');
    status('Giao thông báo đẩy Android', 'Chưa cấu hình');
    status('Máy chuyển tiếp cuộc gọi', 'Đã cấu hình');
    status('Nhập nội dung qua AI', 'Máy chủ chưa báo');
    expect(within(provider).getByText(/không kiểm kết nối, hạn mức/)).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Gia sư AI' }) as HTMLInputElement).checked).toBe(true);
    expect(updateSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    expect(await screen.findByRole('region', { name: 'Configured services' })).toBeTruthy();
    expect(screen.getByText('Dedicated transcription for updated consent')).toBeTruthy();
    expect(screen.getByText('Not reported by this server')).toBeTruthy();
  });

  it('báo mọi dịch vụ là chưa báo trên Gateway cũ không gửi metadata trạng thái', async () => {
    renderPage(vi.fn().mockResolvedValue(AdminSettingsSchema.parse(base())));
    const provider = await screen.findByRole('region', { name: 'Dịch vụ đã cấu hình' });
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

  it('bỏ CHAT_WAVEFORM_MAX/CHAT_IMAGE_MAX_EDGE và áp sàn hạn mức chat trong schema lẫn màn Cài đặt', async () => {
    expect(AdminRuntimeLimitKeySchema.options).not.toContain('CHAT_WAVEFORM_MAX');
    expect(AdminRuntimeLimitKeySchema.options).not.toContain('CHAT_IMAGE_MAX_EDGE');
    for (const removed of [{ CHAT_WAVEFORM_MAX: 32 }, { CHAT_IMAGE_MAX_EDGE: 640 }]) {
      expect(AdminSettingsUpdateSchema.safeParse(removed).success).toBe(false);
    }
    expect(ADMIN_RUNTIME_LIMIT_FLOORS.CHAT_REPORT_NOTE_MAX).toBe(CHAT_LIMITS.reportNoteMax);
    for (const belowFloor of [
      { CHAT_PAGE_MAX: 39 },
      { CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: 0 },
      { CHAT_REPORTS_PER_DAY: 0 },
      { CHAT_IMAGE_BYTES: CHAT_LIMITS.imageBytes - 1 },
      { CHAT_VOICE_BYTES: CHAT_LIMITS.voiceBytes - 1 },
      { CHAT_VOICE_MS: CHAT_LIMITS.voiceMs - 1 },
      { CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax - 1 }
    ]) {
      expect(AdminSettingsUpdateSchema.safeParse(belowFloor).success).toBe(false);
      expect(AdminSettingsSchema.shape.overrides.safeParse(belowFloor).success).toBe(false);
    }
    for (const atFloor of [
      { CHAT_PAGE_MAX: 40 },
      { CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: 1 },
      { CHAT_REPORTS_PER_DAY: 1 },
      { CHAT_IMAGE_BYTES: CHAT_LIMITS.imageBytes },
      { CHAT_VOICE_BYTES: CHAT_LIMITS.voiceBytes },
      { CHAT_VOICE_MS: CHAT_LIMITS.voiceMs },
      { CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax }
    ]) {
      expect(AdminSettingsUpdateSchema.safeParse(atFloor).success).toBe(true);
      expect(AdminSettingsSchema.shape.overrides.safeParse(atFloor).success).toBe(true);
    }

    const old = base();
    const data = base({
      ceilings: {
        ...old.ceilings,
        CHAT_PAGE_MAX: CHAT_LIMITS.pageMax,
        CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: CHAT_LIMITS.badHandleLookupsPerHour,
        CHAT_REPORTS_PER_DAY: CHAT_LIMITS.reportsPerDay,
        CHAT_IMAGE_BYTES: CHAT_LIMITS.imageBytes,
        CHAT_VOICE_BYTES: CHAT_LIMITS.voiceBytes,
        CHAT_VOICE_MS: CHAT_LIMITS.voiceMs,
        CHAT_REPORT_NOTE_MAX: CHAT_LIMITS.reportNoteMax
      }
    });
    renderPage(vi.fn().mockResolvedValue(data));
    await screen.findByRole('tab', { name: 'Bạn bè & chat' });
    openTab('Bạn bè & chat');

    expect(screen.queryByLabelText(/sóng âm/i)).toBeNull();
    expect(screen.queryByLabelText(/Cạnh ảnh chat/i)).toBeNull();

    const pageMax = screen.getByLabelText('Số mục mỗi trang trong chat');
    fireEvent.change(pageMax, { target: { value: '39' } });
    expect(screen.getByText(/từ 40 trở lên/)).toBeTruthy();
    fireEvent.change(pageMax, { target: { value: '40' } });
    expect(screen.queryByText(/từ 40 trở lên/)).toBeNull();

    const badLookups = screen.getByLabelText('Lượt tra tên bạn bè sai mỗi người/giờ');
    fireEvent.change(badLookups, { target: { value: '0' } });
    const reports = screen.getByLabelText('Báo cáo chat mỗi người/ngày');
    fireEvent.change(reports, { target: { value: '0' } });
    expect(screen.getAllByText(/số nguyên dương \(tối thiểu 1\)/)).toHaveLength(2);

    expect((screen.getByLabelText('Dung lượng mỗi ảnh chat (byte)') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('Dung lượng mỗi tin thoại (byte)') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('Thời lượng tin thoại (ms)') as HTMLInputElement).disabled).toBe(true);
    const reportNote = screen.getByLabelText('Ký tự trong ghi chú báo cáo') as HTMLInputElement;
    expect(reportNote.disabled).toBe(true);
    expect(within(reportNote.closest('li')!).getByText(`Cố định tối thiểu ${CHAT_LIMITS.reportNoteMax} theo mức mà ứng dụng đã cài có thể gửi.`)).toBeTruthy();
  });

  it('gom công tắc máy chủ chưa bật vào mục thu gọn ở cuối từng thẻ và khóa đúng ô hạn mức', async () => {
    let resolve!: (v: AdminSettings) => void;
    const settings = vi.fn(() => new Promise<AdminSettings>((r) => (resolve = r)));
    renderPage(settings);

    expect(screen.getByRole('status').textContent).toContain('Đang tải');
    resolve(base());

    await screen.findByRole('heading', { name: 'Bật/tắt và giới hạn' });

    const tutor = screen.getByRole('switch', { name: 'Gia sư AI' }) as HTMLInputElement;
    expect(tutor.checked).toBe(true);
    expect(tutor.disabled).toBe(false);
    expect(screen.getByRole('switch', { name: 'Nhận diện giọng nói' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Nhận diện hình ảnh' })).toBeTruthy();

    // AI tab có 2 công tắc khóa (tts, aiImport) thu gọn mặc định
    const aiLocked = document.querySelector('details.settings-locked-group')!;
    expect(aiLocked.hasAttribute('open')).toBe(false);
    expect(within(aiLocked as HTMLElement).getByText('Tính năng chưa bật trên máy chủ (2)')).toBeTruthy();
    fireEvent.click(aiLocked.querySelector('summary')!);
    expect((screen.getByRole('switch', { name: 'Đọc văn bản' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('switch', { name: 'Nhập liệu bằng AI' }) as HTMLInputElement).disabled).toBe(true);

    const turns = screen.getByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)') as HTMLInputElement;
    expect(turns.value).toBe('');
    expect(turns.disabled).toBe(false);
    expect(screen.getByText(/Tối đa của máy chủ: 1\.000/)).toBeTruthy();

    openTab('Bạn bè & chat');
    const chat = screen.getByRole('switch', { name: 'Trò chuyện' }) as HTMLInputElement;
    expect(chat.checked).toBe(true);
    expect(chat.disabled).toBe(false);
    const socialLocked = document.querySelector('details.settings-locked-group')!;
    expect(socialLocked.hasAttribute('open')).toBe(false);
    expect(within(socialLocked as HTMLElement).getByText('Tính năng chưa bật trên máy chủ (2)')).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Sự kiện nhóm' }) as HTMLInputElement).disabled).toBe(true);

    openTab('Gọi');
    const perLearnerLive = screen.getByLabelText('Số giây gọi AI mỗi ngày cho mỗi người học') as HTMLInputElement;
    expect(perLearnerLive.disabled).toBe(true);
    expect(screen.getByText('Mặc định của máy chủ là 0 nên chưa thể đặt mức thấp hơn.')).toBeTruthy();

    openTab('Tài khoản, thư & thông báo');
    expect(screen.getByText(/Thư mã xác thực một lần/)).toBeTruthy();
    const push = screen.getByRole('switch', { name: 'Thông báo đẩy' }) as HTMLInputElement;
    expect(push.disabled).toBe(true);

    // Kênh play chưa có bản mới hơn (0/0) => khóa ô minBuild
    const playMin = screen.getByLabelText('Bản tối thiểu (Google Play)') as HTMLInputElement;
    expect(playMin.disabled).toBe(true);
    expect(screen.getByText('Chưa có bản mới hơn trong tệp phát hành nên chưa thể nâng bản tối thiểu.')).toBeTruthy();
  });

  it('xác nhận liệt kê đúng thay đổi và chỉ gửi các khóa thay đổi (chuyển thẻ không mất nháp)', async () => {
    const initial = base({ overrides: { liveCall: false, GLOBAL_MAX_VISION_PER_DAY: 200 } });
    const saved = base({ overrides: { chat: false, GLOBAL_MAX_TURNS_PER_DAY: 400 } });
    const settings = vi.fn(async () => initial);
    const updateSettings = vi.fn(async () => saved);
    renderPage(settings, updateSettings);

    await screen.findByRole('heading', { name: 'Bật/tắt và giới hạn' });

    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // AI tab: đặt turns = 400, xóa vision (200 -> null)
    fireEvent.change(screen.getByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)'), { target: { value: '400' } });
    fireEvent.change(screen.getByLabelText('Số lượt nhận diện hình ảnh mỗi ngày (toàn app)'), { target: { value: '' } });

    // Bạn bè & chat tab: tạm tắt chat
    openTab('Bạn bè & chat');
    fireEvent.click(screen.getByRole('switch', { name: 'Trò chuyện' }));
    expect(screen.getAllByText(/Tạm tắt theo Trò chuyện/)).toHaveLength(2);

    // Gọi tab: bật lại liveCall (override false -> null)
    openTab('Gọi');
    fireEvent.click(screen.getByRole('switch', { name: 'Cuộc gọi trực tiếp' }));

    const dirtySaveBtn = screen.getByRole('button', { name: 'Lưu 4 thay đổi' }) as HTMLButtonElement;
    expect(dirtySaveBtn.disabled).toBe(false);

    fireEvent.click(dirtySaveBtn);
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

  it('ép cập nhật app: kiểm khoảng bản tối thiểu, bắt nhập đủ ghi chú vi/en, cảnh báo trước khi xác nhận và cho xóa ghi chú về mặc định', async () => {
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

    const webMin = await screen.findByLabelText('Bản tối thiểu (Web)');
    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement;

    fireEvent.change(webMin, { target: { value: '1' } });
    expect(screen.getByText(/trong khoảng từ 2 đến 10/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(webMin, { target: { value: '11' } });
    expect(screen.getByText(/trong khoảng từ 2 đến 10/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(webMin, { target: { value: '6' } });
    expect(screen.getByText(/Sẽ ép cập nhật ngay lập tức/)).toBeTruthy();

    const webVi = screen.getByLabelText('Ghi chú tiếng Việt (Web)');
    const webEn = screen.getByLabelText('Ghi chú tiếng Anh (Web)');
    fireEvent.change(webVi, { target: { value: 'Cập nhật gấp' } });
    expect(screen.getByText(/Hãy nhập cả ghi chú tiếng Việt và tiếng Anh/)).toBeTruthy();
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(webEn, { target: { value: 'Update now' } });
    const apkGroup = screen.getByRole('group', { name: 'APK' });
    fireEvent.click(within(apkGroup).getByRole('button', { name: 'Dùng ghi chú mặc định' }));

    const dirtySaveBtn = screen.getByRole('button', { name: 'Lưu 3 thay đổi' });
    fireEvent.click(dirtySaveBtn);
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

    await screen.findByRole('tab', { name: 'Bạn bè & chat' });
    openTab('Bạn bè & chat');
    fireEvent.click(screen.getByRole('switch', { name: 'Sự kiện nhóm' }));
    expect(screen.getByText(/Tạm tắt theo Sự kiện nhóm/)).toBeTruthy();
  });

  it('lỗi khi lưu: giữ nguyên giá trị đang nhập và hiện thông báo lỗi', async () => {
    const settings = vi.fn(async () => base());
    const updateSettings = vi.fn().mockRejectedValueOnce(new AdminRequestError('offline', 'network'));
    renderPage(settings, updateSettings);

    const turns = (await screen.findByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)')) as HTMLInputElement;
    fireEvent.change(turns, { target: { value: '250' } });
    openTab('Bạn bè & chat');
    const chat = screen.getByRole('switch', { name: 'Trò chuyện' }) as HTMLInputElement;
    fireEvent.click(chat);

    fireEvent.click(screen.getByRole('button', { name: 'Lưu 2 thay đổi' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận lưu' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Không kết nối được máy chủ');
    expect(chat.checked).toBe(false);
    openTab('AI');
    expect((screen.getByLabelText('Số lượt trò chuyện AI mỗi ngày (toàn app)') as HTMLInputElement).value).toBe('250');
  });

  it('lỗi tải ban đầu: hiện nút Thử lại và tải lại thành công; đổi ngôn ngữ không gọi lại API', async () => {
    const settings = vi.fn()
      .mockRejectedValueOnce(new AdminRequestError('offline', 'network'))
      .mockResolvedValueOnce(base());
    renderPage(settings);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Không kết nối được máy chủ');
    fireEvent.click(within(alert).getByRole('button', { name: 'Thử lại' }));

    await screen.findByRole('switch', { name: 'Gia sư AI' });
    expect(settings).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'đổi' }));
    await screen.findByRole('heading', { name: 'Features & limits' });
    expect(screen.getByRole('switch', { name: 'AI tutor' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Force app update' })).toBeTruthy();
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
    const viBox = screen.getByLabelText('Nội dung tiếng Việt');
    const enBox = screen.getByLabelText('Nội dung tiếng Anh');
    const startBox = screen.getByLabelText('Bắt đầu');
    const endBox = screen.getByLabelText('Kết thúc');

    fireEvent.click(toggle);
    expect(screen.getByText(/Hãy nhập đủ nội dung tiếng Việt, tiếng Anh/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(viBox, { target: { value: 'Bảo trì hệ thống' } });
    fireEvent.change(enBox, { target: { value: 'Scheduled maintenance' } });
    fireEvent.change(startBox, { target: { value: endLocal } });
    fireEvent.change(endBox, { target: { value: startLocal } });
    expect(screen.getByText('Thời điểm kết thúc phải sau thời điểm bắt đầu.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(startBox, { target: { value: startLocal } });
    fireEvent.change(endBox, { target: { value: endLocal } });
    const saveOne = screen.getByRole('button', { name: 'Lưu 1 thay đổi' }) as HTMLButtonElement;
    expect(saveOne.disabled).toBe(false);

    fireEvent.click(saveOne);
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

    updateSettings.mockResolvedValueOnce(base());
    fireEvent.click(screen.getByRole('button', { name: 'Xóa thông báo bảo trì' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu 1 thay đổi' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận lưu' }));
    await waitFor(() => expect(updateSettings).toHaveBeenLastCalledWith({ maintenance: null }));
  });
});
