// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { clearCallHint, rememberCallHint } from '../../native/callHint';
import FriendCallRoute from './FriendCallRoute';

vi.mock('@vietlearning/api-client/session', () => ({
  getAuthSession: () => ({ info: async () => ({ kind: 'account', userId: 'mai' }) })
}));
vi.mock('../../native/call', () => ({ callNative: () => undefined }));
vi.mock('../../social/avatarLoader', () => ({ installAvatarLoader: () => undefined }));
vi.mock('../../social/client', () => ({ getSocialClient: () => ({}) }));
vi.mock('@vietlearning/mfe-social', () => ({
  CallScreen: ({ callId, invitedConversationId, peerName, peerId, video }: Record<string, unknown>) =>
    <output>{JSON.stringify({ callId, invitedConversationId, peerName, peerId, video })}</output>
}));

const callId = '99999999-9999-4999-8999-999999999999';
function Path() {
  const l = useLocation();
  return <p>{l.pathname + l.search}</p>;
}
function open() {
  return render(
    <MemoryRouter initialEntries={['/goi/' + callId + '?video=1&name=Fake&uid=other']}>
      <Path />
      <Routes><Route path="/goi/:callId" element={<FriendCallRoute />} /></Routes>
    </MemoryRouter>
  );
}

afterEach(() => { cleanup(); clearCallHint(); });

it('liên kết cũ: bỏ tên và uid do URL cung cấp, đúng loại video; tải lại không phát lại thông tin', async () => {
  rememberCallHint(callId, 'trusted', 'mai');
  const ui = open();
  await waitFor(() => expect(screen.getByText('/goi/' + callId + '?video=1')).toBeTruthy());
  expect(JSON.parse((await screen.findByRole('status')).textContent!)).toEqual({ callId, invitedConversationId: 'trusted', video: true });
  ui.unmount();
  open();
  expect(JSON.parse((await screen.findByRole('status')).textContent!)).toEqual({ callId, video: true });
});
