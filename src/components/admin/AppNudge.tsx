import { useState } from 'react';
import { Info, X } from '../icons';
import { cx } from '../ui';
import { PLAY_STORE_URL } from '../../platform/appLinks';
import { ADMIN_GHOST, ADMIN_QUIET } from './kit';

const KEY = 'feastox.appNudgeDismissed';

// Android browser only, and not the installed PWA (standalone) where the user already has an app-like icon.
function shouldShow() {
  try {
    if (localStorage.getItem(KEY) === '1') return false;
  } catch {
    /* storage blocked: still show, dismiss lasts this visit */
  }
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  return /Android/i.test(navigator.userAgent) && !standalone;
}

export function AppNudge() {
  const [show, setShow] = useState(shouldShow);
  if (!show) return null;
  const dismiss = () => {
    setShow(false);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* ignore */
    }
  };
  return (
    <div
      role="status"
      className={cx('mb-5 flex items-center gap-3 rounded-2xl bg-ink/[0.04] px-4 py-3 ring-1 ring-inset ring-ink/10')}
    >
      <Info size={18} className="shrink-0 text-ink-3" />
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink-2">
        <span className="font-semibold text-ink">Feastox is on Android.</span> Get the app for faster, smoother service.
      </p>
      <a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className={cx(ADMIN_GHOST, 'h-9 shrink-0 px-3.5 text-[13px]')}>
        Install
      </a>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className={cx(ADMIN_QUIET, 'size-9 shrink-0 px-0')}>
        <X size={15} />
      </button>
    </div>
  );
}
