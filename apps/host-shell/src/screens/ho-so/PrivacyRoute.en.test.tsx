import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

vi.hoisted(() => {
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-US' }, configurable: true });
});

describe('Privacy policy (en) by AI provider', () => {
  it('lists Google (Gemini), Groq, OpenRouter, data types and possible use to improve their services', async () => {
    const { default: PrivacyRoute } = await import('./PrivacyRoute');
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PrivacyRoute />
      </MemoryRouter>
    );
    for (const s of ['OpenRouter', 'improve their services']) expect(html).toContain(s);
    expect(html).toContain('Google (Gemini): receives text messages, photos, video-call frames and voice recordings (for speech-to-text and pronunciation scoring) first. The app uses Google’s free plan, so Google may use the content you send to improve its products, and human reviewers may view or listen to it.');
    expect(html).toContain('Groq: a fallback when Google is busy. It then receives text messages, voice recordings (for speech-to-text and pronunciation scoring), photos and video-call frames.');
    expect(html).not.toContain('From version 4, the app asks you');
    expect(html).toContain('phvformail@gmail.com');
    expect(html).toContain('30 days');
    expect(html).toContain('Live calls (beta)');
    expect(html).toContain('your voice and anything you type go straight to Google Gemini');
    expect(html).toContain('one image per second from your camera');
    expect(html).toContain('Bé Cu Tít does not keep the captions.');
    expect(html).not.toContain('[To fill in');
  });
});
