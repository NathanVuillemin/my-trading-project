import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Shell } from '../shell/Shell';
import { ymd } from '../lib/dates';
import { clearDraft, hasDraft } from '../lib/draft';
import { useData } from '../lib/useData';
import { CCYS, type Bias, type BiasFile, type Checklist } from '../lib/bias';
import { weekStrip } from '../lib/week';
import type { CountryReads, Link } from '../lib/links';
import { BiasNavItems } from './BiasNavItems';
import { BiasForm } from './BiasForm';
import { BiasView } from './BiasView';
import { LinkedMarkets } from './LinkedMarkets';

/** What the middle pane shows. */
export type BiasMode = 'read' | 'write' | 'checklist';

type ScorecardIndex = { weeks: { monday: string }[] };

/** Everything Tasks 6-9 read. Any file that failed to load is null. */
export type BiasData = {
  biases: BiasFile | null;
  checklist: Checklist | null;
  correlations: { links: Link[] } | null;
  countryReads: CountryReads | null;
  scorecard: unknown | null;
};

/** Newest week whose Monday is on or before today. */
const currentMonday = (idx: ScorecardIndex | null, today = ymd()) =>
  idx?.weeks?.map((w) => w.monday).filter((m) => m <= today).sort().pop();

export function BiasPage() {
  const { item = '' } = useParams();
  // The file as last saved here: useData.reload() only refetches failed files, so a save replaces the data itself.
  const [saved, setSaved] = useState<BiasFile | null>(null);
  const [, redraw] = useState(0); // after a draft is discarded
  const [notice, setNotice] = useState<{ item: string; text: string } | null>(null);
  const main = useData(['biases', 'bias-checklist', 'correlations', 'country-reads', 'scorecard-index'], ['scorecard-index']);
  const monday = currentMonday(main.data['scorecard-index'] as ScorecardIndex | null);
  const week = monday ? `scorecard-${monday}` : '';
  const sc = useData(week ? [week] : [], week ? [week] : []);

  const data: BiasData = {
    biases: saved ?? (main.data.biases as BiasFile | null),
    checklist: main.data['bias-checklist'] as Checklist | null,
    correlations: (main.data.correlations as BiasData['correlations']) ?? null,
    countryReads: (main.data['country-reads'] as CountryReads | null) ?? null,
    scorecard: (week && sc.data[week]) || null,
  };
  const list: Bias[] = data.biases?.biases ?? [];
  const bias = list.find((b) => b.instrument === item) ?? null;
  // Mode belongs to one item: another item always starts in read mode, with no extra render.
  const [picked, setPicked] = useState<{ item: string; mode: BiasMode }>({ item, mode: 'read' });
  // Any item change lands in read mode, and coming back to an item never reopens its old form.
  if (picked.item !== item) setPicked({ item, mode: 'read' });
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
      <BiasForm
        key={item}
        instrument={item}
        group={bias?.group ?? (CCYS.includes(item) ? 'currency' : 'pair')}
        current={bias?.history?.[0] ?? null}
        checklist={data.checklist ?? { note: '', sentence: '', steps: [], currencies: {} }}
        onSaved={(file, commit) => {
          setSaved(file);
          setNotice({ item, text: commit === 'local' ? 'Saved in this browser (local test mode)' : commit ? `Saved, commit ${commit}` : 'Saved' });
          setMode('read');
        }}
        onCancel={() => setMode('read')}
      />
    );
  else
    middle = (
      <>
        {notice?.item === item && <p className="note" role="status">{notice.text}</p>}
        {hasDraft(item) && (
          <p className="note" role="status">
            Unsaved draft: text you typed here was not saved.{' '}
            <button type="button" onClick={() => setMode('write')}>Resume</button>{' '}
            <button
              type="button"
              onClick={() => {
                clearDraft(item);
                redraw((n) => n + 1);
              }}
            >
              Discard
            </button>
          </p>
        )}
        <BiasView
          bias={bias}
          ccy={item}
          checklist={data.checklist ?? { note: '', sentence: '', steps: [], currencies: {} }}
          week={weekStrip(data.scorecard, item)}
          onUpdate={() => setMode('write')}
          onChecklist={() => setMode('checklist')}
        />
      </>
    );

  return (
    <Shell navItems={<BiasNavItems biases={list} loaded={ready} selected={item} />}>
      <section className="pane" aria-label="Bias">
        {!ready || mode !== 'read' ? <h2>{item}</h2> : null}
        {middle}
      </section>
      <aside className="pane" aria-label="Linked markets">
        {main.loading ? (
          <p>Loading…</p>
        ) : data.correlations?.links ? (
          <LinkedMarkets ccy={item} links={data.correlations.links} ids={data.checklist?.links?.[item] ?? []} reads={data.countryReads} />
        ) : (
          <p>Linked markets unavailable</p>
        )}
      </aside>
    </Shell>
  );
}
