import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

// Ghim ngôn ngữ trước khi nạp store (renderToStaticMarkup đọc trạng thái khởi tạo)
vi.hoisted(() => {
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'vi-VN' }, configurable: true });
});

describe('Chính sách quyền riêng tư (vi) theo nhà cung cấp AI', () => {
  it('liệt kê Google Gemini, Groq, OpenRouter, loại dữ liệu và việc nhà cung cấp có thể dùng để cải thiện dịch vụ', async () => {
    const { default: PrivacyRoute } = await import('./PrivacyRoute');
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PrivacyRoute />
      </MemoryRouter>
    );
    for (const s of ['OpenRouter', 'cải thiện dịch vụ']) expect(html).toContain(s);
    expect(html).toContain('Google (Gemini): nhận trước tin nhắn chữ, ảnh, khung hình gọi video và bản ghi giọng nói (để chuyển thành chữ và chấm phát âm). Ứng dụng dùng gói miễn phí nên Google có thể dùng nội dung bạn gửi để cải thiện sản phẩm và người của Google có thể xem hoặc nghe lại.');
    expect(html).toContain('Groq: dự phòng khi Google bận; khi đó nhận tin nhắn chữ, bản ghi giọng nói (để chuyển thành chữ và chấm phát âm), ảnh và khung hình gọi video.');
    expect(html).not.toContain('Từ bản 4, ứng dụng hỏi lại');
    expect(html).not.toContain('không chia sẻ dữ liệu cho ai ngoài Google Gemini');
    expect(html).toContain('phvformail@gmail.com');
    const collected = html.match(/<ul[^>]*aria-labelledby="pv-collectTitle"[^>]*>(.*?)<\/ul>/)?.[1];
    for (const s of ["Đăng nhập Google (chỉ khi bạn chọn dùng)","Thông báo đẩy (chỉ trên Android","100 ký tự","60 ngày","7 ngày","địa chỉ IP"]) expect(collected).toContain(s);
    expect(html).toContain('25/12/2026');
    expect(html).toContain('30 ngày');
    expect(html).toContain('Gọi trực tiếp (bản thử)');
    expect(html).toContain('giọng nói và câu bạn gõ được gửi thẳng tới Google Gemini');
    expect(html).toContain('mỗi giây một hình từ camera');
    expect(html).toContain('Bé Cu Tít không lưu phụ đề.');
    expect(html).not.toContain('[Cần điền');
  });
});
