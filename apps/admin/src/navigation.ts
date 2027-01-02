import type { StaffRoleValue } from '@vietlearning/contracts/api';
import { canEditContent, canReviewContent } from './content/permissions.js';
import type { T } from './i18n.js';
import type { OpsIcon } from './ops.js';
import { can } from './session.js';

export type SectionId = 'tong-quan' | 'bai-hoc' | 'can-xu-ly' | 'nguoi-hoc' | 'he-thong';

export type TabId =
  | 'viec-can-lam' | 'so-lieu'
  | 'soan' | 'duyet' | 'phat-hanh'
  | 'gop-y' | 'bao-cao'
  | 'tai-khoan' | 'nhom-chat' | 'thong-bao' | 'su-kien'
  | 'tinh-nang' | 'bao-tri' | 'nhan-vien' | 'lich-su';

export type SubId =
  | 'lo-trinh' | 'kho-hoc-lieu' | 'tieng-con-thieu' | 'nhap-xuat'
  | 'noi-dung' | 'tieng-cho-nghe'
  | 'nhat-ky' | 'viec-nen';

export type AdminRoute = {
  section: SectionId;
  tab: TabId;
  sub?: SubId;
};

export type NavSub = {
  id: SubId;
  label: string;
};

export type NavTab = {
  id: TabId;
  icon: OpsIcon;
  label: string;
  subs: NavSub[];
};

export type NavSection = {
  id: SectionId;
  icon: OpsIcon;
  label: string;
  tabs: NavTab[];
};

export function hasAnyWorkspaceRole(roles: readonly StaffRoleValue[], hasPrivateEvents: boolean): boolean {
  const mayEdit = canEditContent(roles);
  return (
    mayEdit ||
    can.viewMetrics(roles) ||
    can.manageSettings(roles) ||
    can.viewQueue(roles) ||
    can.viewUsers(roles) ||
    can.viewChatReports(roles) ||
    can.viewAudit(roles) ||
    can.viewJobs(roles) ||
    roles.includes('owner') ||
    (hasPrivateEvents && mayEdit)
  );
}

/**
 * Cây điều hướng 5 mục theo đúng đặc tả và ma trận vai trò.
 * Mục không còn thẻ nào sẽ bị ẩn; mục chỉ còn 1 thẻ vẫn giữ thẻ trong `tabs` nhưng UI không hiện hàng thẻ.
 */
export function buildNavTree(roles: readonly StaffRoleValue[], hasPrivateEvents: boolean, t: T): NavSection[] {
  if (!hasAnyWorkspaceRole(roles, hasPrivateEvents)) return [];

  const mayEdit = canEditContent(roles);
  const mayReview = canReviewContent(roles);
  const isOwner = roles.includes('owner');

  const overviewTabs: NavTab[] = [
    { id: 'viec-can-lam', icon: 'check', label: t('navTabTodo'), subs: [] },
  ];
  if (can.viewMetrics(roles)) {
    overviewTabs.push({ id: 'so-lieu', icon: 'chart', label: t('navTabMetrics'), subs: [] });
  }

  const lessonTabs: NavTab[] = [];
  if (mayEdit) {
    lessonTabs.push({
      id: 'soan',
      icon: 'units',
      label: t('navTabAuthor'),
      subs: [
        { id: 'lo-trinh', label: t('navSubPath') },
        { id: 'kho-hoc-lieu', label: t('navSubLibrary') },
        { id: 'tieng-con-thieu', label: t('navSubMissingAudio') },
        { id: 'nhap-xuat', label: t('navSubImportExport') },
      ],
    });
    lessonTabs.push({
      id: 'duyet',
      icon: 'stamp',
      label: t('navTabReview'),
      subs: [
        { id: 'noi-dung', label: t('navSubReviewContent') },
        { id: 'tieng-cho-nghe', label: t('navSubReviewAudio') },
      ],
    });
  }
  if (mayEdit && mayReview) {
    lessonTabs.push({ id: 'phat-hanh', icon: 'bird', label: t('navTabRelease'), subs: [] });
  }

  const inboxTabs: NavTab[] = [];
  if (can.viewQueue(roles)) {
    inboxTabs.push({ id: 'gop-y', icon: 'inbox', label: t('navTabFeedback'), subs: [] });
  }
  if (can.viewChatReports(roles)) {
    inboxTabs.push({ id: 'bao-cao', icon: 'chat', label: t('navTabReports'), subs: [] });
  }

  const learnerTabs: NavTab[] = [];
  if (can.viewUsers(roles)) {
    learnerTabs.push({ id: 'tai-khoan', icon: 'users', label: t('navTabAccounts'), subs: [] });
  }
  if (isOwner) {
    learnerTabs.push({ id: 'nhom-chat', icon: 'chat', label: t('navTabChatGroups'), subs: [] });
    learnerTabs.push({ id: 'thong-bao', icon: 'megaphone', label: t('navTabBroadcasts'), subs: [] });
  }
  if (hasPrivateEvents && mayEdit) {
    learnerTabs.push({ id: 'su-kien', icon: 'calendar', label: t('navTabEvents'), subs: [] });
  }

  const systemTabs: NavTab[] = [];
  if (can.manageSettings(roles)) {
    systemTabs.push({ id: 'tinh-nang', icon: 'sliders', label: t('navTabFeatures'), subs: [] });
    systemTabs.push({ id: 'bao-tri', icon: 'flame', label: t('navTabMaintenance'), subs: [] });
  }
  if (isOwner) {
    systemTabs.push({ id: 'nhan-vien', icon: 'lock', label: t('navTabStaff'), subs: [] });
  }
  const historySubs: NavSub[] = [];
  if (can.viewAudit(roles)) historySubs.push({ id: 'nhat-ky', label: t('navSubAudit') });
  if (can.viewJobs(roles)) historySubs.push({ id: 'viec-nen', label: t('navSubJobs') });
  if (historySubs.length > 0) {
    systemTabs.push({ id: 'lich-su', icon: 'history', label: t('navTabHistory'), subs: historySubs });
  }

  const sections: NavSection[] = [
    { id: 'tong-quan', icon: 'home', label: t('navSecOverview'), tabs: overviewTabs },
    { id: 'bai-hoc', icon: 'book', label: t('navSecLessons'), tabs: lessonTabs },
    { id: 'can-xu-ly', icon: 'inbox', label: t('navSecInbox'), tabs: inboxTabs },
    { id: 'nguoi-hoc', icon: 'users', label: t('navSecLearners'), tabs: learnerTabs },
    { id: 'he-thong', icon: 'sliders', label: t('navSecSystem'), tabs: systemTabs },
  ];

  return sections.filter((section) => section.tabs.length > 0);
}

export function defaultRouteFor(tree: readonly NavSection[]): AdminRoute | null {
  const section = tree[0];
  const tab = section?.tabs[0];
  if (!section || !tab) return null;
  return tab.subs[0] ? { section: section.id, tab: tab.id, sub: tab.subs[0].id } : { section: section.id, tab: tab.id };
}

export function parseHash(hash: string): { section?: string; tab?: string; sub?: string } {
  const raw = hash.replace(/^#/, '').replace(/^\/+/, '').trim();
  if (!raw) return {};
  const parts = raw.split('/').map((part) => decodeURIComponent(part).trim()).filter(Boolean);
  return { section: parts[0], tab: parts[1], sub: parts[2] };
}

/** Đổi địa chỉ người dùng nhập về đường dẫn hợp lệ mà vai trò hiện tại được phép xem. */
export function resolveRoute(tree: readonly NavSection[], raw: { section?: string; tab?: string; sub?: string }): AdminRoute | null {
  if (tree.length === 0) return null;
  const section = tree.find((s) => s.id === raw.section) ?? tree[0]!;
  const tab = section.tabs.find((t) => t.id === raw.tab) ?? section.tabs[0]!;
  if (tab.subs.length === 0) return { section: section.id, tab: tab.id };
  const sub = tab.subs.find((item) => item.id === raw.sub) ?? tab.subs[0]!;
  return { section: section.id, tab: tab.id, sub: sub.id };
}

export function formatHash(route: AdminRoute): string {
  return route.sub ? `#${route.section}/${route.tab}/${route.sub}` : `#${route.section}/${route.tab}`;
}

export function routeKey(route: AdminRoute): string {
  return route.sub ? `${route.section}/${route.tab}/${route.sub}` : `${route.section}/${route.tab}`;
}

export function routeEquals(a: AdminRoute | null, b: AdminRoute | null): boolean {
  if (!a || !b) return a === b;
  return a.section === b.section && a.tab === b.tab && a.sub === b.sub;
}

export function findRouteNodes(tree: readonly NavSection[], route: AdminRoute): {
  section: NavSection;
  tab: NavTab;
  sub?: NavSub;
} | null {
  const section = tree.find((s) => s.id === route.section);
  const tab = section?.tabs.find((t) => t.id === route.tab);
  if (!section || !tab) return null;
  const sub = route.sub ? tab.subs.find((item) => item.id === route.sub) : undefined;
  return { section, tab, sub };
}
