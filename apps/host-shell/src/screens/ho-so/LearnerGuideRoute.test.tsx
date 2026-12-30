// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { matchPath, MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppPageSchema } from '@vietlearning/contracts/course';
import { APP_PAGE_MESSAGES } from '@vietlearning/content/pages';
import { learnerStore } from '@vietlearning/state';
import { SCREENS } from '../../routes';
import LearnerGuideRoute from './LearnerGuideRoute';

const social = vi.hoisted(() => ({ enabled: false }));
vi.mock('../../social/flag', () => ({ get SOCIAL_ENTRY_ENABLED() { return social.enabled; } }));

const show = (state?: { fromWelcome?: boolean; fromHelp?: boolean }) => render(
  <MemoryRouter initialEntries={[{ pathname: '/huong-dan', state }]}>
    <LearnerGuideRoute />
  </MemoryRouter>
);
const search = (value: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
const openLink = (name: string) => screen.getByRole('link', { name: `Mở · ${name}` }).getAttribute('href');

beforeEach(() => {
  social.enabled = false;
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  learnerStore.getState().reset();
});

describe('Hướng dẫn cho người học', () => {
  it('hiện bảy nhóm thu gọn và giữ lối về Học từ màn chào, không gọi API', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = show({ fromWelcome: true });
    expect(screen.getByRole('heading', { level: 1, name: 'Hướng dẫn sử dụng' })).toBeTruthy();
    const groups = [...container.querySelectorAll('details')];
    expect(groups.map((group) => group.querySelector('summary')?.textContent)).toEqual([
      'Học', 'Luyện tập', 'Tra cứu tiếng Việt', 'Cu Tít', 'Bạn bè', 'Hồ sơ và Cài đặt', 'Trợ giúp và quyền riêng tư'
    ]);
    expect(groups.every((group) => !group.open)).toBe(true);
    expect(screen.getByRole('link', { name: 'Mở lộ trình' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Thử hướng dẫn trên màn hình' }).getAttribute('href')).toBe('/');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('tìm không dấu, tự mở nhóm khớp chữ trong các bước và dẫn gọi video qua /hoi-thoai', () => {
    const { container } = show({ fromHelp: true });
    search('  CAMERA video  ');
    expect([...container.querySelectorAll('details')].every((group) => group.open)).toBe(true);
    expect(openLink('Gọi video với Cu Tít')).toBe('/hoi-thoai');
    search('gọi thoại');
    expect(openLink('Gọi thoại với Cu Tít')).toBe('/hoi-thoai');
    search('bat dau kiem tra');
    expect(openLink('Kiểm tra vượt cấp')).toBe('/');
    search('khong-co-ket-qua');
    expect(screen.getByRole('status').textContent).toMatch(/Chưa tìm thấy/);
    search('');
    expect(container.querySelectorAll('details[open]')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Về Trợ giúp & góp ý' }).getAttribute('href')).toBe('/tro-giup');
  });

  it.each([false, true])('đưa người đọc tới đúng điểm bắt đầu của Tin nhắn (chat=%s)', (enabled) => {
    social.enabled = enabled;
    show();
    search('nhắn tin nhóm');
    expect(openLink('Tạo và quản lý nhóm chat')).toBe(enabled ? '/tin-nhan/moi' : '/ban-be');
    expect(Boolean(screen.queryByText(/Tin nhắn, nhóm và gọi bạn bè chỉ mở/))).toBe(!enabled);
    expect(screen.getByRole('link', { name: 'Về Cài đặt' }).getAttribute('href')).toBe('/cai-dat');
  });

  it('tiếng Anh tìm được theo nhóm và hiển thị đủ bước, có lối mở đúng route', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    search('vietnamese reference');
    const link = screen.getByRole('link', { name: 'Open · Forms of address' });
    expect(link.getAttribute('href')).toBe('/xung-ho');
    expect(link.parentElement?.querySelectorAll('ol li')).toHaveLength(2);
    expect(screen.getByRole('searchbox', { name: 'Quick search' })).toBeTruthy();
  });

  it('mọi nút Mở đi tới route thật, kể cả các nhóm cài đặt và điểm vào luồng phụ', () => {
    social.enabled = true;
    vi.stubEnv('VITE_DAILY_QUEST_PREVIEW', 'false');
    const { container } = show();
    const paths = [...container.querySelectorAll<HTMLAnchorElement>('details a')].map((link) => link.pathname);
    expect(paths.filter((path) => path !== '/' && !SCREENS.some(({ path: pattern }) => matchPath(pattern, path)))).toEqual([]);
    expect(paths).toEqual(expect.arrayContaining([
      '/bat-dau', '/tien-do', '/luyen-tap-chung', '/on-tap', '/phat-am', '/phong-thanh', '/ghep-cau', '/luyen-tap',
      '/phuong-ngu', '/xung-ho', '/van-hoa', '/hoi-thoai', '/nhap-vai', '/ban-be', '/thi-dua',
      '/ban-be/tim', '/moi', '/tin-nhan', '/tin-nhan/moi', '/ho-so', '/ho-so/nhan-vat', '/ho-so/ten-hien-thi',
      '/dang-nhap', '/cai-dat/tai-khoan', '/cai-dat/quyen-rieng-tu', '/cai-dat/ngon-ngu', '/cai-dat/hoc',
      '/cai-dat/giao-dien', '/cai-dat/am-thanh', '/cai-dat/chuyen-dong', '/gop-y', '/gop-y/cua-toi',
      '/tro-giup', '/thong-bao', '/quyen-rieng-tu', '/xoa-tai-khoan', '/dieu-khoan', '/tinh-trang',
    ]));
    expect(paths).not.toContain('/goi-thoai');
    expect(paths).not.toContain('/tai-khoan-bi-khoa');
    expect(paths).not.toContain('/on-tap/nhiem-vu');
    search('tài khoản bị khóa');
    expect(screen.getByRole('heading', { level: 2, name: 'Tài khoản bị khóa' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Mở · Tài khoản bị khóa' })).toBeNull();
  });

  it('mở nhiệm vụ ôn tập khi bật bản xem trước', () => {
    vi.stubEnv('VITE_DAILY_QUEST_PREVIEW', 'true');
    show();
    search('nhiệm vụ hôm nay');
    expect(openLink('Nhiệm vụ hôm nay')).toBe('/on-tap/nhiem-vu');
  });

  it('từ điển đủ hai ngôn ngữ và contract nhận gói cũ, gói mới cùng nội dung sửa từng phần', () => {
    const copy = APP_PAGE_MESSAGES['page-guide'];
    expect(Object.keys(copy.en).sort()).toEqual(Object.keys(copy.vi).sort());
    expect(Object.keys(copy.vi).length).toBeLessThanOrEqual(100);
    expect(Object.values(copy.vi).filter((text) => text.includes('\n'))).toHaveLength(54);
    expect(copy.vi.topicPhoto).toContain('“+”');
    expect(copy.en.topicPhoto).toContain('“+”');
    expect(AppPageSchema.safeParse({ id: 'page-guide', ...copy, reviewed: true }).success).toBe(true);
    expect(AppPageSchema.safeParse({
      id: 'page-guide', vi: { title: 'Hướng dẫn cũ' }, en: { title: 'Old guide' }, reviewed: true
    }).success).toBe(true);
    expect(AppPageSchema.safeParse({
      id: 'page-guide', vi: { topicVideo: 'Thiếu bước' }, en: { title: 'Guide' }, reviewed: true
    }).success).toBe(false);
  });
});
