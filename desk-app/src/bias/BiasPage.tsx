import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Shell } from '../shell/Shell';
import { ymd } from '../lib/dates';
import { useData } from '../lib/useData';
import type { Bias, BiasFile, Checklist } from '../lib/bias';
import { weekStrip } from '../lib/week';
import { BiasNavItems } from './BiasNavItems';
import { BiasView } from './BiasView';

/** What the middle pane shows. Task 7 replaces the 'write' placeholder with the entry form. */
export type BiasMode = 'read' | 'write' | 'checklist';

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
  const bias = list.find((b) => b.instrument === item) ?? null;
  // Mode belongs to one item: another item always starts in read mode, with no extra render.
  const [picked, setPicked] = useState<{ item: string; mode: BiasMode }>({ item, mode: 'read' });
  const mode: BiasMode = picked.item === item ? picked.mode : 'read';
  const setMode = (m: BiasMode) => setPicked({ item, mode: m });
  const ready = !main.loading && !!data.biases;

  let middle;
  if (main.loading) middle = <p>Loading…</p>;
  else if (!data.biases) middle = <p>Could not load biases{main.error ? `: ${main.error}` : ''}</p>;
  else if (mode === 'checklist')
    middle = (
      <div className="bias-checklist">
        <button type="button" onClick={() => setMode('read')}>Back</button>
        {!data.checklist && <p className="muted">Checklist unavailable</p>}
        {(data.checklist?.steps ?? []).map((s) => (
          <div key={s.key} className="bias-section">
            <h3>{s.title}</h3>
            <p>{s.question}</p>
          </div>
        ))}
      </div>
    );
  else if (mode === 'write')
    middle = (
      <div>
        <button type="button" onClick={() => setMode('read')}>Back</button>
        <p className="muted">Entry form comes next.</p>
      </div>
    );
  else
    middle = (
      <BiasView
        bias={bias}
        ccy={item}
        checklist={data.checklist ?? { note: '', sentence: '', steps: [], currencies: {} }}
        week={weekStrip(data.scorecard, item)}
        onUpdate={() => setMode('write')}
        onChecklist={() => setMode('checklist')}
      />
    );

  return (
    <Shell navItems={<BiasNavItems biases={list} loaded={ready} selected={item} />}>
      <section className="pane" aria-label="Bias">
        {!ready || mode !== 'read' ? <h2>{item}</h2> : null}
        {middle}
      </section>
      <aside className="pane" aria-label="Linked markets">
        {main.loading ? <p>Loading…</p> : data.correlations ? <h3>Linked markets</h3> : <p>Linked markets unavailable</p>}
      </aside>
    </Shell>
  );
}
