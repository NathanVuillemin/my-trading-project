import { ymd } from './dates';

/** YYYY-MM-DD of the previous weekday (local date). Monday, Saturday and Sunday all give Friday. */
export function lastSession(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return ymd(d);
}
