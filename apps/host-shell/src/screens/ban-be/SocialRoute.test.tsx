// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigationType } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import SocialRoute from './SocialRoute';

const gate = vi.hoisted(() => {
  const snapshot = { client: {}, revision: 0 };
  return { enabled: false, get: vi.fn(() => snapshot) };
});
vi.mock('../../social/flag', () => ({ get SOCIAL_ENTRY_ENABLED() { return gate.enabled; } }));
vi.mock('../../social/avatarLoader', () => ({ installAvatarLoader: vi.fn() }));
vi.mock('../../social/client', () => ({ getSocialSnapshot: gate.get, subscribeSocialClient: () => () => undefined }));
vi.mock('@vietlearning/mfe-social', () => ({
  ChatListScreen: () => <div>chat</div>,
  CreateGroupScreen: () => <div>group</div>,
  OpenDirectMessageScreen: () => <div>dm</div>,
  FindFriendScreen: () => <div>find</div>,
  InviteScreen: ({ code }: { code?: string }) => <div>invite:{code}</div>
}));
vi.mock('./ConversationRoute', () => ({ default: () => <div>conversation</div> }));
vi.mock('./FriendCallRoute', () => ({ default: () => <div>call</div> }));

function Friends() {
  return <div>friends:{useNavigationType()}</div>;
}
function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/ban-be" element={<Friends />} />
        {['/tin-nhan/*', '/goi/:callId', '/ban-be/tim', '/moi/*'].map((route) => (
          <Route key={route} path={route} element={<SocialRoute />} />
        ))}
      </Routes>
    </MemoryRouter>
  );
}
afterEach(() => {
  cleanup();
  gate.enabled = false;
  gate.get.mockClear();
});

const chat = [
  ['/tin-nhan/', 'chat'],
  ['/tin-nhan/moi', 'group'],
  ['/tin-nhan/ban-be/abcd', 'dm'],
  ['/tin-nhan/abcd', 'conversation'],
  ['/goi/moi?cid=abcd&video=1', 'call'],
  ['/goi/abcd', 'call']
];

it.each([...chat.map(([url]) => url), '/TIN-NHAN/abcd', '/%74in-nhan/abcd', '/tin-nhan/moi/abc'])('tắt: %s không khởi tạo client, thay lịch sử bằng Bạn bè', async (path) => {
  open(path);
  await screen.findByText('friends:REPLACE');
  expect(gate.get).not.toHaveBeenCalled();
});
it.each([...chat, ['/ban-be/tim', 'find'], ['/moi/ABCD2345', 'invite:ABCD2345']])('bật: %s mở đúng màn', async (path, label) => {
  gate.enabled = true;
  open(path);
  await screen.findByText(label);
});
it.each([['/ban-be/tim', 'find'], ['/moi', 'invite:'], ['/moi/ABCD2345', 'invite:ABCD2345']])('tắt: giữ %s', async (path, label) => {
  open(path);
  await screen.findByText(label);
});
