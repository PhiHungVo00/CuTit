import { APP_PAGE_MESSAGES } from '../../../../packages/content/src/pages/appPages';
import { useAppPageText } from '../content/useAppPageText';
import { useUiLanguage } from '../i18n';
import { guideMessages } from '../i18n/help';
import { spotlightMessages } from '../i18n/shell';
import type { PageTourId, TourId } from './pageTourId';
import { tourLesson, type TourTargetId } from './tourTargets';

export type TourAction = {
  label: string;
  getPath: () => string | null;
};

export type TourStep = {
  target: TourTargetId;
  title: string;
  copy: string;
  actions?: readonly TourAction[];
};

export type Tour = {
  id: TourId | string;
  steps: readonly TourStep[];
};

const PAGES = {
  'luyen-tap-chung': ['tourPractice', 'practice-review', 'phat-am', 'ghep-cau'],
  'hoi-thoai': ['tourChat', 'chat-write', 'chat-suggestions', 'chat-tools'],
  'ban-be': ['tourFriends', 'friends-find', 'friends-inbox', 'friends-invite', 'friends-compete'],
  'ho-so': ['tourProfile', 'profile-progress', 'profile-settings'],
  'on-tap': ['tourReview', 'review-intro', 'review-cards', 'review-mistakes', 'review-tones'],
  'phat-am': ['tourTone', 'tone-pick', 'tone-listen', 'tone-record'],
  'ghep-cau': ['tourSentence', 'sentence-prompt', 'sentence-words', 'sentence-build'],
  'xung-ho': ['tourHonorific', 'honorific-people', 'honorific-example', 'honorific-table'],
  'nhap-vai': ['tourRoleplay', 'roleplay-intro', 'roleplay-start'],
  'bai-hoc': ['tourLesson', 'lesson-progress', 'lesson-activity'],
} as const satisfies Record<PageTourId, readonly [keyof typeof APP_PAGE_MESSAGES['page-guide']['vi'], ...TourTargetId[]]>;

const HOME = [
  'tourHome',
  'tab:hoc',
  'tab:luyen-tap',
  'tab:cu-tit',
  'tab:ban-be',
  'tab:ho-so',
  'home-map',
  'home-lesson',
  'home-guide',
] as const;

/**
 * Đọc nội dung từng bước trực tiếp từ `page-guide` (`packages/content/src/data/app-pages.json`)
 * qua `useAppPageText` — không sao chép chữ thành bản thứ hai. Khớp `useTour` trong `LearnerSpotlight.tsx` của web.
 */
export function useTour(id: TourId): Tour {
  const text = useAppPageText('page-guide', guideMessages.useT());
  const language = useUiLanguage();
  const t = spotlightMessages.useT();
  const [key, ...targets] = id === 'hoc' ? HOME : PAGES[id];
  const lines = text(key).split(/\r?\n/);
  const fallback = APP_PAGE_MESSAGES['page-guide'][language][key].split(/\r?\n/);

  const steps: TourStep[] = targets.map((target, index) => {
    const [title, copy] = (lines[index] || '').split(' | ');
    const [defaultTitle, defaultCopy] = (fallback[index] || '').split(' | ');
    const actions: TourAction[] | undefined =
      target === 'home-lesson'
        ? [
            {
              label: t('start'),
              getPath: () => {
                const path = tourLesson()?.path;
                return path && /^\/bai-hoc\/[\w-]+$/.test(path) ? path : null;
              },
            },
            {
              label: t('book'),
              getPath: () => '/huong-dan?fromWelcome=1',
            },
          ]
        : undefined;
    return {
      target,
      title: title?.trim() || defaultTitle || '',
      copy: copy?.trim() || defaultCopy || '',
      actions,
    };
  });

  // Giữ vị trí các dòng nội dung đã phát hành và kết tour màn Học ở nút mở bài.
  if (id === 'hoc') {
    const guide = steps.pop();
    if (guide) steps.splice(steps.length - 1, 0, guide);
  }

  return { id, steps };
}
