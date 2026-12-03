import { Link } from 'react-router-dom';
import { CCYS, ccyBias, ccyScore, entryScore, pairSuggestions, type Bias } from '../lib/bias';

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

function Row({ to, label, on, score, tag }: { to: string; label: string; on: boolean; score?: number | null; tag?: string }) {
  const cls = score == null ? 'muted' : score > 0 ? 'bull' : score < 0 ? 'bear' : 'muted';
  return (
    <Link to={to} className={on ? 'item-row on' : 'item-row'} aria-current={on ? 'page' : undefined}>
      <span>{label}</span>{' '}
      {tag ? <span className="tag">{tag}</span> : score === undefined ? null : <span className={`score ${cls}`}>{score === null ? '·' : signed(score)}</span>}
    </Link>
  );
}

// loaded=false (loading or failed): no scores, since a dot would wrongly say "no bias".
export function BiasNavItems({ biases, loaded, selected }: { biases: Bias[]; loaded: boolean; selected: string }) {
  const to = (id: string) => `/book/bias/${id}`;
  const confirmed = biases.filter((b) => b.group === 'pair' && b.history?.length);
  const suggested = pairSuggestions(biases).filter((s) => !confirmed.some((b) => b.instrument === s.pair));
  const other = biases.filter((b) => (b.group === 'equity' || b.group === 'commodity') && b.history?.length);
  return (
    <div className="bias-nav">
      <div className="group-title">Currencies</div>
      {CCYS.map((c) => (
        <Row key={c} to={to(c)} label={c} on={selected === c} score={!loaded ? undefined : ccyBias(biases, c) ? ccyScore(biases, c) : null} />
      ))}
      <div className="group-title">Pairs</div>
      {confirmed.map((b) => (
        <Row key={b.instrument} to={to(b.instrument)} label={b.instrument} on={selected === b.instrument} score={entryScore(b.history[0])} />
      ))}
      {suggested.map((s) => (
        <Row key={s.pair} to={to(s.pair)} label={s.pair} on={selected === s.pair} tag="suggested" />
      ))}
      <div className="group-title">Other</div>
      {other.map((b) => (
        <Row key={b.instrument} to={to(b.instrument)} label={b.instrument} on={selected === b.instrument} score={entryScore(b.history[0])} />
      ))}
      <Link to={to('new')} className={selected === 'new' ? 'item-row on' : 'item-row'}>
        + New
      </Link>
    </div>
  );
}
