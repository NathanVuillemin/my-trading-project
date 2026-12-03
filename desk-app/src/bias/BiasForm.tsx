import { useEffect, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react';
import { ymd } from '../lib/dates';
import { clearDraft, loadDraft, saveDraft } from '../lib/draft';
import { canSave, isAuthError, update } from '../lib/store';
import {
  BIAS_SECTIONS,
  ECON_PARTS,
  convNum,
  econOf,
  econText,
  upsertBias,
  type BiasEntry,
  type BiasFile,
  type Checklist,
  type Direction,
  type Econ,
  type Group,
  type Sections,
  type Timeframe,
} from '../lib/bias';
import { ConnectGitHub } from './ConnectGitHub';

type Props = {
  instrument: string;
  group: Group;
  /** The newest entry for this instrument, or null when it has none. */
  current: BiasEntry | null;
  checklist: Checklist;
  onSaved(file: BiasFile, commit: string): void;
  /** After the bias was deleted; gets the file as saved. */
  onDeleted?(file: BiasFile, commit: string): void;
  /** Id of the existing bias item; Delete shows only when there is one. */
  biasId?: string;
  onCancel(): void;
  /** Extra fields merged into the saved entry (a pair form passes `legs`). */
  extra?: Partial<BiasEntry>;
  /** Route path of the item being edited (e.g. /book/bias/USD): a link to it is not a leave. */
  itemPath?: string;
};

type Values = {
  direction: Direction;
  conviction: string;
  timeframe: Timeframe;
  econ: Record<string, string>;
  sections: Record<string, string>;
  notes: string;
  watch: string;
};

const CONFIRM = 'You have unsaved changes. Leave without saving?';
const supportsFieldSizing = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

// Where a browser lacks CSS field-sizing, size the box to its content (the v1 fallback).
function Grow(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (supportsFieldSizing || !t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  }, [props.value]);
  return <textarea rows={2} {...props} ref={ref} />;
}

/** Values the form starts from: the current entry, or neutral / 3 / weeks for a first write. */
function start(current: BiasEntry | null, isCcy: boolean): Values {
  const h = current;
  const legacy = isCcy && !!h?.text && !h.sections;
  return {
    direction: h?.direction ?? 'neutral',
    conviction: String(convNum(h?.conviction)),
    timeframe: h?.timeframe ?? 'weeks',
    econ: { ...econOf(h ?? undefined) } as Record<string, string>,
    sections: { ...(h?.sections ?? {}) } as Record<string, string>,
    notes: (isCcy ? (legacy ? h?.text : h?.notes) : h?.text) ?? '',
    watch: h?.watch ?? '',
  };
}

const isStrMap = (x: unknown): x is Record<string, string> => !!x && typeof x === 'object' && !Array.isArray(x);

/** A stored draft laid over the starting values; anything missing or of the wrong type falls back to them. */
function withDraft(base: Values, d: Record<string, unknown> | null): Values {
  if (!d) return base;
  const str = <K extends 'direction' | 'conviction' | 'timeframe' | 'notes' | 'watch'>(k: K) => (typeof d[k] === 'string' ? (d[k] as Values[K]) : base[k]);
  return {
    direction: str('direction'),
    conviction: str('conviction'),
    timeframe: str('timeframe'),
    notes: str('notes'),
    watch: str('watch'),
    econ: isStrMap(d.econ) ? d.econ : base.econ,
    sections: isStrMap(d.sections) ? d.sections : base.sections,
  };
}

const snap = (v: Values) =>
  JSON.stringify([v.direction, v.conviction, v.timeframe, ECON_PARTS.map(([k]) => v.econ[k] ?? ''), BIAS_SECTIONS.map((k) => v.sections[k] ?? ''), v.notes, v.watch]);

export function BiasForm({ instrument, group, current, checklist, onSaved, onDeleted, biasId, onCancel, extra, itemPath }: Props) {
  const isCcy = group === 'currency';
  const [base] = useState(() => start(current, isCcy));
  // A stored draft wins over the current entry, but base stays the current entry so a restored draft is dirty.
  const [v, setV] = useState<Values>(() => withDraft(base, loadDraft(instrument)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [authFail, setAuthFail] = useState(false); // the last save or delete was refused: the token is bad
  const [, setTick] = useState(0); // re-render after a token is pasted
  const dirty = snap(v) !== snap(base);

  // Every edit is kept as a draft, so back/forward, a typed address or a closed iPad tab loses nothing.
  // It is removed on a successful save, a confirmed Cancel and a confirmed link-leave.
  useEffect(() => {
    if (dirty) saveDraft(instrument, v);
    else clearDraft(instrument);
  }, [dirty, v, instrument]);

  // Unsaved-change guard. HashRouter has no useBlocker, so in-app link clicks are intercepted before the router
  // sees them; closing the tab uses beforeunload. Back/forward cannot be held back: the draft covers those.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const itemPathRef = useRef(itemPath);
  itemPathRef.current = itemPath;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a || (a.getAttribute('target') ?? '_self') !== '_self') return;
      // A link to the item being edited goes nowhere: leave the form and its draft alone.
      if (itemPathRef.current && (a.getAttribute('href') ?? '').replace(/^#/, '') === itemPathRef.current) return;
      if (!window.confirm(CONFIRM)) {
        e.preventDefault();
        e.stopPropagation();
      } else {
        dirtyRef.current = false;
        clearDraft(instrument);
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((s) => ({ ...s, [k]: val }));
  const stepOf = (key: string) => checklist.steps.find((s) => s.key === key);

  const save = async () => {
    const econ: Econ = {};
    if (isCcy) for (const [k] of ECON_PARTS) if (v.econ[k]?.trim()) econ[k] = v.econ[k].trim();
    const sections: Sections = {};
    if (isCcy)
      for (const k of BIAS_SECTIONS) {
        const t = k === 'economy' ? econText(econ) : (v.sections[k] ?? '').trim();
        if (t) sections[k] = t;
      }
    const notes = v.notes.trim();
    const keys = BIAS_SECTIONS.filter((k) => sections[k]);
    // text stays the whole reasoning in one string, as v1 saves it: v1's history and pair views read it.
    const text = keys.length ? [...keys.map((k) => `${stepOf(k)?.title || k}: ${sections[k]}`), notes].filter(Boolean).join('\n\n') : notes;
    if (!text) {
      setError('Write something first: fill a section or the reasoning box.');
      return;
    }
    const entry: BiasEntry = {
      date: ymd(),
      direction: v.direction,
      conviction: Number(v.conviction),
      timeframe: v.timeframe,
      text,
      watch: v.watch.trim(),
      // As v1: sections (and notes) only once a section is filled, econ only when non-empty.
      ...(keys.length ? { sections, ...(notes ? { notes } : {}) } : {}),
      ...(Object.keys(econ).length ? { econ } : {}),
      ...extra,
    };
    setError('');
    setAuthFail(false);
    setBusy(true);
    try {
      const { data, commit } = await update<BiasFile>('biases', (d) => upsertBias(d, instrument, group, entry), `Bias: ${instrument} (desk v2)`);
      clearDraft(instrument);
      onSaved(data, commit);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setAuthFail(isAuthError(e));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!biasId || busy) return;
    if (!window.confirm(`Delete the ${instrument} bias and its history? This can't be undone from the desk.`)) return;
    setError('');
    setAuthFail(false);
    setBusy(true);
    try {
      const { data, commit } = await update<BiasFile>(
        'biases',
        (d) => ({ ...d, biases: (d?.biases ?? []).filter((x) => x.id !== biasId) }),
        `Bias: delete ${instrument} (desk v2)`,
      );
      clearDraft(instrument);
      dirtyRef.current = false;
      onDeleted?.(data, commit);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setAuthFail(isAuthError(e));
      setBusy(false);
    }
  };

  const cancel = () => {
    if (dirty && !window.confirm(CONFIRM)) return;
    clearDraft(instrument);
    onCancel();
  };

  // The step's question and this currency's data points, beside its box.
  const help = (key: string) => {
    const s = stepOf(key);
    if (!s || !isCcy) return null;
    const items = checklist.currencies?.[instrument]?.[key] ?? [];
    return (
      <details className="bias-help">
        <summary>What to put in</summary>
        <p className="muted">{s.ask}</p>
        {items.length > 0 && (
          <ul>
            {items.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
      </details>
    );
  };

  const row = (key: string, title: string, question: string | undefined, body: React.ReactNode) => (
    <div className="form-row" key={key}>
      <div className="form-field">
        <div className="form-title">
          {title}
          {question ? <span className="muted"> · {question}</span> : null}
        </div>
        {body}
      </div>
      {help(key)}
    </div>
  );

  const allowed = canSave();
  const legacy = isCcy && !!current?.text && !current.sections;
  const notesLabel = !isCcy ? 'My reasoning' : legacy ? 'My reasoning (written before the sections; move it into them, or keep it here)' : 'Also';
  return (
    <div className="bias-write">
      {/* Outside the form, so Enter in the token box connects instead of submitting the bias. */}
      {!allowed && <ConnectGitHub onConnected={() => setTick((n) => n + 1)} />}
      <form
      className="bias-form"
      aria-label={`Write bias for ${instrument}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (allowed && !busy) void save();
      }}
    >
      <h3>{current ? 'Update' : 'Write'} {instrument}</h3>
      <div className="form-grid">
        <label>
          Direction
          <select value={v.direction} onChange={(e) => set('direction', e.target.value as Direction)}>
            {(['bullish', 'bearish', 'neutral'] as const).map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label>
          Conviction
          <select value={v.conviction} onChange={(e) => set('conviction', e.target.value)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>{n} / 5</option>
            ))}
          </select>
        </label>
        <label>
          Timeframe
          <select value={v.timeframe} onChange={(e) => set('timeframe', e.target.value as Timeframe)}>
            {(['days', 'weeks', 'months'] as const).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>

      {isCcy &&
        BIAS_SECTIONS.map((k) =>
          row(
            k,
            stepOf(k)?.title || k,
            stepOf(k)?.question,
            k === 'economy' ? (
              <div className="bias-econ">
                {ECON_PARTS.map(([p, l]) => (
                  <label key={p} className="bias-econ-part">
                    <span>{l}</span>
                    <Grow
                      aria-label={l}
                      value={v.econ[p] ?? ''}
                      onChange={(e) => set('econ', { ...v.econ, [p]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <Grow
                aria-label={stepOf(k)?.title || k}
                value={v.sections[k] ?? ''}
                onChange={(e) => set('sections', { ...v.sections, [k]: e.target.value })}
              />
            ),
          ),
        )}

      <div className="form-row">
        <div className="form-field">
          <div className="form-title">{notesLabel}</div>
          <Grow
            aria-label={notesLabel}
            rows={legacy ? 6 : isCcy ? 2 : 4}
            placeholder={isCcy ? 'Optional: what the sections above add up to.' : 'Why I lean this way: the data, the central bank, what is priced in.'}
            value={v.notes}
            onChange={(e) => set('notes', e.target.value)}
          />
        </div>
      </div>

      {row(
        'week',
        isCcy ? stepOf('week')?.title || 'Week ahead' : 'Watch',
        isCcy ? stepOf('week')?.question : undefined,
        <Grow
          aria-label="Watch"
          placeholder="The releases and meetings that confirm or kill this view."
          value={v.watch}
          onChange={(e) => set('watch', e.target.value)}
        />,
      )}

      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="submit" disabled={!allowed || busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={cancel}>Cancel</button>
        {current && biasId && (
          <button type="button" disabled={busy} onClick={() => void remove()}>Delete</button>
        )}
        <span className="muted">Saving replaces today's entry if there is one; earlier days are kept.</span>
      </div>
      </form>
      {/* A refused token: paste a new one (token.set overwrites the old). */}
      {authFail && allowed && (
        <ConnectGitHub
          onConnected={() => {
            setAuthFail(false);
            setError('');
            setTick((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

