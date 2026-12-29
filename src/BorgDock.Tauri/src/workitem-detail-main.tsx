import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/index.css';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { WorkItemDetailApp } from './components/work-items/WorkItemDetailApp';
import { startWindowLog } from './services/logger';
import { startResponsivenessMonitor } from './services/responsiveness';
import { disableDefaultContextMenu } from './utils/disable-default-context-menu';
import { startWindowTheme } from './utils/theme';
import { startWindowFrame } from './utils/window-frame';

// Theme and reduced motion follow the saved settings (and later changes from
// any window); public/theme-boot.js already set them before first paint.
startWindowTheme();
startWindowFrame();

disableDefaultContextMenu();
startWindowLog('workitem-detail');
startResponsivenessMonitor();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <WorkItemDetailApp />
    </ErrorBoundary>
  </React.StrictMode>,
);
