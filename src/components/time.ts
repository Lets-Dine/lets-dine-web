export function relativeTime(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.round(days / 7)}w ago`;
  return `${Math.round(days / 30)}mo ago`;
}

/** "Signed in 3h ago" / "Never signed in"; null where the roster carries no sign-in data (the offline demo). */
export function signedInLabel(lastSignInAt: string | null | undefined): string | null {
  if (lastSignInAt === undefined) return null;
  return lastSignInAt ? `Signed in ${relativeTime(lastSignInAt)}` : 'Never signed in';
}

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** "14 Oct" — and the year once it isn't this one, so an old date can't be mistaken for a recent one. */
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}

/** The daybook's stamp on one line: the clock time, with the date before it when the moment isn't from today. */
export function stampText(iso: string): string {
  return new Date(iso).toDateString() === new Date().toDateString() ? clockTime(iso) : `${shortDate(iso)} · ${clockTime(iso)}`;
}

/** "HH:mm" (the form opening hours are stored in) as "9:30 AM"; "24:00" reads "midnight". */
export function clock12(hhmm: string): string {
  if (hhmm === '24:00') return 'midnight';
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
