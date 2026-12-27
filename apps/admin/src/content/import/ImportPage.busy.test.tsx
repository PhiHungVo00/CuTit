import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import { I18nProvider } from '../../i18n';
import { ImportPage, type ImportApi } from './ImportPage';

function failingApi(code: 'import_queue_full' | 'ai_import_quota'): ImportApi {
  return {
    contentImport: vi.fn().mockRejectedValue(new AdminRequestError('rate-limited', `Gateway trả 429 (${code})`, 429, code)),
    contentImportJob: vi.fn(),
    contentImportAccept: vi.fn(),
    contentImportTemplate: vi.fn(),
    contentExport: vi.fn(),
  };
}

it.each([
  {
    lang: 'vi',
    code: 'import_queue_full',
    file: new File(['vi,en'], 'words.csv', { type: 'text/csv' }),
    expected: 'Hàng chờ tệp nhập đang đầy. Hãy đợi các tệp hiện tại xử lý xong rồi thử lại.',
    loginRate: /Sai quá nhiều lần/,
  },
  {
    lang: 'en',
    code: 'import_queue_full',
    file: new File(['vi,en'], 'words.csv', { type: 'text/csv' }),
    expected: 'The import queue is full. Wait for current files to finish processing, then try again.',
    loginRate: /Too many wrong attempts/,
  },
  {
    lang: 'vi',
    code: 'ai_import_quota',
    file: new File(['%PDF'], 'bai-hoc.pdf', { type: 'application/pdf' }),
    expected: 'Bạn đã hết lượt nhập bằng AI trong 24 giờ qua. Hãy thử lại sau, hoặc nhập JSON, XLSX, CSV và ZIP.',
    loginRate: /Sai quá nhiều lần/,
  },
  {
    lang: 'en',
    code: 'ai_import_quota',
    file: new File(['%PDF'], 'bai-hoc.pdf', { type: 'application/pdf' }),
    expected: 'You have reached your AI import limit for the past 24 hours. Try again later, or import JSON, XLSX, CSV, and ZIP.',
    loginRate: /Too many wrong attempts/,
  },
] as const)('hiển thị đúng thông báo khi 429 $code ($lang)', async ({ lang, code, file, expected, loginRate }) => {
  const api = failingApi(code);
  const user = userEvent.setup();
  render(<I18nProvider initial={lang}><ImportPage api={api} openContent={vi.fn()} /></I18nProvider>);
  await user.upload(screen.getByLabelText(lang === 'vi' ? 'Tệp nội dung' : 'Content file'), file);
  await user.click(screen.getByRole('button', { name: lang === 'vi' ? 'Xem trước' : 'Preview' }));
  expect(await screen.findByText(expected)).toBeTruthy();
  expect(screen.queryByText(loginRate)).toBeNull();
});
