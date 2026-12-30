import { describe, expect, it } from 'vitest';
import { LEGACY_REDIRECTS, hasTabStudyBar, isFocusRoute, tabOf } from './navMap';

describe('tabOf', () => {
  it.each([
    ['/', 'hoc'],
    ['/xung-ho', 'luyen-tap'],
    ['/van-hoa', 'luyen-tap'],
    ['/phuong-ngu', 'luyen-tap'],
    ['/bai-hoc/u1l1', 'hoc'],
    ['/kiem-tra/u1', 'hoc'],
    ['/phat-am', 'luyen-tap'],
    ['/phong-thanh', 'luyen-tap'],
    ['/luyen-tap', 'luyen-tap'],
    ['/luyen-tap-chung', 'luyen-tap'],
    ['/ghep-cau', 'luyen-tap'],
    ['/on-tap', 'luyen-tap'],
    ['/ban-be', 'ban-be'],
    ['/thi-dua', 'ban-be'],
    ['/ho-so', 'ho-so'],
    ['/ho-so/nhan-vat', 'ho-so'],
    ['/ho-so/ten-hien-thi', 'ho-so'],
    ['/tien-do', 'ho-so'],
    ['/cai-dat', 'ho-so'],
    ['/cai-dat/am-thanh', 'ho-so'],
    ['/bat-dau', 'ho-so'],
    ['/gop-y', 'ho-so'],
    ['/gop-y/cua-toi', 'ho-so'],
    ['/dang-nhap', 'ho-so'],
    ['/quyen-rieng-tu', 'ho-so'],
    ['/tin-nhan', 'ban-be'],
    ['/tin-nhan/moi', 'ban-be'],
    ['/tin-nhan/11111111-1111-4111-8111-111111111111', 'ban-be'],
    ['/goi/11111111-1111-4111-8111-111111111111', 'ban-be'],
    ['/moi/ABCD2345', 'ban-be']
  ])('%s ⇒ %s', (p, tab) => expect(tabOf(p)).toBe(tab));

  it('màn Cu Tít thuộc tab Cu Tít; đường lạ không thuộc tab nào', () => {
    expect(tabOf('/hoi-thoai')).toBe('cu-tit');
    expect(tabOf('/camera')).toBe('cu-tit');
    expect(tabOf('/khong-co')).toBeNull();
  });
  it('bỏ dấu / cuối', () => expect(tabOf('/ban-be/')).toBe('ban-be'));
});

describe('isFocusRoute', () => {
  it.each(['/ho-so/nhan-vat', '/bai-hoc/u1l1', '/kiem-tra/u1', '/nhap-vai', '/goi-thoai', '/goi/abc', '/tin-nhan/11111111-1111-4111-8111-111111111111'])('%s là màn tập trung', (p) =>
    expect(isFocusRoute(p)).toBe(true)
  );
  it.each(['/', '/hoi-thoai', '/camera', '/van-hoa', '/xung-ho', '/phat-am', '/ho-so', '/cai-dat/hoc', '/on-tap', '/tin-nhan', '/tin-nhan/moi', '/ban-be/tim', '/thi-dua', '/moi/ABCD2345'])('%s giữ thanh tab', (p) => expect(isFocusRoute(p)).toBe(false));
});

describe('isFocusRoute (màn rộng ≥591px)', () => {
  it.each(['/goi-thoai', '/camera', '/goi/abc'])('%s giữ khung trái', (p) => expect(isFocusRoute(p, true)).toBe(false));
  it.each(['/bai-hoc/u1l1', '/kiem-tra/u1', '/nhap-vai', '/tin-nhan/11111111-1111-4111-8111-111111111111'])('%s giữ khung trái', (p) => expect(isFocusRoute(p, true)).toBe(false));
});

describe('đường cũ', () => {
  it('/tuy-chinh ⇒ /cai-dat; /kham-pha ⇒ /luyen-tap-chung', () => {
    expect(LEGACY_REDIRECTS['/tuy-chinh']).toBe('/cai-dat');
    expect(LEGACY_REDIRECTS['/kham-pha']).toBe('/luyen-tap-chung');
    expect(LEGACY_REDIRECTS['/camera']).toBe('/hoi-thoai');
  });
});

describe('thanh Chuỗi ngày và XP', () => {
  it.each(['/', '/luyen-tap-chung/', '/hoi-thoai', '/ban-be', '/ho-so'])('%s hiện thanh chung', (path) =>
    expect(hasTabStudyBar(path)).toBe(true)
  );
  it.each(['/camera', '/bai-hoc/u1l1', '/nhap-vai', '/goi-thoai', '/goi/abc', '/tien-do', '/luyen-tap', '/tin-nhan', '/thi-dua', '/ho-so/nhan-vat'])('%s không hiện thanh chung', (path) =>
    expect(hasTabStudyBar(path)).toBe(false)
  );
});
