/** Latest value of one side of a link (scripts/correlations.mjs `latestValue`). chg1d: % for prices, absolute for yields/spreads. */
export type Latest = { value: number; chg1d: number | null; asOf: string };

/** The fields of a correlations.json link used by the Bias page. */
export type Link = {
  id: string;
  target: string;
  driver: string;
  labelT: string;
  labelD: string;
  kindT?: 'price' | 'yield';
  kindD?: 'price' | 'yield';
  typical: 'positive' | 'inverse';
  story: string;
  r20?: { r: number; normal: { p10: number; p50: number; p90: number } };
  state?: 'in' | 'out';
  breaking?: boolean;
  wrongWay?: boolean;
  status?: string;
  asOfT?: string;
  asOfD?: string;
  lastT?: Latest | null;
  lastD?: Latest | null;
};

export type Print = {
  series: string;
  period: string;
  released: string;
  actual: number;
  previous: number;
  consensus: number | null;
  also?: string;
};

/** Shape of country-reads.json. */
export type CountryReads = {
  updated: string;
  currencies: Record<string, Partial<Record<'inflation' | 'growth' | 'labour', Print>>>;
};

export type LinkStatus = { word: 'holding' | 'breaking now' | 'not holding now' | 'no data yet'; tone: 'ok' | 'warn' | 'muted' };

/** Is the usual relationship in control right now? A link without a 20-day reading has no data yet. */
export function linkStatus(l: Link): LinkStatus {
  if (!l.r20 || l.status) return { word: 'no data yet', tone: 'muted' };
  if (l.state === 'in') return l.breaking ? { word: 'breaking now', tone: 'warn' } : { word: 'holding', tone: 'ok' };
  if (l.state === 'out') return { word: 'not holding now', tone: 'warn' };
  return { word: 'no data yet', tone: 'muted' };
}

/** Newest data date over both sides of the given links (falls back to the correlation's own end dates). */
export function newestDate(links: Link[]): string | null {
  const dates = links.flatMap((l) => [l.lastT?.asOf ?? l.asOfT, l.lastD?.asOf ?? l.asOfD]).filter((d): d is string => !!d);
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
}
