import type { ComponentType } from 'react';
import { CultureSubScreen } from './CultureSubScreen';
import { DialectSubScreen } from './DialectSubScreen';
import { DrillSubScreen } from './DrillSubScreen';
import { HelpSubScreen } from './HelpSubScreen';
import { HonorificSubScreen } from './HonorificSubScreen';
import { ProgressSubScreen } from './ProgressSubScreen';
import { RoleplaySubScreen } from './RoleplaySubScreen';
import { SentenceSubScreen } from './SentenceSubScreen';
import { SettingsSubScreen, StudySettingsSubScreen } from './SettingsSubScreen';
import { ToneGymSubScreen } from './ToneGymSubScreen';
import { ToneLabSubScreen } from './ToneLabSubScreen';
import { DeleteAccountRoute } from './DeleteAccountRoute';
import { GuidePage, PrivacyPage, StatusPage, TermsPage } from './HelpPages';
import { FeedbackPage, MyFeedbackPage } from './FeedbackPages';
import { AccountPage, AppearancePage, LanguagePage, LockedAccountPage, MotionPage, PrivacySettingsPage, SoundPage } from './SettingsPages';
import { EventPrivacyPage } from './EventPrivacyPage';
import { DisplayNameScreen } from '../profile/DisplayNameScreen';
import { OnboardingPage } from './OnboardingPage';
import { AvatarPage } from '../profile/AvatarPage';
import { DailyGoalPage, PathMorePage } from './DailyGoalPage';
import { DAILY_QUEST_PREVIEW, DailyQuestReview } from '../lesson/DailyQuestReview';
import { NotificationsScreen } from '../notifications/NotificationsScreen';
import { CompeteScreen } from '../friends/CompeteScreen';

export type SubRouteProps = {
  onBack(): void;
  open(route: string): void;
  previousRoute?: string;
  replace?(route: string): void;
  route?: string;
};

/** Các màn con: khóa là đường dẫn như bản web (vd. '/cai-dat'). */
export const moreRoutes: Record<string, ComponentType<SubRouteProps>> = {
  '/cai-dat': SettingsSubScreen,
  '/cai-dat/hoc': StudySettingsSubScreen,
  '/cai-dat/giao-dien': AppearancePage,
  '/cai-dat/ngon-ngu': LanguagePage,
  '/cai-dat/am-thanh': SoundPage,
  '/cai-dat/chuyen-dong': MotionPage,
  '/cai-dat/quyen-rieng-tu': PrivacySettingsPage,
  '/cai-dat/quyen-rieng-tu/bang-diem': EventPrivacyPage,
  '/cai-dat/tai-khoan': AccountPage,
  '/tai-khoan-bi-khoa': LockedAccountPage,
  '/tien-do': ProgressSubScreen,
  '/hoc/them': PathMorePage,
  '/muc-tieu': DailyGoalPage,
  ...(DAILY_QUEST_PREVIEW ? { '/on-tap/nhiem-vu': DailyQuestReview } : {}),
  '/tro-giup': HelpSubScreen,
  '/huong-dan': GuidePage,
  '/tinh-trang': StatusPage,
  '/dieu-khoan': TermsPage,
  '/quyen-rieng-tu': PrivacyPage,
  '/xoa-tai-khoan': DeleteAccountRoute,
  '/gop-y': FeedbackPage,
  '/gop-y/cua-toi': MyFeedbackPage,
  '/ho-so/ten-hien-thi': DisplayNameScreen,
  '/ho-so/nhan-vat': AvatarPage,
  '/bat-dau': OnboardingPage,
  '/luyen-tap': DrillSubScreen,
  '/ghep-cau': SentenceSubScreen,
  '/phuong-ngu': DialectSubScreen,
  '/xung-ho': HonorificSubScreen,
  '/van-hoa': CultureSubScreen,
  '/nhap-vai': RoleplaySubScreen,
  '/phong-thanh': ToneGymSubScreen,
  '/phat-am': ToneLabSubScreen,
  '/thong-bao': NotificationsScreen,
  '/thi-dua': CompeteScreen,
};
