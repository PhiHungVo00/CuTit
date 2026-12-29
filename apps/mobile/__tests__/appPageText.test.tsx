/// <reference types="node" />
import { createHash } from 'node:crypto';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { APP_PAGE_MESSAGES, appPageBaseHash } from '../../../packages/content/src/pages/appPages';
import { PublishedExtraAppPagesSchema, PublishedLegacyAppPagesSchema } from '../../../packages/contracts/src/course/learner-content';
import { getContentSource } from '../../../packages/content/src/source';
import { assembleRelease } from '../src/content/release';
import { applyContent, bundledVersion } from '../src/content/source';
import { useAppPageText } from '../src/content/useAppPageText';
import { deleteAccountMessages, getBundledLegalPageMessage, pagesMessages, privacyMessages } from '../src/i18n/help';

let mockLanguage: 'vi' | 'en' = 'vi';
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLanguage }),
  getDeviceSettings: () => ({ uiLanguage: mockLanguage }),
}));

type PageId = keyof typeof APP_PAGE_MESSAGES;
let shown: Record<string, string> = {};
let tree: ReactTestRenderer | undefined;
const bundled = (key: string) => `gói:${key}`;

const TERMS_OLD_HASH = '8ae77958f2d0fdb5';
const TERMS_APPROVED_HASH = 'd6494eeab5f442b7';
const oldTermsData = {
  vi: 'Tải dữ liệu: Cài đặt › Quyền riêng tư, trên bản web.',
  en: 'Download your data: Settings › Privacy, on the web version.',
} as const;
const approvedTermsData = {
  vi: 'Tải dữ liệu: Cài đặt › Quyền riêng tư.',
  en: 'Download your data: Settings › Privacy.',
} as const;

/** #544 is already in the RN holder. #543's canonical page may still be old in the stack.
 * Only the exact two approved hash states are valid test inputs; never pass for an unknown mismatch. */
function expectedApprovedTerms(reviewed: string, fallback = 'gói:termsTitle') {
  const base = APP_PAGE_MESSAGES['page-terms'];
  const hash = appPageBaseHash(base);
  expect([TERMS_OLD_HASH, TERMS_APPROVED_HASH]).toContain(hash);
  for (const language of ['vi','en'] as const) {
    expect(getBundledLegalPageMessage('page-terms', language, 'data1')).toBe(approvedTermsData[language]);
    expect(base[language].data1).toBe(hash === TERMS_OLD_HASH ? oldTermsData[language] : approvedTermsData[language]);
  }
  return hash === TERMS_APPROVED_HASH ? reviewed : fallback;
}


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
  const release = assembleRelease({
    version: ++version, publishedAt: '2026-12-29T00:00:00.000Z', shared: { hash }, units: {},
  }, new Map([[hash, body]]));
  await act(async () => applyContent(release));
  return release;
}

afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  applyContent(null);
  mockLanguage = 'vi';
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
  expect(shown.termsTitle).toBe(expectedApprovedTerms('Điều khoản mới'));
  await act(async () => tree?.unmount());
  await show('page-delete-account', 'heroTitle');
  await publish({ extraAppPages: [{ id: 'page-delete-account', vi: { heroTitle: 'Xóa tài khoản mới' }, en: { title: 'x' }, baseHash: appPageBaseHash(APP_PAGE_MESSAGES['page-delete-account']), reviewed: true }] });
  expect(shown.heroTitle).toBe('Xóa tài khoản mới');
});

const page = (id: PageId, key: string, text: string, reviewed: boolean) => ({
  id, vi: { [key]: text }, en: { [key]: text },
  baseHash: appPageBaseHash(APP_PAGE_MESSAGES[id]), reviewed,
});

test('gói chỉ có trang pháp lý chưa duyệt bị bỏ qua dù hash đúng', async () => {
  await show('page-terms', 'termsTitle');
  const pending = page('page-terms', 'termsTitle', 'Nháp không được hiện', false);
  expect(PublishedLegacyAppPagesSchema.safeParse([pending]).success).toBe(false);
  const release = await publish({ appPages: [pending] });
  expect(shown.termsTitle).toBe('gói:termsTitle');
  expect(release.bundle.appPages).toBeUndefined();
});

test.each([
  [page('page-terms', 'termsTitle', 'Đã duyệt nhưng mảng trộn', true), page('page-privacy', 'title', 'Chưa duyệt', false)],
  [page('page-terms', 'termsTitle', 'Mã trùng thứ nhất', true), page('page-terms', 'termsTitle', 'Mã trùng thứ hai', true)],
])('mảng trang cũ sai chuẩn bị bỏ toàn bộ như web (%#)', async (...pages) => {
  await show('page-terms', 'termsTitle');
  expect(PublishedLegacyAppPagesSchema.safeParse(pages).success).toBe(false);
  await publish({ appPages: pages });
  expect(shown.termsTitle).toBe('gói:termsTitle');
});

test('trang thêm mới không được đặt vào mảng cũ', async () => {
  await show('page-delete-account', 'heroTitle');
  const misplaced = [page('page-delete-account', 'heroTitle', 'Sai trường', true)];
  expect(PublishedLegacyAppPagesSchema.safeParse(misplaced).success).toBe(false);
  await publish({ appPages: misplaced });
  expect(shown.heroTitle).toBe('gói:heroTitle');
});

test('trường trang tùy chọn hỏng không loại trường còn lại hoặc gói chính', async () => {
  await show('page-delete-account', 'heroTitle');
  const extra = [page('page-delete-account', 'heroTitle', 'Đúng trường', true)];
  expect(PublishedExtraAppPagesSchema.safeParse(extra).success).toBe(true);
  const release = await publish({ appPages: [{ id: 'page-terms', vi: {}, en: {}, reviewed: true }], extraAppPages: extra });
  expect(release.bundle.course.id).toBe('vi-a1');
  expect(shown.heroTitle).toBe('Đúng trường');
  await publish({});
  expect(shown.heroTitle).toBe('gói:heroTitle');
  expect(getContentSource().appPages).toBeUndefined();
});

test('mảng trang mới sai chuẩn bị bỏ, trang cũ hợp lệ vẫn hiện', async () => {
  await show('page-terms', 'termsTitle');
  const legacy = [page('page-terms', 'termsTitle', 'Đã duyệt đúng trường', true)];
  const wrongExtra = [page('page-delete-account', 'heroTitle', 'Chưa duyệt', false)];
  expect(PublishedExtraAppPagesSchema.safeParse(wrongExtra).success).toBe(false);
  const release = await publish({ appPages: legacy, extraAppPages: wrongExtra });
  expect(shown.termsTitle).toBe(expectedApprovedTerms('Đã duyệt đúng trường'));
  expect(release.bundle.appPages).toEqual(legacy);
});

function PrivacyProbe() {
  const t = useAppPageText('page-privacy', privacyMessages.useT());
  shown = { rights3: t('rights3') };
  return null;
}

test.each(['vi', 'en'] as const)('không lấy lại chữ chỉ bản web theo hash cũ (%s)', async (language) => {
  mockLanguage = language;
  await act(async () => { tree = create(<PrivacyProbe />); });
  const own = shown.rights3;
  expect(own).not.toContain(language === 'vi' ? '(bản web)' : '(web version)');
  const canonical = APP_PAGE_MESSAGES['page-privacy'];
  const old = {
    vi: { ...canonical.vi, rights3: 'Xem và sửa: tiến độ, thẻ ôn ở màn Tiến độ; tùy chỉnh, tên hiển thị ở Tùy chỉnh và Bạn học. Tải bản sao dữ liệu ở Cài đặt → Quyền riêng tư → “Tải dữ liệu của tôi” (bản web); không tải được thì liên hệ theo mục dưới.' },
    en: { ...canonical.en, rights3: 'Access and correct: progress and review cards on the Progress screen; settings and display name in Settings and Study buddies. To download a copy of your data, go to Settings → Privacy → “Download my data” (web version); if you cannot, use the contact below.' },
  };
  const oldHash = appPageBaseHash(old);
  expect(oldHash).toBe('c61e087556e757aa');
  const doc = { id: 'page-privacy', ...old, baseHash: oldHash, reviewed: true };
  expect(PublishedLegacyAppPagesSchema.safeParse([doc]).success).toBe(true);
  await publish({ appPages: [doc] });
  expect(shown.rights3).toBe(own);
  expect(getContentSource().appPages?.[0].baseHash).toBe(oldHash);
});

function TermsProbe() {
  const t = useAppPageText('page-terms', pagesMessages.useT());
  shown = { data1: t('data1'), termsTitle: t('termsTitle') };
  return null;
}
test.each(['vi','en'] as const)('Điều khoản cũ có dấu vết duyệt vẫn không được lấy lại chữ dành riêng web (%s)', async language => {
  mockLanguage = language;
  await act(async () => { tree = create(<TermsProbe />); });
  expect(shown.data1).toBe(approvedTermsData[language]);
  const ownTitle = shown.termsTitle;
  const base = APP_PAGE_MESSAGES['page-terms'];
  const old = { vi: {...base.vi, data1: oldTermsData.vi}, en: {...base.en, data1: oldTermsData.en} };
  const approved = { vi: {...base.vi, data1: approvedTermsData.vi}, en: {...base.en, data1: approvedTermsData.en} };
  expect(appPageBaseHash(old)).toBe(TERMS_OLD_HASH);
  expect(appPageBaseHash(approved)).toBe(TERMS_APPROVED_HASH);
  const staleDoc = {id:'page-terms',...old,baseHash:TERMS_OLD_HASH,reviewed:true};
  expect(PublishedLegacyAppPagesSchema.safeParse([staleDoc]).success).toBe(true);
  await publish({appPages:[staleDoc]});
  expect(shown.data1).toBe(approvedTermsData[language]);
  expect(shown.termsTitle).toBe(ownTitle);
  expect(getContentSource().appPages?.[0].baseHash).toBe(TERMS_OLD_HASH);
  const reviewedTitle = language === 'vi' ? 'Tiêu đề được duyệt' : 'Reviewed heading';
  await publish({appPages:[{
    id:'page-terms',vi:{termsTitle:'Tiêu đề được duyệt'},en:{termsTitle:'Reviewed heading'},
    baseHash:TERMS_APPROVED_HASH, reviewed:true,
  }]});
  expect(shown.data1).toBe(approvedTermsData[language]);
  expect(shown.termsTitle).toBe(expectedApprovedTerms(reviewedTitle, ownTitle));
});

function DeleteProbe() {
  const t = useAppPageText('page-delete-account', deleteAccountMessages.useT());
  shown = { how2: t('how2'), heroTitle: t('heroTitle') };
  return null;
}

test('không đổi bước xóa tài khoản bắt buộc ngoài khóa cho phép, kể cả gói có hash đúng', async () => {
  await act(async () => { tree = create(<DeleteProbe />); });
  const mandatory = shown.how2;
  expect(Object.hasOwn(APP_PAGE_MESSAGES['page-delete-account'].vi, 'how2')).toBe(false);
  const doc = page('page-delete-account', 'heroTitle', 'Tiêu đề được duyệt', true);
  await publish({ extraAppPages: [{ ...doc, vi: { ...doc.vi, how2: 'Không được áp' }, en: { ...doc.en, how2: 'Must not apply' } }] });
  expect(shown.heroTitle).toBe('Tiêu đề được duyệt');
  expect(shown.how2).toBe(mandatory);
});

test('hook bỏ bản nháp kể cả khi nguồn trực tiếp chứa trang có hash đúng', async () => {
  await show('page-terms', 'termsTitle');
  const release = await publish({});
  await act(async () => applyContent({
    ...release,
    manifest: { ...release.manifest, version: ++version },
    bundle: { ...release.bundle, appPages: [page('page-terms', 'termsTitle', 'Nháp không được hiện', false)] },
  }));
  expect(shown.termsTitle).toBe('gói:termsTitle');
});
