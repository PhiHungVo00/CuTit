import { describe, expect, it } from 'vitest';
import { makeT } from './i18n.js';
import { buildNavTree, formatHash, parseHash, resolveRoute, routeEquals } from './navigation.js';

const t = makeT('vi');

describe('navigation', () => {
  it('chủ app thấy đủ 5 mục và đúng thứ tự thẻ con', () => {
    const tree = buildNavTree(['owner'], true, t);
    expect(tree.map((s) => s.id)).toEqual(['tong-quan', 'bai-hoc', 'can-xu-ly', 'nguoi-hoc', 'he-thong']);
    expect(tree.find((s) => s.id === 'tong-quan')?.tabs.map((tab) => tab.id)).toEqual(['viec-can-lam', 'so-lieu']);
    expect(tree.find((s) => s.id === 'bai-hoc')?.tabs.map((tab) => tab.id)).toEqual(['soan', 'duyet', 'phat-hanh']);
    expect(tree.find((s) => s.id === 'bai-hoc')?.tabs.find((tab) => tab.id === 'soan')?.subs.map((sub) => sub.id)).toEqual([
      'lo-trinh', 'kho-hoc-lieu', 'tieng-con-thieu', 'nhap-xuat',
    ]);
    expect(tree.find((s) => s.id === 'bai-hoc')?.tabs.find((tab) => tab.id === 'duyet')?.subs.map((sub) => sub.id)).toEqual([
      'noi-dung', 'tieng-cho-nghe',
    ]);
    expect(tree.find((s) => s.id === 'can-xu-ly')?.tabs.map((tab) => tab.id)).toEqual(['gop-y', 'bao-cao']);
    expect(tree.find((s) => s.id === 'nguoi-hoc')?.tabs.map((tab) => tab.id)).toEqual(['tai-khoan', 'nhom-chat', 'thong-bao', 'su-kien']);
    expect(tree.find((s) => s.id === 'he-thong')?.tabs.map((tab) => tab.id)).toEqual(['tinh-nang', 'bao-tri', 'nhan-vien', 'lich-su']);
    expect(tree.find((s) => s.id === 'he-thong')?.tabs.find((tab) => tab.id === 'lich-su')?.subs.map((sub) => sub.id)).toEqual([
      'nhat-ky', 'viec-nen',
    ]);
  });

  it('biên tập, duyệt, hỗ trợ và tắt cờ sự kiện ẩn đúng mục/thẻ không có quyền', () => {
    const editorNoEvents = buildNavTree(['editor'], false, t);
    expect(editorNoEvents.map((s) => s.id)).toEqual(['tong-quan', 'bai-hoc']);
    expect(editorNoEvents[0]!.tabs).toHaveLength(1);
    expect(editorNoEvents[1]!.tabs.map((tab) => tab.id)).toEqual(['soan', 'duyet']);

    const editorWithEvents = buildNavTree(['editor'], true, t);
    expect(editorWithEvents.map((s) => s.id)).toEqual(['tong-quan', 'bai-hoc', 'nguoi-hoc']);
    expect(editorWithEvents[2]!.tabs.map((tab) => tab.id)).toEqual(['su-kien']);

    const reviewer = buildNavTree(['reviewer'], false, t);
    expect(reviewer.map((s) => s.id)).toEqual(['tong-quan', 'bai-hoc']);
    expect(reviewer[1]!.tabs.map((tab) => tab.id)).toEqual(['soan', 'duyet', 'phat-hanh']);

    const support = buildNavTree(['support'], true, t);
    expect(support.map((s) => s.id)).toEqual(['tong-quan', 'can-xu-ly', 'nguoi-hoc']);
    expect(support.map((s) => s.tabs.map((tab) => tab.id))).toEqual([
      ['viec-can-lam'],
      ['gop-y'],
      ['tai-khoan'],
    ]);

    expect(buildNavTree([], true, t)).toEqual([]);
  });

  it('đọc/ghi hash và chuyển hash không có quyền về thẻ hợp lệ', () => {
    const supportTree = buildNavTree(['support'], false, t);
    expect(parseHash('#bai-hoc/soan/tieng-con-thieu')).toEqual({
      section: 'bai-hoc',
      tab: 'soan',
      sub: 'tieng-con-thieu',
    });
    expect(resolveRoute(supportTree, parseHash('#he-thong/nhan-vien'))).toEqual({
      section: 'tong-quan',
      tab: 'viec-can-lam',
    });
    expect(resolveRoute(supportTree, parseHash('#can-xu-ly/bao-cao'))).toEqual({
      section: 'can-xu-ly',
      tab: 'gop-y',
    });

    const ownerTree = buildNavTree(['owner'], false, t);
    const resolved = resolveRoute(ownerTree, parseHash('#bai-hoc/soan'));
    expect(resolved).toEqual({ section: 'bai-hoc', tab: 'soan', sub: 'lo-trinh' });
    expect(formatHash(resolved!)).toBe('#bai-hoc/soan/lo-trinh');
    expect(routeEquals(resolved, { section: 'bai-hoc', tab: 'soan', sub: 'lo-trinh' })).toBe(true);
    expect(routeEquals(resolved, { section: 'bai-hoc', tab: 'soan', sub: 'kho-hoc-lieu' })).toBe(false);
  });
});
