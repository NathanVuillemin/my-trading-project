import { useParams } from 'react-router-dom';
import { Shell } from '../shell/Shell';
import { ymd } from '../lib/dates';
import { useData } from '../lib/useData';
import type { Bias, BiasFile, Checklist } from '../lib/bias';
import { BiasNavItems } from './BiasNavItems';

type ScorecardIndex = { weeks: { monday: string }[] };

/** Everything Tasks 6-9 read. Any file that failed to load is null. */
export type BiasData = {
  biases: BiasFile | null;
  checklist: Checklist | null;
  correlations: unknown | null;
  countryReads: unknown | null;
  scorecard: unknown | null;
};

/** Newest week whose Monday is on or before today. */
const currentMonday = (idx: ScorecardIndex | null, today = ymd()) =>
  idx?.weeks?.map((w) => w.monday).filter((m) => m <= today).sort().pop();

export function BiasPage() {
  const { item = '' } = useParams();
  const main = useData(['biases', 'bias-checklist', 'correlations', 'country-reads', 'scorecard-index'], ['scorecard-index']);
  const monday = currentMonday(main.data['scorecard-index'] as ScorecardIndex | null);
  const week = monday ? `scorecard-${monday}` : '';
  const sc = useData(week ? [week] : [], week ? [week] : []);

  const data: BiasData = {
    biases: main.data.biases as BiasFile | null,
    checklist: main.data['bias-checklist'] as Checklist | null,
    correlations: main.data.correlations ?? null,
    countryReads: main.data['country-reads'] ?? null,
    scorecard: (week && sc.data[week]) || null,
  };
  const list: Bias[] = data.biases?.biases ?? [];
  const entry = list.find((b) => b.instrument === item)?.history?.[0];

  let middle;
  if (main.loading) middle = <p>Loading…</p>;
  else if (!data.biases) middle = <p>Could not load biases{main.error ? `: ${main.error}` : ''}</p>;
  else if (!entry) middle = <p>No bias yet</p>;
  else middle = <p className="bias-text">{entry.text}</p>;

  return (
    <Shell navItems={<BiasNavItems biases={list} loaded={!main.loading && !!data.biases} selected={item} />}>
      <section className="pane" aria-label="Bias">
        <h2>{item}</h2>
        {middle}
      </section>
      <aside className="pane" aria-label="Linked markets">
        {main.loading ? <p>Loading…</p> : data.correlations ? <h3>Linked markets</h3> : <p>Linked markets unavailable</p>}
      </aside>
    </Shell>
  );
}
