import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

const blockPinch = (e: Event) => {
  if (e.target instanceof Element && e.target.closest('.maplibregl-map')) return;
  if ('touches' in e && (e as TouchEvent).touches.length < 2) return;
  e.preventDefault();
};
document.addEventListener('gesturestart', blockPinch, { passive: false });
document.addEventListener('gesturechange', blockPinch, { passive: false });
document.addEventListener('touchmove', blockPinch, { passive: false });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
