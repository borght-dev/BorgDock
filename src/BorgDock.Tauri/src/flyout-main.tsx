import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/index.css';
import { FlyoutApp } from './components/flyout/FlyoutApp';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { startWindowLog } from './services/logger';
import { startResponsivenessMonitor } from './services/responsiveness';
import { disableDefaultContextMenu } from './utils/disable-default-context-menu';
import { startWindowTheme } from './utils/theme';

// Theme and reduced motion follow the saved settings (and later changes from
// any window); public/theme-boot.js already set them before first paint.
startWindowTheme();

disableDefaultContextMenu();

// Route console.* into tauri-plugin-log so logs from the flyout reach
// %APPDATA%/BorgDock/logs/borgdock.log alongside main-window logs.
const bootLog = startWindowLog('flyout');
startResponsivenessMonitor();

bootLog.info('bootstrap start', {
  href: window.location.href,
  hasTauri: '__TAURI_INTERNALS__' in window,
});

try {
  const root = document.getElementById('root');
  if (!root) throw new Error('#root element not found in flyout.html');
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <ErrorBoundary>
        <FlyoutApp />
      </ErrorBoundary>
    </React.StrictMode>,
  );
  bootLog.info('React mounted');
} catch (err) {
  bootLog.error('React mount failed', err);
}
