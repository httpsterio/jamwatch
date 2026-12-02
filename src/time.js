// Europe/Helsinki date helpers, built on Intl only (no date library).
export const TZ = 'Europe/Helsinki';

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  weekday: 'short', hourCycle: 'h23',
});
const monthFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, month: 'short' });

function parts(date) {
  const o = {};
  for (const p of partsFmt.formatToParts(date)) o[p.type] = p.value;
  return o;
}

/** "2026-12-03" for the Helsinki calendar day containing `date`. */
export function hkDate(date) {
  const p = parts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "14:05" Helsinki wall-clock time. */
export function hkTime(date) {
  const p = parts(date);
  return `${p.hour}:${p.minute}`;
}

/** "Thu 3 Dec" */
export function hkTitleDate(date) {
  const p = parts(date);
  return `${p.weekday} ${Number(p.day)} ${monthFmt.format(date)}`;
}

/** "3 Dec" */
export function hkShortDate(date) {
  const p = parts(date);
  return `${Number(p.day)} ${monthFmt.format(date)}`;
}

// Offset (ms) of Helsinki wall time vs UTC at instant t.
function offsetAt(t) {
  const p = parts(new Date(t));
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return wall - Math.floor(t / 1000) * 1000;
}

/** The instant (ms) of Helsinki midnight starting the day that contains `date`. */
export function hkMidnight(date) {
  const p = parts(date);
  const wallMidnight = Date.UTC(+p.year, +p.month - 1, +p.day);
  let t = wallMidnight - offsetAt(wallMidnight);
  t = wallMidnight - offsetAt(t); // re-evaluate in case a DST switch sits between
  return t;
}

/** Helsinki midnight of the day after the one containing `ms`. */
export function hkNextMidnight(ms) {
  // 26h forward always lands inside the next day, even across DST.
  return hkMidnight(new Date(hkMidnight(new Date(ms)) + 26 * 3600e3));
}
