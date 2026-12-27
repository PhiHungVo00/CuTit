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
  { lang: 'vi', trigger: 'Hướng dẫn quản trị', audio: 'Tiếng đọc', coverage: 'Tiếng còn thiếu', units: 'Ngừng dùng bài', sentence: 'Hiện ở màn Ghép câu' },
  { lang: 'en', trigger: 'Admin guide', audio: 'Speech audio', coverage: 'Missing audio', units: 'Deactivate lesson', sentence: 'Show in Sentence Builder' },
] as const)('hướng dẫn riêng cho Tiếng đọc và các thao tác soạn bài ($lang)', ({ lang, trigger, audio, coverage, units, sentence }) => {
  render(<I18nProvider initial={lang}>
    <AdminGuide info={info} current="audio" entries={[{ id: 'audio', label: audio }, { id: 'units', label: 'Units' }, { id: 'content', label: 'Content' }]} />
  </I18nProvider>);
  fireEvent.click(screen.getByRole('button', { name: trigger }));
  for (const text of [coverage, units, sentence]) expect(screen.getByText(new RegExp(text))).toBeTruthy();
});
