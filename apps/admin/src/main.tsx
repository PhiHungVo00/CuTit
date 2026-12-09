import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './styles.css';
import { App } from './App.js';
import { I18nProvider } from './i18n.js';
import { createSessionHandle } from './session.js';

// Bản sáng duy nhất (bản tối làm sau cùng theo bản bàn giao thiết kế). Không script nội tuyến: CSP chỉ cho script từ chính trang.
document.documentElement.setAttribute('data-theme', 'light');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App handle={createSessionHandle()} />
    </I18nProvider>
  </StrictMode>
);
