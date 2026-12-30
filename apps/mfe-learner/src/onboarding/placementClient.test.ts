import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GatewayRequestError, kindForStatus } from '@vietlearning/api-client';
import { learnerStore } from '@vietlearning/state';
import { describePlacementError } from './placementClient';

beforeEach(() => learnerStore.getState().reset());
afterEach(() => learnerStore.getState().reset());

describe('describePlacementError dùng ngôn ngữ của learnerStore hiện tại', () => {
  it.each([
    ['vi', 'Không có kết nối mạng. Phần này cần mạng, hãy thử lại khi có mạng.', 'Máy chủ phản hồi chậm. Vui lòng thử lại.', 'Có lỗi ở máy chủ. Vui lòng thử lại.', 'Phiên làm bài đã hết hạn. Hãy làm lại từ đầu.'],
    ['en', 'No internet connection. This part needs the network; please try again when you are online.', 'The server is responding slowly. Please try again.', 'Something went wrong on the server. Please try again.', 'This test session has expired. Please start over.'],
  ] as const)('giữ thông báo chính xác (%s) và không sửa trạng thái học', async (language, offline, timeout, generic, expired) => {
    learnerStore.getState().setPreferences({ uiLanguage: language });
    const before = learnerStore.getState();
    expect(await describePlacementError(new GatewayRequestError('offline', 'private network error'), expired)).toEqual({ offline: true, message: offline });
    expect(await describePlacementError(new GatewayRequestError('timeout', 'private timeout'), expired)).toEqual({ offline: true, message: timeout });
    expect(await describePlacementError(new GatewayRequestError(kindForStatus(409), 'private stale question', 409), expired)).toEqual({ offline: false, message: expired });
    expect(await describePlacementError(new Error('private server detail'), expired)).toEqual({ offline: false, message: generic });
    expect(learnerStore.getState()).toBe(before);
  });

  it('đọc ngôn ngữ hiện tại sau khi nạp client, không chụp ngôn ngữ lúc import', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    const result = describePlacementError(new GatewayRequestError('timeout', 'timeout'), 'expired');
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    expect(await result).toEqual({ offline: true, message: 'The server is responding slowly. Please try again.' });
  });
});
