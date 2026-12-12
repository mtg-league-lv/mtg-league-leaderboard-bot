// Pure deck helpers shared by the Tournament view and the edit gate.
const WUBRG = ['W', 'U', 'B', 'R', 'G'];

// Canonical WUBRG-ordered, de-duplicated colour string from any letters.
export function normalizeColours(input) {
  if (!input) return '';
  const chars = Array.isArray(input) ? input : String(input).split('');
  const seen = new Set(chars.map(c => String(c).toUpperCase()));
  return WUBRG.filter(c => seen.has(c)).join('');
}

// Capitalize the first letter of every word for display, leaving the rest of
// each word untouched (e.g. "mono blue flash" -> "Mono Blue Flash").
export function titleCase(name) {
  if (!name) return '';
  return String(name).replace(/\b\w/g, c => c.toUpperCase());
}

// True while `now` is before `eventDate` + `days` (UTC-midnight based), i.e.
// fewer than `days` full days have passed. day (days-1) → true, day `days` → false.
export function isWithinDays(eventDate, now, days) {
  const deadline = new Date(`${eventDate}T00:00:00Z`);
  deadline.setUTCDate(deadline.getUTCDate() + days);
  return now.getTime() < deadline.getTime();
}

// Longest deck name accepted (mirrors the rename-deck Edge Function).
export const DECK_NAME_MAX = 60;

// Deck name as the rename-deck Edge Function stores it: control characters and
// runs of whitespace collapsed to one space, trimmed. Returns null when empty,
// longer than DECK_NAME_MAX or containing < or >. The server re-validates.
export function cleanDeckName(input) {
  if (typeof input !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const name = input.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name || name.length > DECK_NAME_MAX || /[<>]/.test(name)) return null;
  return name;
}
