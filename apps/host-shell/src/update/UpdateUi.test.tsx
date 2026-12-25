import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ForcedUpdate } from './ForcedUpdate';
import { ForcedOfflineBanner, UpdatePrompt } from './UpdatePrompt';
import { updateMessages } from './updateI18n';

// Ngôn ngữ mặc định theo navigator.language: ghim tiếng Việt trước khi module state nạp (như TabBar.test)
vi.hoisted(() => {
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'vi-VN' }, configurable: true });
});

describe('ForcedUpdate', () => {
  const html = renderToStaticMarkup(<ForcedUpdate onUpdate={() => undefined} />);
  it('alertdialog modal, có tiêu đề + mô tả, KHÔNG có nút đóng, đúng một nút', () => {
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="update-forced-title"');
    expect(html).toContain('Cần cập nhật để học tiếp');
    expect(html).toContain('Tiến độ của bạn vẫn được giữ an toàn.');
    expect((html.match(/<button/g) ?? []).length).toBe(1);
    expect(html).toContain('Cập nhật ngay');
    expect(html).not.toMatch(/aria-label="[^"]*(Đóng|Close)/i);
  });
  it('lỗi mở cửa hàng hiện trong màn (role=alert) khi kênh báo', () => {
    const withErr = renderToStaticMarkup(<ForcedUpdate onUpdate={() => undefined} errorKey="openStoreFailed" />);
    expect(withErr).toContain('Không mở được cửa hàng');
    expect(withErr).toContain('role="alert"');
  });
  it('applying trên web: hiện webApplying, progress không xác định, nút chính disabled', () => {
    const applying = renderToStaticMarkup(<ForcedUpdate onUpdate={() => undefined} applying />);
    expect(applying).toContain('Đang tải bản mới…');
    expect(applying).toContain('role="progressbar"');
    expect(applying).toContain('aria-label="Đang tải bản mới…"');
    expect(applying).not.toContain('<progress');
    expect(applying).not.toContain('aria-valuenow');
    expect(applying).toContain('disabled');
  });
});

describe('UpdatePrompt', () => {
  it('nhắc mềm: dialog modal có tiêu đề, mô tả, phiên bản, Để sau + Cập nhật', () => {
    const html = renderToStaticMarkup(<UpdatePrompt kind="soft" version="1.5.2" notes={null} onPrimary={() => undefined} onLater={() => undefined} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="update-prompt-title"');
    expect(html).toContain('aria-describedby="update-prompt-body"');
    expect(html).toContain('Có bản mới');
    expect(html).toContain('1.5.2');
    expect(html).toContain('Để sau');
    expect(html).toContain('>Cập nhật<');
  });
  it('ghi chú là chữ thuần: <b> hiện nguyên văn (đã escape), không thành thẻ', () => {
    const html = renderToStaticMarkup(<UpdatePrompt kind="soft" version="1.5.2" notes={{ vi: '<b>x</b>', en: '<b>x</b>' }} onPrimary={() => undefined} />);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>x</b>');
  });
  it('vùng chạm nút ≥ 44px', () => {
    const html = renderToStaticMarkup(<UpdatePrompt kind="soft" version="1" onPrimary={() => undefined} onLater={() => undefined} />);
    expect((html.match(/min-height:44px/g) ?? []).length).toBe(2);
  });
  it('tải xong: thẻ restartTitle + nút khởi động lại; đang tải: thanh tiến độ', () => {
    expect(renderToStaticMarkup(<UpdatePrompt kind="ready" onPrimary={() => undefined} />)).toContain('Đã tải xong bản mới');
    const dl = renderToStaticMarkup(<UpdatePrompt kind="downloading" percent={40} />);
    expect(dl).toContain('Đang tải bản mới… 40%');
    expect(dl).toContain('role="progressbar"');
  });
  it('thẻ tải lại của web', () => {
    const html = renderToStaticMarkup(<UpdatePrompt kind="webReload" onPrimary={() => undefined} onLater={() => undefined} />);
    expect(html).toContain('Có bản mới — tải lại?');
    expect(html).toContain('>Tải lại<');
  });
  it('lỗi webNotReady: có nút thử lại Cập nhật và Để sau; lỗi khác không có nút chính', () => {
    const html = renderToStaticMarkup(<UpdatePrompt kind="error" errorKey="webNotReady" onPrimary={() => undefined} onLater={() => undefined} />);
    expect(html).toContain('Chưa tải được bản mới');
    expect(html).toContain('>Cập nhật<');
    expect(html).toContain('Để sau');
    expect((html.match(/<button/g) ?? []).length).toBe(2);
    const other = renderToStaticMarkup(<UpdatePrompt kind="error" errorKey="openStoreFailed" onPrimary={() => undefined} onLater={() => undefined} />);
    expect(other).toContain('Không mở được cửa hàng');
    expect(other).toContain('Để sau');
    expect((other.match(/<button/g) ?? []).length).toBe(1);
    expect(other).not.toContain('>Cập nhật<');
  });
  it('đang tải bản web (applying): tiêu đề, mô tả, progress không xác định, chỉ nút Để sau', () => {
    const html = renderToStaticMarkup(<UpdatePrompt kind="applying" />);
    expect(html).toContain('Đang tải bản mới…');
    expect(html).toContain('Xong sẽ tự mở lại. Tiến độ được giữ nguyên.');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-label="Đang tải bản mới…"');
    expect(html).not.toContain('<progress');
    expect(html).not.toContain('aria-valuenow');
    expect((html.match(/<button/g) ?? []).length).toBe(1);
    expect(html).toContain('Để sau');
  });
  it('dải forcedOffline', () => {
    expect(renderToStaticMarkup(<ForcedOfflineBanner />)).toContain('Cần cập nhật khi có mạng · Bài đã tải vẫn học được');
  });
});

describe('thẻ APK (Task 7)', () => {
  const noop = async () => undefined;
  it('sẵn sàng cài / hỏi dữ liệu di động / xin quyền / lỗi: đúng chữ bảng 5.8, ≥ 44px', () => {
    const ready = renderToStaticMarkup(<UpdatePrompt kind="apk" card={{ kind: 'ready', version: '1.5.2', install: noop }} onLater={() => undefined} />);
    expect(ready).toContain('Đã tải xong bản mới 1.5.2');
    expect(ready).toContain('>Cài đặt<');
    expect(ready).toContain('Để sau');
    const metered = renderToStaticMarkup(<UpdatePrompt kind="apk" card={{ kind: 'metered', sizeMb: 30, downloadNow: noop, waitWifi: () => undefined }} />);
    expect(metered).toContain('Bản cập nhật khoảng 30 MB. Tải bằng dữ liệu di động?');
    expect(metered).toContain('Tải ngay');
    expect(metered).toContain('Đợi Wi-Fi');
    const allow = renderToStaticMarkup(<UpdatePrompt kind="apk" card={{ kind: 'allow', openSettings: noop }} />);
    expect(allow).toContain('Cho phép Bé Cu Tít cài bản cập nhật');
    expect(allow).toContain('Mở Cài đặt');
    expect(allow).toContain('<ol');
    expect((allow.match(/<li>/g) ?? [])).toHaveLength(2);
    const failed = renderToStaticMarkup(<UpdatePrompt kind="apk" card={{ kind: 'failed', retry: noop, openPage: () => undefined }} />);
    expect(failed).toContain('Không cập nhật được.');
    expect(failed).toContain('Mở trang tải');
    expect((failed.match(/min-height:44px/g) ?? []).length).toBe(2);
  });
  it('màn bắt buộc hiện % tải (không cho bấm lại) và thẻ xin quyền thay nút chính', () => {
    const dl = renderToStaticMarkup(<ForcedUpdate onUpdate={() => undefined} percent={42} />);
    expect(dl).toContain('Đang tải bản mới… 42%');
    expect(dl).toContain('role="progressbar"');
    expect(dl).toContain('disabled');
    const allow = renderToStaticMarkup(<ForcedUpdate onUpdate={() => undefined} card={{ kind: 'allow', openSettings: async () => undefined }} />);
    expect(allow).toContain('Cho phép Bé Cu Tít cài bản cập nhật');
    expect(allow).toContain('Mở Cài đặt');
    expect(allow).toContain('<ol');
    expect((allow.match(/<li>/g) ?? [])).toHaveLength(2);
    expect((allow.match(/<button/g) ?? []).length).toBe(1);
  });
});

describe('updateI18n', () => {
  it('chuỗi tiêu đề, phiên bản tải xong và tải lại', () => {
    // t() đọc ngôn ngữ từ store; ở đây chỉ kiểm khóa tồn tại cho vi (en được TypeScript ép đủ khóa)
    expect(updateMessages.t('softTitle')).toBe('Có bản mới');
    expect(updateMessages.t('apkReadyTitle', { version: '2.0.0' })).toContain('2.0.0');
    expect(updateMessages.t('webReloadAction')).toBe('Tải lại');
    expect(updateMessages.t('webApplying')).toBe('Đang tải bản mới…');
    expect(updateMessages.t('webNotReady')).toContain('Chưa tải được bản mới');
  });
});
