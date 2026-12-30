// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import type { FriendQuest, FriendsResponse } from '@vietlearning/contracts/api';
import type { FriendsApi } from './FriendsPanel';
import { CompeteScreen } from './CompeteScreen';

vi.mock('./ChallengePanel', () => ({
  default: ({ friends }: { friends: { displayName: string }[] }) => (
    <section aria-label="Thử thách từ vựng">Challenge:{friends.map((f) => f.displayName).join(',')}</section>
  )
}));
vi.mock('./PrivateEventsPanel', () => ({
  default: () => <section aria-label="Sự kiện nhóm">Events</section>
}));
vi.mock('./VerifiedXpPanel', () => ({
  default: ({ enabled, name }: { enabled: boolean; name: string }) => (
    <section aria-label="Chăm chỉ">VerifiedXp:{name}:{String(enabled)}</section>
  )
}));
vi.mock('./DiligencePanel', () => ({
  default: ({ enabled }: { enabled: boolean }) => (
    <section aria-label="Chuỗi cùng bạn">Diligence:{String(enabled)}</section>
  )
}));

const friend: FriendQuest = {
  id: '11111111-1111-4111-8111-111111111111',
  displayName: 'Mai',
  since: '2026-11-01T00:00:00.000Z',
  quest: {
    weekStart: '2026-11-16',
    weekEnd: '2026-11-22',
    goalMinutes: 60,
    totalMinutes: 15,
    completed: false,
    members: [{ displayName: 'Lan', minutes: 15, me: true }],
    streakWeeks: 0
  }
};

const api = (data: Partial<FriendsResponse>): FriendsApi =>
  ({ list: vi.fn(async () => ({ displayName: 'Lan', invite: null, maxFriends: 5, friends: [], ...data })) }) as unknown as FriendsApi;

const stubAllFlags = (on: boolean) => {
  const value = on ? 'true' : 'false';
  vi.stubEnv('VITE_CHAT_ENABLED', value);
  vi.stubEnv('VITE_FRIEND_CHALLENGES_ENABLED', value);
  vi.stubEnv('VITE_PRIVATE_EVENTS_ENABLED', value);
  vi.stubEnv('VITE_DILIGENCE_ENABLED', value);
};

const show = (a: FriendsApi, messagingEnabled = true) =>
  render(
    <MemoryRouter initialEntries={['/thi-dua']}>
      <CompeteScreen api={a} messagingEnabled={messagingEnabled} />
    </MemoryRouter>
  );

beforeEach(() => {
  stubAllFlags(false);
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  learnerStore.getState().reset();
});

describe('CompeteScreen (/thi-dua)', () => {
  it('tắt hết cờ: ẩn cả 4 khối và hiện thông báo tạm đóng kèm nút về Bạn bè', async () => {
    show(api({ friends: [friend] }), true);
    expect(await screen.findByRole('heading', { name: 'Thi đua tạm đóng' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Thử thách từ vựng' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Sự kiện nhóm' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Chăm chỉ' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Chuỗi cùng bạn' })).toBeNull();
    const backLinks = screen.getAllByRole('link', { name: 'Bạn bè' });
    expect(backLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of backLinks) expect(link.getAttribute('href')).toBe('/ban-be');
  });

  it('tắt messagingEnabled dù các cờ VITE_* bật: vẫn ẩn các khối cần chat', async () => {
    stubAllFlags(true);
    show(api({ friends: [friend] }), false);
    expect(await screen.findByRole('heading', { name: 'Thi đua tạm đóng' })).toBeTruthy();
    expect(screen.queryByText(/Challenge:/)).toBeNull();
    expect(screen.queryByText('Events')).toBeNull();
    expect(screen.queryByText(/VerifiedXp:/)).toBeNull();
    expect(screen.queryByText(/Diligence:/)).toBeNull();
  });

  it('bật hết cờ và có bạn: hiện đủ 4 khối đúng thứ tự kèm câu cách chơi', async () => {
    stubAllFlags(true);
    show(api({ friends: [friend] }), true);
    const challenge = await screen.findByText('Challenge:Mai');
    const events = await screen.findByText('Events');
    const xp = await screen.findByText('VerifiedXp:Lan:true');
    const diligence = await screen.findByText('Diligence:true');
    const order = [challenge, events, xp, diligence];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByText(/5 câu từ vựng giống nhau/)).toBeTruthy();
    expect(screen.getByText(/nhóm chat của bạn/)).toBeTruthy();
    expect(screen.getByText(/so XP tuần và chuỗi đã xác minh/)).toBeTruthy();
    expect(screen.getByText(/bài thường trực tuyến mỗi ngày/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mở Tin nhắn nhóm' }).getAttribute('href')).toBe('/tin-nhan');
  });

  it('bật riêng từng cờ: chỉ hiện đúng khối đó', async () => {
    vi.stubEnv('VITE_FRIEND_CHALLENGES_ENABLED', 'true');
    show(api({ friends: [friend] }), true);
    expect(await screen.findByText('Challenge:Mai')).toBeTruthy();
    expect(screen.queryByText('Events')).toBeNull();
    expect(screen.queryByText(/VerifiedXp:/)).toBeNull();
    expect(screen.queryByText(/Diligence:/)).toBeNull();
  });

  it('chưa có bạn khi bật cờ: chỉ 1 nút đậm dẫn /ban-be/tim và thẻ hướng dẫn từng khối', async () => {
    stubAllFlags(true);
    const { container } = show(api({ friends: [] }), true);
    expect(await screen.findByRole('heading', { name: 'Chưa có bạn để thi đua' })).toBeTruthy();
    const ctas = container.querySelectorAll('a.cta, button.cta');
    expect(ctas).toHaveLength(1);
    expect(ctas[0]!.getAttribute('href')).toBe('/ban-be/tim');
    expect(screen.getByRole('region', { name: 'Thử thách từ vựng' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Sự kiện nhóm' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Chăm chỉ' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Chuỗi cùng bạn' })).toBeTruthy();
  });

  it('cờ tắt nhưng từng chia sẻ: vẫn hiện khối rút quyền, không hiện trạng thái chưa có bạn', async () => {
    show(api({ friends: [friend], verifiedXpShared: true, diligenceShared: true }), false);
    expect(await screen.findByText('VerifiedXp:Lan:false')).toBeTruthy();
    expect(await screen.findByText('Diligence:false')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Chưa có bạn để thi đua' })).toBeNull();
    expect(screen.queryByText(/Challenge:/)).toBeNull();
    expect(screen.queryByText('Events')).toBeNull();
  });

  it('chưa đặt tên hiển thị: dẫn tới Hồ sơ đặt tên', async () => {
    stubAllFlags(true);
    show(api({ displayName: null }), true);
    const link = await screen.findByRole('link', { name: 'Mở Hồ sơ để đặt tên' });
    expect(link.getAttribute('href')).toBe('/ho-so/ten-hien-thi');
  });

  it('trạng thái loading, lỗi mạng và thử lại', async () => {
    const list = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('offline'), { kind: 'offline' }))
      .mockResolvedValueOnce({ displayName: 'Lan', invite: null, maxFriends: 5, friends: [] });
    show({ list } as unknown as FriendsApi, true);
    expect(screen.getByText('Đang tải…')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('heading', { name: 'Thi đua tạm đóng' })).toBeTruthy();
  });

  it('cập nhật khi có sự kiện becutit:friends-changed và hỗ trợ tiếng Anh', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    stubAllFlags(true);
    const a = api({ friends: [] });
    show(a, true);
    expect(await screen.findByRole('heading', { level: 1, name: 'Compete' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'No friends to compete with yet' })).toBeTruthy();
    window.dispatchEvent(new Event('becutit:friends-changed'));
    await waitFor(() => expect(a.list).toHaveBeenCalledTimes(2));
  });
});
