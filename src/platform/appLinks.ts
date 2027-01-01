export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.feastox.feastox_mobile';
/** What the footer QR encodes; /app picks the store per device. */
export const APP_LINK = 'https://feastox.com/app';
// ponytail: no iOS app yet; iPhones fall back to the Play Store page. Set this once it is on the App Store.
export const APP_STORE_URL = '';

/** Where a scan of the footer QR (feastox.com/app) should land for this device. */
export function storeUrlFor(userAgent: string) {
  return /iPhone|iPad|iPod/i.test(userAgent) && APP_STORE_URL ? APP_STORE_URL : PLAY_STORE_URL;
}
