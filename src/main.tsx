import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './index.css';
import './i18n';
import { App } from './app/App';
import { initSync } from './sync/controller';
import { applyTheme, useUI } from './store/ui';

// 盡量避免瀏覽器在空間不足時清掉本機資料
void navigator.storage?.persist?.().catch(() => {});

applyTheme(useUI.getState().theme);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () =>
  applyTheme(useUI.getState().theme),
);

if (window.top === window.self || __ALLOW_FRAMES__)
  void initSync().finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <HashRouter>
          <App />
        </HashRouter>
      </StrictMode>,
    );
  });
