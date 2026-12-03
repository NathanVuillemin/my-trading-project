import { fmtDate } from '../lib/dates';
import { linkStatus, newestDate, type CountryReads, type Latest, type Link } from '../lib/links';

type Props = {
  /** The economy whose prints show; a pair passes both. */
  ccy: string | string[];
  links: Link[];
  /** Link ids to show (a pair passes the union of both currencies' ids). */
  ids: string[];
  reads: CountryReads | null;
};

const PRINTS = [
  ['inflation', 'Inflation'],
  ['growth', 'Growth'],
  ['labour', 'Labour'],
] as const;

const sign = (n: number) => (n > 0 ? '+' : '');

/** Value with a sensible number of decimals: small prices (FX) get four, the rest two. */
const fmtValue = (v: number, kind?: string) => (kind !== 'yield' && Math.abs(v) < 10 ? v.toFixed(4) : v.toFixed(2));

/** Change since the previous day: percent for prices, absolute for yields and spreads. */
const fmtChange = (v: number | null, kind?: string) =>
  v == null ? '' : kind === 'yield' ? `${sign(v)}${v.toFixed(2)}` : `${sign(v)}${v.toFixed(2)}%`;

function Side({ label, last, kind }: { label: string; last?: Latest | null; kind?: string }) {
  if (!last) return <span className="link-side">{label} <span className="muted">no value</span></span>;
  return (
    <span className="link-side">
      {label} {fmtValue(last.value, kind)} {fmtChange(last.chg1d, kind)} <span className="muted">({fmtDate(last.asOf)})</span>
    </span>
  );
}

/** -1 to 1 bar: usual range (p10 to p90) shaded, today's 20-day reading as a dot (amber when it needs a look). */
function Meter({ r, normal, warn }: { r: number; normal: { p10: number; p90: number }; warn: boolean }) {
  const x = (v: number) => ((Math.max(-1, Math.min(1, v)) + 1) / 2) * 200;
  return (
    <svg className="meter" viewBox="0 0 200 14" role="img" aria-label={`r ${r.toFixed(2)}, usual range ${normal.p10.toFixed(2)} to ${normal.p90.toFixed(2)}`}>
      <rect className="meter-track" x="0" y="5" width="200" height="4" rx="2" />
      <rect className="meter-band" x={x(normal.p10)} y="3" width={x(normal.p90) - x(normal.p10)} height="8" rx="2" />
      <line className="meter-zero" x1="100" x2="100" y1="1" y2="13" />
      <circle className={warn ? 'meter-dot warn' : 'meter-dot'} cx={x(r)} cy="7" r="5" />
    </svg>
  );
}

function Prints({ ccy, label, reads }: { ccy: string; label: string; reads: CountryReads | null }) {
  const prints = reads?.currencies?.[ccy];
  const printRows = PRINTS.filter(([k]) => prints?.[k]);
  if (!printRows.length) return null;
  return (
    <section aria-label={label} className="prints">
      <h3>{label}</h3>
      <ul className="print-list">
        {printRows.map(([k, name]) => {
          const p = prints![k]!;
          return (
            <li key={k}>
              <strong>{p.series}</strong> <span className="muted">{p.period}</span>
              <div>
                {p.actual} vs {p.consensus ?? 'no consensus'}
                {p.consensus != null && ' expected'} · previous {p.previous}
              </div>
              <div className="print-meta muted">
                {name} · released {fmtDate(p.released)}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function LinkedMarkets({ ccy, links, ids, reads }: Props) {
  const ccys = Array.isArray(ccy) ? ccy : [ccy];
  const byId = new Map(links.map((l) => [l.id, l]));
  const shown = [...new Set(ids)].map((id) => byId.get(id)).filter((l): l is Link => !!l);
  const newest = newestDate(shown);

  return (
    <div className="linked-markets">
      <div className="pane-head">
        <h3>Linked markets</h3>
        {newest && <span className="muted">newest data {fmtDate(newest)}</span>}
      </div>
      {shown.length === 0 && <p className="muted">No linked markets for {ccys.join(' and ')}</p>}
      <ul className="link-list">
        {shown.map((l) => {
          const st = linkStatus(l);
          return (
            <li key={l.id} className="link-row" aria-label={`${l.labelT} vs ${l.labelD}`}>
              <div className="link-values">
                <Side label={l.labelT} last={l.lastT} kind={l.kindT} />
                <Side label={l.labelD} last={l.lastD} kind={l.kindD} />
              </div>
              <p className="link-story muted">{l.story}</p>
              <div className="link-meter">
                {l.r20 && <Meter r={l.r20.r} normal={l.r20.normal} warn={st.tone === 'warn'} />}
                <span className={`pill ${st.tone === 'warn' ? 'warn' : ''}`}>{st.word}</span>
              </div>
            </li>
          );
        })}
      </ul>
      {ccys.map((c) => (
        <Prints key={c} ccy={c} label={ccys.length > 1 ? `${c} latest prints` : "This economy's latest prints"} reads={reads} />
      ))}
    </div>
  );
}
