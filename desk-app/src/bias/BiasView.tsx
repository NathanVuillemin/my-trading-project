import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BIAS_SECTIONS, ECON_PARTS, convNum, econOf, summaryLine, type Bias, type BiasEntry, type Checklist } from '../lib/bias';
import { ageDays, fmtDate, viewAge } from '../lib/dates';
import type { WeekStrip } from '../lib/week';

type Props = {
  bias: Bias | null;
  ccy: string;
  checklist: Checklist;
  /** undefined: no week strip at all (a pair has no scorecard line). */
  week?: WeekStrip | null;
  onUpdate(): void;
  /** Omitted: no Checklist button (a pair has no checklist). */
  onChecklist?(): void;
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Row({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="bias-row">
      <button type="button" className="bias-row-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="bias-row-title">{title}</span>
        <span className="bias-row-sum">{summaryLine(text)}</span>
      </button>
      {open && <p className="bias-text">{text}</p>}
    </div>
  );
}

/** One earlier entry reduced to a line. */
const historySummary = (e: BiasEntry): string => {
  const econ = econOf(e);
  const first = e.text || e.sections?.economy || Object.values(econ).find(Boolean) || '';
  return first ? summaryLine(first) : '';
};

function Header({ ccy, e }: { ccy: string; e?: BiasEntry }) {
  return (
    <header className="bias-head">
      <h2>{ccy}</h2>
      {e && (
        <>
          <span className={`pill ${e.direction}`}>{cap(e.direction)}</span>
          <span className="muted">{`conviction ${convNum(e.conviction)}/5 · ${e.timeframe}`}</span>
          <span className={`pill${ageDays(e.date) > 7 ? ' warn' : ''}`}>{`written ${fmtDate(e.date)} · ${viewAge(e.date)}`}</span>
        </>
      )}
    </header>
  );
}

/** The scorecard line for one currency. `ccy` names it when two are shown together. */
export function Week({ week, ccy }: { week: WeekStrip | null; ccy?: string }) {
  if (!week) return <p className="muted bias-week">{ccy ? `${ccy}: no scorecard this week` : 'No scorecard this week'}</p>;
  return (
    <Link to="/book/scorecard" className="bias-week">
      <strong>This week</strong> <span className="muted">({ccy ? `${ccy} ` : ''}scorecard {fmtDate(week.monday)})</span>
      {week.line && <span className="bias-week-line">{week.line}</span>}
      {week.ifThens.map((t) => (
        <span key={t.date + t.text} className="bias-week-if">{`${fmtDate(t.date)}: ${t.text}`}</span>
      ))}
    </Link>
  );
}

export function BiasView({ bias, ccy, checklist, week, onUpdate, onChecklist }: Props) {
  const [showHistory, setShowHistory] = useState(false);
  const e = bias?.history?.[0];

  if (!e) {
    return (
      <div className="bias-view">
        <Header ccy={ccy} />
        <p>No bias yet</p>
        <div className="bias-actions">
          <button type="button" onClick={onUpdate}>Write a bias</button>
          {onChecklist && <button type="button" onClick={onChecklist}>Checklist</button>}
        </div>
        {week !== undefined && <Week week={week} />}
      </div>
    );
  }

  const title = (key: string) => checklist.steps.find((s) => s.key === key)?.title ?? cap(key);
  const econ = econOf(e);
  const earlier = bias!.history.slice(1);
  const sectionRows = BIAS_SECTIONS.some((k) => (k === 'economy' ? ECON_PARTS.some(([p]) => econ[p]) : e.sections?.[k]));

  return (
    <div className="bias-view">
      <Header ccy={ccy} e={e} />
      {sectionRows ? (
        BIAS_SECTIONS.map((key) => {
          if (key === 'economy') {
            const parts = ECON_PARTS.filter(([k]) => econ[k]);
            return parts.length ? (
              <div key={key} className="bias-section">
                <h3>{title(key)}</h3>
                {parts.map(([k, label]) => (
                  <Row key={k} title={label} text={econ[k]!} />
                ))}
              </div>
            ) : null;
          }
          const text = e.sections?.[key];
          return text ? (
            <div key={key} className="bias-section">
              <Row title={title(key)} text={text} />
            </div>
          ) : null;
        })
      ) : (
        <p className="bias-text">{e.text}</p>
      )}
      {e.notes && (
        <div className="bias-section">
          <h3>Also</h3>
          <p className="bias-text">{e.notes}</p>
        </div>
      )}
      {e.watch && (
        <p className="bias-watch">
          <strong>Watch</strong> {e.watch}
        </p>
      )}
      <div className="bias-actions">
        <button type="button" onClick={onUpdate}>Update</button>
        {onChecklist && <button type="button" onClick={onChecklist}>Checklist</button>}
        <button type="button" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
          {`History (${earlier.length})`}
        </button>
      </div>
      {showHistory && (
        <ul className="bias-history">
          {earlier.map((h, i) => (
            <li key={`${i}-${h.date}`} data-testid="history-entry">
              <span>{fmtDate(h.date)}</span> <span className={`pill ${h.direction}`}>{cap(h.direction)}</span>{' '}
              <span className="muted">{`${convNum(h.conviction)}/5`}</span> {historySummary(h)}
            </li>
          ))}
        </ul>
      )}
      {week !== undefined && <Week week={week} />}
    </div>
  );
}
