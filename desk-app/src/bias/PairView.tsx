import { useState } from 'react';
import {
  BIAS_SECTIONS, ECON_PARTS, ccyBias, ccyScore, convNum, econOf, pairDrift, pairSuggestions, summaryLine,
  type Bias, type Checklist,
} from '../lib/bias';
import { isAuthError } from '../lib/store';
import { fmtDate } from '../lib/dates';
import { BiasView, Week } from './BiasView';
import type { WeekStrip } from '../lib/week';
import { ConnectGitHub } from './ConnectGitHub';

type Props = {
  pair: string;
  biases: Bias[];
  /** The confirmed pair bias, if there is one. */
  pairBias: Bias | null;
  checklist: Checklist;
  onConfirm(pair: string): Promise<void>;
  /** False when there is no token and not local mode: Confirm is off and the connect prompt shows. Default true. */
  canSave?: boolean;
  onConnected?(): void;
  onUpdate(): void;
  /** This week's scorecard line for each currency; omitted: no strips. */
  weeks?: { base: WeekStrip | null; quote: WeekStrip | null };
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One currency's view, read only: header, then one summary line per filled section. */
function Column({ ccy, biases, checklist }: { ccy: string; biases: Bias[]; checklist: Checklist }) {
  const e = ccyBias(biases, ccy)?.history[0];
  const title = (key: string) => checklist.steps.find((s) => s.key === key)?.title ?? cap(key);
  const econ = econOf(e);
  const lines: [string, string][] = [
    ...ECON_PARTS.filter(([k]) => econ[k]).map(([k, label]) => [label, econ[k]!] as [string, string]),
    ...BIAS_SECTIONS.filter((k) => k !== 'economy' && e?.sections?.[k]).map((k) => [title(k), e!.sections![k]!] as [string, string]),
  ];
  // An entry written before sections existed has only its text.
  if (!lines.length && e?.text) lines.push(['', e.text]);
  return (
    <section className="pair-col" aria-label={`${ccy} view`}>
      <header className="bias-head">
        <h3>{ccy}</h3>
        {e && (
          <>
            <span className={`pill ${e.direction}`}>{cap(e.direction)}</span>
            <span className="muted">{`conviction ${convNum(e.conviction)}/5 · ${e.timeframe}`}</span>
            <span className="muted">{`written ${fmtDate(e.date)}`}</span>
          </>
        )}
      </header>
      {!e && <p>No bias yet</p>}
      {lines.map(([label, text]) => (
        <p key={label + text} className="pair-line">
          {label && <strong>{label} </strong>}
          {summaryLine(text)}
        </p>
      ))}
    </section>
  );
}

export function PairView({ pair, biases, pairBias, checklist, onConfirm, onUpdate, weeks, canSave = true, onConnected = () => {} }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [authFail, setAuthFail] = useState(false);
  const base = pair.slice(0, 3);
  const quote = pair.slice(3);
  const diff = ccyScore(biases, base) - ccyScore(biases, quote);
  const gap = Math.abs(diff);
  const gapLabel = diff > 0 ? `+${diff}` : diff < 0 ? `−${gap}` : '0';
  const suggestion = pairBias ? undefined : pairSuggestions(biases).find((s) => s.pair === pair);
  const drift = pairBias ? pairDrift(biases, pairBias) : [];

  const confirm = async () => {
    setBusy(true);
    setError('');
    setAuthFail(false);
    try {
      await onConfirm(pair);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setAuthFail(isAuthError(e));
    }
    setBusy(false);
  };

  return (
    <div className="pair-view">
      <p>
        <span className="pill">{`gap ${gapLabel}`}</span> <span className="muted">{`${base} score minus ${quote} score`}</span>
      </p>
      <div className="pair-cols">
        <Column ccy={base} biases={biases} checklist={checklist} />
        <Column ccy={quote} biases={biases} checklist={checklist} />
      </div>
      {weeks && (
        <div className="pair-weeks">
          <Week week={weeks.base} ccy={base} />
          <Week week={weeks.quote} ccy={quote} />
        </div>
      )}
      {drift.length > 0 && (
        <ul className="pair-drift">
          {drift.map((d) => (
            <li key={d} className="pill warn">{d}</li>
          ))}
        </ul>
      )}
      {suggestion && (
        <div className="pair-suggest">
          <p>{`Suggested: ${suggestion.dir}, conviction ${suggestion.conviction}/5 (the two views are ${gap} apart).`}</p>
          <button type="button" disabled={busy || !canSave} onClick={confirm}>Confirm as pair bias</button>
          {error && <p className="error" role="alert">{error}</p>}
          {(!canSave || authFail) && (
            <ConnectGitHub
              onConnected={() => {
                setAuthFail(false);
                setError('');
                onConnected();
              }}
            />
          )}
        </div>
      )}
      <BiasView bias={pairBias} ccy={pair} checklist={checklist} onUpdate={onUpdate} />
    </div>
  );
}
