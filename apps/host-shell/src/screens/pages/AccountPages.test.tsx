import { BUNDLED, setContentSource } from '@vietlearning/content';
import { APP_PAGE_MESSAGES, appPageBaseHash } from '@vietlearning/content/pages';
import { AppPageSchema, PublishedAppPagesSchema } from '@vietlearning/contracts/course';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { assembleBundle } from '../../content/apply';
import { makeFixture } from '../../content/testKit';
import DeleteAccountInfoRoute from '../ho-so/DeleteAccountInfoRoute';
import PagesRoute from './PagesRoute';

vi.mock('../../account/bootstrap', () => ({}));
vi.mock('@vietlearning/mfe-learner', () => ({ LockedAccount: () => null }));
vi.hoisted(() => {
  vi.stubGlobal('navigator', { language: 'vi-VN' });
});

afterEach(() => setContentSource(BUNDLED));

function renderPage(path: string, element: JSX.Element) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);
}

it('hiện tiêu đề đóng gói của trang bị khóa khi chưa có bản phát hành và đọc chữ đã xuất bản', () => {
  const render = () => renderPage('/tai-khoan-bi-khoa', <PagesRoute />);
  expect(render()).toContain('Tài khoản đang bị khóa');
  const appPages = PublishedAppPagesSchema.parse([{
    id: 'page-account-locked', vi: { lockedTitle: 'Tài khoản bị tạm khóa' },
    en: { lockedTitle: 'Your account is temporarily locked' }, reviewed: true,
  }]);
  setContentSource({ ...BUNDLED, appPages });
  expect(render()).toContain('Tài khoản bị tạm khóa');
});

it('chỉ áp chữ tùy chỉnh của trang xóa khi khớp bản đóng gói và luôn hiện nội dung bắt buộc', () => {
  const render = () => renderPage('/xoa-tai-khoan', <DeleteAccountInfoRoute />);
  const page = AppPageSchema.parse({
    id: 'page-delete-account',
    vi: { heroCopy: 'Hướng dẫn mới', how2: 'Không được áp', help1: 'Không được áp' },
    en: { heroCopy: 'New instructions' },
    baseHash: '0'.repeat(16), reviewed: true,
  });
  setContentSource({ ...BUNDLED, appPages: [page] });
  expect(render()).toContain('Đọc kỹ các bước');
  setContentSource({
    ...BUNDLED,
    appPages: [{ ...page, baseHash: appPageBaseHash(APP_PAGE_MESSAGES['page-delete-account']) }],
  });
  const html = render();
  expect(html).toContain('Hướng dẫn mới');
  expect(html).toContain('Xóa tài khoản và dữ liệu');
  for (const text of ['Hồ sơ › Cài đặt', '30 ngày', '90 ngày', '180 ngày', 'phvformail@gmail.com']) {
    expect(html).toContain(text);
  }
  expect(html).not.toContain('Không được áp');
});

it('gói trộn mã mới và cũ qua hợp đồng mới, app cũ có thể bỏ phần appPages', () => {
  const pages = Object.entries(APP_PAGE_MESSAGES).map(([id, text]) => ({ id, ...text, reviewed: true }));
  const { manifest, packs } = makeFixture(1, {});
  const decoded = new Map([...packs].map(([hash, json]) => [hash, JSON.parse(json)]));
  decoded.get(manifest.shared.hash).appPages = pages;
  expect(assembleBundle(manifest, decoded).appPages).toHaveLength(6);
  const oldSchema = z.array(z.object({ id: z.enum(['page-terms', 'page-privacy', 'page-guide', 'page-help']) }));
  expect(oldSchema.safeParse(pages).success).toBe(false);
  expect(oldSchema.safeParse(pages.filter(({ id }) => id !== 'page-account-locked' && id !== 'page-delete-account')).success).toBe(true);
});
