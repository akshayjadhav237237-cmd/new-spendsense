import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { initCrashLogging } from './core/logging';

if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
  performance.mark('ss:main-start');
}

// Initialize global on-device crash and unhandled error logging
initCrashLogging();

// Android WebView can come back from the background with its painted tiles dropped and
// show a blank page until something changes. Nudge one repaint when the app is visible again.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const root = document.getElementById('root');
  if (!root) return;
  root.style.opacity = '0.999';
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      root.style.opacity = '';
    });
  });
});

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
