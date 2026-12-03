import { mondayOf, ymd } from './dates';

export type WeekStrip = { monday: string; line: string; ifThens: { date: string; text: string }[] };

type Theme = { level?: string; dir?: string };
type Scorecard = {
  monday?: string;
  currencies?: Record<string, { lean?: string; growth?: Theme; inflation?: Theme; labour?: Theme }>;
  events?: { date?: string; currency?: string; event?: string; ifThen?: string }[];
};

const THEMES = [
  ['growth', 'Growth'],
  ['inflation', 'Inflation'],
  ['labour', 'Labour'],
] as const;

const addDays = (iso: string, n: number): string => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** This week's scorecard read for one currency, in plain words. Null when there is no scorecard or no row. */
export const weekStrip = (scorecard: unknown, ccy: string): WeekStrip | null => {
  const sc = scorecard as Scorecard | null;
  const c = sc?.currencies?.[ccy];
  if (!sc?.monday || !c) return null;
  const parts: string[] = [];
  if (c.lean) parts.push(c.lean[0].toUpperCase() + c.lean.slice(1) + '.');
  for (const [k, label] of THEMES) {
    const t = c[k];
    if (t?.level || t?.dir) parts.push(`${label} ${[t.level, t.dir].filter(Boolean).join(', ')}.`);
  }
  const end = addDays(sc.monday, 6);
  const ifThens = (sc.events || [])
    .filter((e) => e.currency === ccy && e.ifThen && e.date && e.date >= sc.monday! && e.date <= end)
    .map((e) => ({ date: e.date!, text: e.event ? `${e.event}: ${e.ifThen}` : e.ifThen! }));
  return { monday: sc.monday, line: parts.join(' '), ifThens };
};

/** As v1: the week of today, weekends rolling forward to the coming Monday; else the newest week on or before it. */
export const currentMonday = (idx: { weeks?: { monday: string }[] } | null, today = ymd()): string | undefined => {
  const target = mondayOf(today);
  return idx?.weeks?.map((w) => w.monday).filter((m) => m <= target).sort().pop();
};
