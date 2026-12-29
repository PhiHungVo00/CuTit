import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { learnerStore } from '@vietlearning/state';
import { BUNDLED, CULTURE_CARDS, setContentSource } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { HonorificMatrixScreen } from './HonorificMatrixScreen';
import { CultureGuideScreen } from './culture/CultureGuideScreen';

afterEach(() => {
  cleanup();
  setContentSource(BUNDLED);
  learnerStore.getState().reset();
});

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const showCulture = () =>
  render(
    <MemoryRouter>
      <CultureGuideScreen />
    </MemoryRouter>
  );

describe('Task 12 — mfe-knowledge dùng thành phần chung', () => {
  it('không còn emoji làm icon/nút trong mã nguồn (trừ khung giả lập dev)', () => {
    const emoji = /\p{Extended_Pictographic}/u;
    const offenders = walk(join(__dirname, '..'))
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.|MobileSimulatorFrame/.test(f))
      .filter((f) => emoji.test(readFileSync(f, 'utf8')))
      .map((f) => f.replace(/.*src[\\/]/, ''));
    expect(offenders).toEqual([]);
  });

  it('Xưng hô: mở thẳng ví dụ Bà, không phát một cặp tạm trước lựa chọn đầu tiên', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    const pairs: string[] = [];
    render(<HonorificMatrixScreen onPairChange={({ pairId }) => pairs.push(pairId)} />);
    expect(pairs).toEqual(['h2']);
    expect(screen.getByRole('button', { name: 'Bà' }).getAttribute('aria-pressed')).toBe('true');
    // Bà là bà, không phải Cụ: câu mẫu gọi “Bà”, không gọi “Cụ”
    const sample = document.querySelector('blockquote')?.textContent ?? '';
    expect(sample).toContain('Bà');
    expect(sample).not.toContain('Cụ');
    fireEvent.click(screen.getByRole('button', { name: 'Cô' }));
    expect(screen.getByRole('button', { name: 'Cô' }).getAttribute('aria-pressed')).toBe('true');
    expect(pairs).toHaveLength(2);
    expect(pairs[1]).not.toBe('h2');
    // Quay lại Bà: nút Bà sáng lại, đúng cặp ông bà
    fireEvent.click(screen.getByRole('button', { name: 'Bà' }));
    expect(screen.getByRole('button', { name: 'Bà' }).getAttribute('aria-pressed')).toBe('true');
    expect(pairs[pairs.length - 1]).toBe('h2');
  });

  it('Xưng hô: không còn công tắc sáng/tối (giao diện chỉ đổi ở Cài đặt)', () => {
    render(<HonorificMatrixScreen />);
    expect(screen.queryByRole('radiogroup', { name: /Giao diện|Theme/ })).toBeNull();
    expect(screen.queryByRole('radio', { name: /Gỗ mộc|Tre trúc|Dark wood|Bamboo/ })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('Xưng hô: Bé Cu Tít mách nước hiện bằng ảnh nhân vật', () => {
    render(<HonorificMatrixScreen />);
    expect(screen.getAllByRole('img', { name: /Bé Cu Tít/ }).length).toBeGreaterThan(0);
  });

  it('Văn hóa: tìm không ra thẻ ⇒ trạng thái rỗng có Cu Tít', () => {
    showCulture();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzzzqqqq' } });
    expect(screen.getByRole('img', { name: /Bé Cu Tít/ })).toBeTruthy();
  });

  it('Văn hóa: cập nhật danh sách và nhóm từ gói nội dung đã phát hành', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    showCulture();
    const card = { ...CULTURE_CARDS[0], id: 'cc-1', title: 'Thẻ đã phát hành', category: 'Nhóm mới' };
    act(() => {
      setContentSource({ ...BUNDLED, cultureCards: [card] });
      EventBus.getInstance().emit('content:updated', undefined);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Nhóm mới' }));
    expect(screen.getByRole('heading', { name: card.title })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: CULTURE_CARDS[0].title })).toBeNull();
  });

  it('Văn hóa: thẻ xưng hô thật mở Ma trận đại từ', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    showCulture();
    expect(screen.getByText('Hỏi tuổi để xưng hô')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mở Ma trận xưng hô' }).getAttribute('href')).toBe('/xung-ho');
  });

  it('Culture guide: the related matrix link follows the English UI language', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    showCulture();
    expect(screen.getByText('Asking age to choose pronouns')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the pronoun matrix' }).getAttribute('href')).toBe('/xung-ho');
  });
});
