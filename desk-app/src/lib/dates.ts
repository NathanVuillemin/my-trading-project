const pad2 = (n: number) => String(n).padStart(2, '0');

/** Local date as YYYY-MM-DD. */
export const ymd = (d: Date = new Date()): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** "Thu, 3 Dec" style label (same as v1 fmtDate). */
export const fmtDate = (iso: string): string =>
  new Date(iso + (iso.length === 10 ? 'T12:00:00Z' : '')).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

/** Whole days from iso date to today. */
export const ageDays = (iso: string): number =>
  Math.round((Date.parse(ymd() + 'T12:00:00Z') - Date.parse(iso + 'T12:00:00Z')) / 864e5);

export const viewAge = (iso: string): string => {
  const n = ageDays(iso);
  return n <= 0 ? 'today' : n === 1 ? '1 day old' : `${n} days old`;
};

/** Monday of the week of iso date. Weekend rolls forward to the next Monday (v1 scMonday). */
export const mondayOf = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay();
  const shift = day === 0 ? 1 : day === 6 ? 2 : 1 - day;
  return ymd(new Date(y, m - 1, d + shift));
};
