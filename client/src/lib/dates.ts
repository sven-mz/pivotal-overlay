// The server stores UTC as "YYYY-MM-DD HH:MM:SS". The admin shows local time.
export function parseServerDate(value: string) {
  return new Date(value.replace(' ', 'T') + 'Z');
}

/** Value for a datetime-local input, in local time. */
export function toInputValue(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

/** "Today, 21:00", "Tomorrow, 21:00" or "17 Jan, 15:00". The year is added when it is not close by. */
export function formatMatchDate(value: string, now = new Date()) {
  const date = parseServerDate(value);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(date) - day(now)) / 86400000);
  const far = Math.abs(days) > 180;
  const name = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday'
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(far && { year: 'numeric' }) });
  return name + ', ' + date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** Upcoming matches, the next one first. Matches whose start has passed still count: they wait for game data. */
export function upcomingOf<T extends { status: string; match_date?: string | null }>(matches: T[]) {
  const start = (m: T) => m.match_date ? parseServerDate(m.match_date).getTime() : Infinity;
  return matches.filter(m => m.status === 'upcoming').sort((a, b) => start(a) - start(b) || 0);
}

/** The match that was completed last, unless that is more than half a day ago. */
export function lastCompleted<T extends { status: string; updated_at?: string }>(matches: T[], now = Date.now()) {
  const at = (m: T) => m.updated_at ? parseServerDate(m.updated_at).getTime() : 0;
  return matches.filter(m => m.status === 'completed' && now - at(m) < 12 * 3600000).sort((a, b) => at(b) - at(a))[0] as T | undefined;
}
