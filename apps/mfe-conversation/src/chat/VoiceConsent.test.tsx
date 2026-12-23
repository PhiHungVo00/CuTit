import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { t } from '../i18n';
import { VoiceConsent } from './VoiceConsent';

afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

const show = (onAgree = vi.fn()) =>
  render(
    <MemoryRouter>
      <VoiceConsent text="Âm thanh gửi qua Gateway." onAgree={onAgree} onCancel={vi.fn()} />
    </MemoryRouter>
  );

describe('VoiceConsent (hộp đồng ý micro dùng chung cho chat, nhập vai, gọi thoại)', () => {
  it('có link tới chính sách quyền riêng tư /quyen-rieng-tu', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    show();
    const link = screen.getByRole('link', { name: 'Đọc chính sách quyền riêng tư' });
    expect(link.getAttribute('href')).toBe('/quyen-rieng-tu');
  });

  it('tiếng Anh', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(screen.getByRole('link', { name: 'Read the privacy policy' }).getAttribute('href')).toBe('/quyen-rieng-tu');
  });

  it('đồng ý => ghi nhận consent voice', () => {
    const onAgree = vi.fn();
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    show(onAgree);
    fireEvent.click(screen.getByRole('button', { name: 'Đồng ý, ghi âm' }));
    expect(onAgree).toHaveBeenCalled();
    expect(learnerStore.getState().consents.voice).toBe(true);
  });

  it('tóm tắt hiện sẵn, đoạn đầy đủ gập trong “Chi tiết”; nút chính dính đáy', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    show();
    const summary = screen.getByText('Bản ghi âm được gửi tới Google Gemini (hoặc Groq khi Google bận). Bé Cu Tít không lưu bản ghi. Ứng dụng dùng gói miễn phí nên Google có thể dùng bản ghi để cải thiện sản phẩm và người của Google có thể nghe lại.');
    expect(summary.closest('details')).toBeNull();
    const details = screen.getByText('Chi tiết').closest('details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('Âm thanh gửi qua Gateway.');
    const agree = screen.getByRole('button', { name: 'Đồng ý, ghi âm' });
    expect(agree.parentElement!.className).toContain('sticky');
  });

  it('tóm tắt và “Details” bằng tiếng Anh', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(screen.getByText('Details')).toBeTruthy();
    const summary = screen.getByText('Your recording goes to Google Gemini (or Groq when Google is busy). Bé Cu Tít does not keep it. The app uses Google’s free plan, so Google may use the recording to improve its products, and human reviewers may listen to it.');
    expect(summary.closest('details')).toBeNull();
  });

  it.each([
    ['vi', 'voicePrivacy', 'Bản ghi âm đi qua máy chủ Bé Cu Tít để chuyển thành chữ. Đừng nói thông tin riêng tư. Máy chủ của Google và Groq có thể đặt ở ngoài Việt Nam. Bạn rút lại đồng ý được bất cứ lúc nào trong Tùy chỉnh. Bạn luôn xem và sửa được chữ trước khi gửi.'],
    ['vi', 'voicePrivacyCall', 'Bản ghi âm đi qua máy chủ Bé Cu Tít để chuyển thành chữ. Đừng nói thông tin riêng tư. Máy chủ của Google và Groq có thể đặt ở ngoài Việt Nam. Bạn rút lại đồng ý được bất cứ lúc nào trong Tùy chỉnh. Trong cuộc gọi, lời bạn nói được gửi đi ngay khi bạn ngừng nói.'],
    ['en', 'voicePrivacy', 'Your recording goes through the Bé Cu Tít server to turn speech into text. Please do not share private information. Google and Groq may have servers outside Vietnam. You can withdraw consent at any time in Settings. You can always check and edit the text before sending.'],
    ['en', 'voicePrivacyCall', 'Your recording goes through the Bé Cu Tít server to turn speech into text. Please do not share private information. Google and Groq may have servers outside Vietnam. You can withdraw consent at any time in Settings. During a call, what you say is sent as soon as you stop speaking.'],
  ] as const)('khớp nguyên văn phần chi tiết %s / %s', (uiLanguage, key, expected) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    expect(t(key)).toBe(expected);
  });
});
