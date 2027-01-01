import { useEffect } from 'react';
import { storeUrlFor } from '../platform/appLinks';

/** Target of the footer QR code: sends the visitor to the store for their device. */
export function AppRedirect() {
  const url = storeUrlFor(navigator.userAgent);
  useEffect(() => {
    window.location.replace(url);
  }, [url]);
  return (
    <p className="p-8 text-center text-[14px] text-ink-3">
      Taking you to the store… <a href={url} className="font-semibold underline">Tap here</a> if nothing happens.
    </p>
  );
}
