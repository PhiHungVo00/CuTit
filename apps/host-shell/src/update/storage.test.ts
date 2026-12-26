// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  STATE_KEY,
  activeMaintenanceOf,
  nextMaintenanceDelayMs,
  readSavedServiceStatus
} from './storage';

const START = '2026-12-26T10:00:00.000Z';
const END = '2026-12-26T12:00:00.000Z';
const NOTICE = {
  message: { vi: 'Bảo trì từ 17:00 đến 19:00', en: 'Maintenance from 17:00 to 19:00' },
  startsAt: START,
  endsAt: END
};

beforeEach(() => {
  localStorage.clear();
});

describe('readSavedServiceStatus', () => {
  it('đọc đúng maintenance và aiPaused cho đúng kênh', () => {
    localStorage.setItem(STATE_KEY, JSON.stringify({
      lastResponse: { channel: 'web', maintenance: NOTICE, aiPaused: true }
    }));
    expect(readSavedServiceStatus('web')).toEqual({ maintenance: NOTICE, aiPaused: true });
    expect(readSavedServiceStatus('play')).toEqual({ maintenance: null, aiPaused: false });
  });

  it('bỏ qua dữ liệu hỏng hoặc không hợp lệ (offline an toàn)', () => {
    localStorage.setItem(STATE_KEY, '{hong');
    expect(readSavedServiceStatus('web')).toEqual({ maintenance: null, aiPaused: false });

    localStorage.setItem(STATE_KEY, JSON.stringify({
      lastResponse: {
        channel: 'web',
        maintenance: { message: { vi: '', en: 'x' }, startsAt: END, endsAt: START },
        aiPaused: 'yes'
      }
    }));
    expect(readSavedServiceStatus('web')).toEqual({ maintenance: null, aiPaused: false });
  });
});

describe('activeMaintenanceOf và nextMaintenanceDelayMs', () => {
  it('chỉ trả thông báo trong [startsAt, endsAt)', () => {
    expect(activeMaintenanceOf(NOTICE, Date.parse(START) - 1)).toBeNull();
    expect(activeMaintenanceOf(NOTICE, Date.parse(START))).toEqual(NOTICE);
    expect(activeMaintenanceOf(NOTICE, Date.parse(END) - 1)).toEqual(NOTICE);
    expect(activeMaintenanceOf(NOTICE, Date.parse(END))).toBeNull();
  });

  it('tính đúng độ trễ tới mốc kế tiếp và trả null khi đã qua endsAt', () => {
    expect(nextMaintenanceDelayMs(START, END, Date.parse(START) - 5_000)).toBe(5_000);
    expect(nextMaintenanceDelayMs(START, END, Date.parse(START) + 10_000)).toBe(Date.parse(END) - Date.parse(START) - 10_000);
    expect(nextMaintenanceDelayMs(START, END, Date.parse(END))).toBeNull();
  });
});
