/// <reference types="node" />
import { createHash } from 'node:crypto';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { APP_PAGE_MESSAGES, appPageBaseHash } from '../../../packages/content/src/pages/appPages';
import { assembleRelease } from '../src/content/release';
import { applyContent, bundledVersion } from '../src/content/source';
import { useAppPageText } from '../src/content/useAppPageText';

jest.mock('../src/i18n', () => ({ useUiLanguage: () => 'vi' }));

type PageId = keyof typeof APP_PAGE_MESSAGES;
let shown: Record<string, string> = {};
let tree: ReactTestRenderer | undefined;
const bundled = (key: string) => `gói:${key}`;

function Probe({ id, keys }: { id: PageId; keys: string[] }) {
  const t = useAppPageText(id, bundled);
  shown = Object.fromEntries(keys.map(key => [key, t(key)]));
  return null;
}
async function show(id: PageId, ...keys: string[]) {
  await act(async () => { tree = create(<Probe id={id} keys={keys} />); });
}
let version = bundledVersion;
async function publish(shared: object) {
  const body = JSON.stringify(shared);
  const hash = createHash('sha256').update(body).digest('hex');
  await act(async () => applyContent(assembleRelease({
    version: ++version, publishedAt: '2026-12-29T00:00:00.000Z', shared: { hash }, units: {},
  }, new Map([[hash, body]]))));
}

afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  applyContent(null);
});

test('trang Hướng dẫn đổi theo chữ quản trị phát hành, mục không có giữ chữ trong app', async () => {
  await show('page-guide', 'title', 'lead');
  expect(shown).toEqual({ title: 'gói:title', lead: 'gói:lead' });
  await publish({ appPages: [{ id: 'page-guide', vi: { title: 'Tên mới' }, en: { title: 'New name' }, reviewed: true }] });
  expect(shown).toEqual({ title: 'Tên mới', lead: 'gói:lead' });
});

test('trang pháp lý chỉ nhận bản phát hành khi dấu vết khớp chữ đóng gói; trang thêm sau cũng được nhận', async () => {
  await show('page-terms', 'termsTitle');
  await publish({ appPages: [{ id: 'page-terms', vi: { termsTitle: 'Điều khoản mới' }, en: { title: 'x' }, baseHash: '0000000000000000', reviewed: true }] });
  expect(shown.termsTitle).toBe('gói:termsTitle');
  await publish({ appPages: [{ id: 'page-terms', vi: { termsTitle: 'Điều khoản mới' }, en: { title: 'x' }, baseHash: appPageBaseHash(APP_PAGE_MESSAGES['page-terms']), reviewed: true }] });
  expect(shown.termsTitle).toBe('Điều khoản mới');
  await act(async () => tree?.unmount());
  await show('page-delete-account', 'heroTitle');
  await publish({ extraAppPages: [{ id: 'page-delete-account', vi: { heroTitle: 'Xóa tài khoản mới' }, en: { title: 'x' }, baseHash: appPageBaseHash(APP_PAGE_MESSAGES['page-delete-account']), reviewed: true }] });
  expect(shown.heroTitle).toBe('Xóa tài khoản mới');
});
