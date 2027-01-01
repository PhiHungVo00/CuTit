import { fireEvent, render, screen } from '@testing-library/react';
import type { AdminSessionInfo } from '@vietlearning/contracts/api';
import { expect, it, vi } from 'vitest';
import { AdminGuide } from './AdminGuide';
import type { AdminStep } from './AdminSpotlight';
import { I18nProvider } from './i18n';

vi.mock('./AdminSpotlight.js', () => ({
  findAdminTarget: () => true,
  AdminSpotlight: ({ steps }: { steps: AdminStep[] }) => <ol>{steps.map(({ id, text }) => <li key={id}>{text}</li>)}</ol>,
}));

const info: AdminSessionInfo = {
  roles: ['owner'],
  userIdShort: 'owner01',
};

it.each([
  { lang: 'vi', trigger: 'Hướng dẫn quản trị', missing: 'Tiếng còn thiếu', units: 'Ngừng dùng bài', sentence: 'Hiện ở màn Ghép câu', overview: 'Bấm vào một thẻ' },
  { lang: 'en', trigger: 'Admin guide', missing: 'Missing audio', units: 'Deactivate lesson', sentence: 'Show in Sentence Builder', overview: 'Select any card' },
] as const)('hướng dẫn riêng theo menu mới cho Tiếng còn thiếu và các thao tác soạn bài ($lang)', ({ lang, trigger, missing, units, sentence, overview }) => {
  render(<I18nProvider initial={lang}>
    <AdminGuide
      info={info}
      current="overview"
      compact
      entries={[
        { id: 'overview', label: 'Overview', selector: '[data-admin-guide="nav-sec-tong-quan"]', topic: 'overview' },
        { id: 'missing', label: missing, selector: '[data-admin-guide="nav-tab-bai-hoc-soan"]', topic: 'audio-coverage' },
        { id: 'units', label: 'Units', selector: '[data-admin-guide="nav-sec-bai-hoc"]', topic: 'units' },
        { id: 'content', label: 'Content', selector: '[data-admin-guide="nav-tab-bai-hoc-duyet"]', topic: 'content' },
      ]}
    />
  </I18nProvider>);
  fireEvent.click(screen.getByRole('button', { name: trigger }));
  for (const text of [overview, missing, units, sentence]) expect(screen.getByText(new RegExp(text))).toBeTruthy();
});
