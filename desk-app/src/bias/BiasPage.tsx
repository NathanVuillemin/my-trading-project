import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Shell } from '../shell/Shell';
import { ymd } from '../lib/dates';
import { clearDraft, hasDraft } from '../lib/draft';
import { useData } from '../lib/useData';
import { CCYS, confirmEntry, isMajorPair, legOf, pairSuggestions, upsertBias, type Bias, type BiasFile, type Checklist } from '../lib/bias';
import { canSave, token, update } from '../lib/store';
import { currentMonday, weekStrip } from '../lib/week';
import type { CountryReads, Link as CorrLink } from '../lib/links';
import { BiasNavItems } from './BiasNavItems';
import { BiasForm } from './BiasForm';
import { BiasView } from './BiasView';
import { LinkedMarkets } from './LinkedMarkets';
import { NewBias } from './NewBias';
import { PairView } from './PairView';

/** What the middle pane shows. */
export type BiasMode = 'read' | 'write' | 'checklist';

type ScorecardIndex = { weeks: { monday: string }[] };

/** Everything Tasks 6-9 read. Any file that failed to load is null. */
export type BiasData = {
  biases: BiasFile | null;
  checklist: Checklist | null;
  correlations: { links: CorrLink[] } | null;
  countryReads: CountryReads | null;
  scorecard: unknown | null;
};

const savedText = (commit?: string) => (commit === 'local' ? 'Saved in this browser (local test mode)' : commit ? `Saved, commit ${commit}` : 'Saved');

export function BiasPage() {
  const { item = '' } = useParams();
  const navigate = useNavigate();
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
  // Currencies and pairs route by code; equities and commodities by bias id.
  const bias = list.find((b) => b.instrument === item) ?? list.find((b) => b.id === item) ?? null;
  const instrument = bias?.instrument ?? item;
  const isNew = item === 'new';
  const isPair = isMajorPair(item) && (!bias || bias.group === 'pair');
  const emptyChecklist: Checklist = { note: '', sentence: '', steps: [], currencies: {} };
  // Mode belongs to one item: another item always starts in its default mode, with no extra render.
  const [picked, setPicked] = useState<{ item: string; mode: BiasMode | null }>({ item, mode: null });
  // Any item change drops the pick, and coming back to an item never reopens its old form.
  if (picked.item !== item) setPicked({ item, mode: null });
  const ready = !main.loading && !!data.biases;
  // Default: a currency with no bias opens onto the form (the checklist when nothing can be saved), anything else onto the reading view.
  const defaultMode: BiasMode = ready && !bias && CCYS.includes(item) ? (canSave() ? 'write' : 'checklist') : 'read';
  const mode: BiasMode = (picked.item === item ? picked.mode : null) ?? defaultMode;
  const setMode = (m: BiasMode) => setPicked({ item, mode: m });
  // An id that is no currency, no pair and no saved market: say so, never offer to write it.
  const unknown = ready && !bias && !isNew && !CCYS.includes(item) && !isMajorPair(item);
  const isCcy = CCYS.includes(item);

  const confirmPair = async (pair: string) => {
    const s = pairSuggestions(list).find((x) => x.pair === pair);
    if (!s) return;
    const entry = confirmEntry(list, s, ymd());
    const { data: file, commit } = await update<BiasFile>('biases', (d) => upsertBias(d, pair, 'pair', entry), `Bias: confirm ${pair} (desk v2)`);
    setSaved(file);
    setNotice({ item: pair, text: savedText(commit) });
  };

  let middle;
  if (main.loading) middle = <p>Loading…</p>;
  else if (!data.biases) middle = <p>Could not load biases{main.error ? `: ${main.error}` : ''}</p>;
  else if (unknown)
    middle = (
      <p>
        <span>No market with that name</span> <Link to="/book/bias/USD">Back to USD</Link>
      </p>
    );
  else if (isNew)
    middle = (
      <NewBias
        biases={list}
        checklist={data.checklist ?? emptyChecklist}
        onSaved={(file, commit, name) => {
          const id = file.biases.find((b) => b.instrument === name)?.id;
          setSaved(file);
          if (id) {
            setNotice({ item: id, text: savedText(commit) });
            navigate(`/book/bias/${id}`);
          }
        }}
      />
    );
  else if (mode === 'checklist')
    middle = (
      <div className="bias-checklist">
        <button type="button" onClick={() => setMode('read')}>Back</button>
        {!data.checklist && <p className="muted">Checklist unavailable</p>}
        {(data.checklist?.steps ?? []).map((s) => {
          const items = (isCcy && data.checklist?.currencies?.[item]?.[s.key]) || [];
          return (
            <div key={s.key} className="bias-section">
              <h3>{s.title}</h3>
              <p>{s.question}</p>
              <p className="muted">{s.ask}</p>
              {s.where?.length > 0 && (
                <ul>
                  {s.where.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              {items.length > 0 && (
                <ul>
                  {items.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    );
  else if (mode === 'write')
    middle = (
      <BiasForm
        key={item}
        itemPath={`/book/bias/${item}`}
        instrument={instrument}
        group={bias?.group ?? (CCYS.includes(item) ? 'currency' : 'pair')}
        current={bias?.history?.[0] ?? null}
        biasId={bias?.id}
        checklist={data.checklist ?? emptyChecklist}
        // v1 refreshes the legs whenever a pair is saved by hand.
        extra={isPair ? { legs: { base: legOf(list, item.slice(0, 3)), quote: legOf(list, item.slice(3)) } } : undefined}
        onSaved={(file, commit) => {
          setSaved(file);
          setNotice({ item, text: savedText(commit) });
          setMode('read');
        }}
        onDeleted={(file) => {
          setSaved(file);
          setNotice({ item: 'USD', text: `Deleted ${instrument}` });
          setMode('read');
          navigate('/book/bias/USD');
        }}
        onCancel={() => setMode('read')}
      />
    );
  else
    middle = (
      <>
        {notice?.item === item && <p className="note" role="status">{notice.text}</p>}
        {hasDraft(instrument) && (
          <p className="note" role="status">
            Unsaved draft: text you typed here was not saved.{' '}
            <button type="button" onClick={() => setMode('write')}>Resume</button>{' '}
            <button
              type="button"
              onClick={() => {
                clearDraft(instrument);
                redraw((n) => n + 1);
              }}
            >
              Discard
            </button>
          </p>
        )}
        {isPair ? (
          <PairView
            pair={item}
            biases={list}
            pairBias={bias}
            checklist={data.checklist ?? emptyChecklist}
            onConfirm={confirmPair}
            canSave={canSave()}
            onConnected={() => redraw((n) => n + 1)}
            weeks={{ base: weekStrip(data.scorecard, item.slice(0, 3)), quote: weekStrip(data.scorecard, item.slice(3)) }}
            onUpdate={() => setMode('write')}
          />
        ) : (
          <BiasView
            bias={bias}
            ccy={instrument}
            checklist={data.checklist ?? emptyChecklist}
            // The scorecard and the checklist are about the eight currencies only.
            week={isCcy ? weekStrip(data.scorecard, item) : undefined}
            onUpdate={() => setMode('write')}
            onChecklist={isCcy ? () => setMode('checklist') : undefined}
          />
        )}
      </>
    );

  return (
    <Shell navItems={<BiasNavItems biases={list} loaded={ready} selected={item} />}>
      <section className="pane" aria-label="Bias">
        {!ready || mode !== 'read' || isNew ? <h2>{isNew ? 'New bias' : instrument}</h2> : null}
        {middle}
        {token.get() && (
          <p className="muted">
            <button
              type="button"
              onClick={() => {
                token.clear();
                redraw((n) => n + 1);
              }}
            >
              Forget token on this device
            </button>
          </p>
        )}
      </section>
      <aside className="pane" aria-label="Linked markets">
        {main.loading ? (
          <p>Loading…</p>
        ) : isNew ? (
          <p className="muted">Linked markets show once the market is saved.</p>
        ) : data.correlations?.links ? (
          <LinkedMarkets
            ccy={isPair ? [item.slice(0, 3), item.slice(3)] : instrument}
            links={data.correlations.links}
            ids={isPair ? [...new Set([...(data.checklist?.links?.[item.slice(0, 3)] ?? []), ...(data.checklist?.links?.[item.slice(3)] ?? [])])] : data.checklist?.links?.[instrument] ?? []}
            reads={data.countryReads}
          />
        ) : (
          <p>Linked markets unavailable</p>
        )}
      </aside>
    </Shell>
  );
}
