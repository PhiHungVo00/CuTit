import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n';
import { ImportPage, type ImportApi } from './ImportPage';

it.each([
  { lang: 'vi', all: 'Sẽ lưu 3 mục: 2 từ, 1 câu', picked: 'Sẽ lưu 2 mục: 1 từ, 1 câu', done: 'Đã lưu 2 mục vào bản nháp', word: 'Từ: cà tím', sentence: 'Câu: Em ăn cà tím.', draft: 'Bản nháp', open: 'Đi tới Kho nội dung' },
  { lang: 'en', all: 'Will save 3 items: 2 words, 1 sentence', picked: 'Will save 2 items: 1 word, 1 sentence', done: 'Saved 2 items as drafts', word: 'Word: cà tím', sentence: 'Sentence: Em ăn cà tím.', draft: 'Draft', open: 'Go to Content Library' },
] as const)('liệt kê đúng các mục được chọn và đã lưu ($lang)', async ({ lang, all, picked, done, word, sentence, draft, open }) => {
  const id = '19365637-2c20-4610-9d01-a2b50c82f033';
  const api: ImportApi = {
    contentImport: vi.fn().mockResolvedValue({ jobId: id }),
    contentImportJob: vi.fn().mockResolvedValue({
      status: 'ready',
      result: {
        added: [
          { row: 1, id: 'new:1', kind: 'word', doc: { vi: 'cà tím', en: 'eggplant' } },
          { row: 3, id: 'new:3', kind: 'word', doc: { vi: 'chó', en: 'dog' } },
        ],
        changed: [{ row: 4, id: 'cs4', kind: 'sentence', before: { text: 'Em ăn xoài.' }, after: { text: 'Em ăn cà tím.' } }],
        unchanged: [],
        errors: [{ row: 2, column: 'vi', message: 'Cần điền từ tiếng Việt.', code: 'invalid_value' }],
      },
    }),
    contentImportAccept: vi.fn().mockResolvedValue({ drafts: ['cs4', 'w42'] }),
    contentImportTemplate: vi.fn(),
    contentExport: vi.fn(),
  };
  const user = userEvent.setup();
  const openContent = vi.fn();
  const accept = lang === 'vi' ? 'Nhận vào nháp' : 'Save as drafts';
  render(<I18nProvider initial={lang}><ImportPage api={api} openContent={openContent} /></I18nProvider>);
  expect(screen.queryByRole('button', { name: accept })).toBeNull();
  await user.upload(screen.getByLabelText(lang === 'vi' ? 'Tệp nội dung' : 'Content file'), new File(['vi,en'], 'words.csv', { type: 'text/csv' }));
  await user.click(screen.getByRole('button', { name: lang === 'vi' ? 'Xem trước' : 'Preview' }));
  const table = await screen.findByRole('table');
  expect(within(table).getByText(lang === 'vi' ? 'Cột vi' : 'Column vi')).toBeTruthy();
  expect(within(table).getAllByRole('checkbox')).toHaveLength(3);
  expect(screen.getByText(all)).toBeTruthy();
  expect(api.contentImportAccept).not.toHaveBeenCalled();
  await user.click(within(table).getByRole('checkbox', { name: lang === 'vi' ? 'Chọn dòng 3' : 'Select row 3' }));
  expect(screen.getByText(picked)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: accept }));
  expect(api.contentImportAccept).toHaveBeenCalledWith(id, [1, 4]);
  expect(await screen.findByRole('heading', { name: done })).toBeTruthy();
  expect(screen.getByText(word)).toBeTruthy();
  expect(screen.getByText(sentence)).toBeTruthy();
  expect(screen.getAllByText(draft)).toHaveLength(2);
  expect(screen.queryByText(/chó|Em ăn xoài/)).toBeNull();
  await user.click(screen.getByRole('button', { name: open }));
  expect(openContent).toHaveBeenCalledOnce();
});
