import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CCYS, isMajorPair, type Bias, type BiasFile, type Checklist, type Group } from '../lib/bias';
import { clearDraft, hasDraft } from '../lib/draft';
import { BiasForm } from './BiasForm';

type Props = {
  biases: Bias[];
  checklist: Checklist;
  onSaved(file: BiasFile, commit: string, instrument: string): void;
};

/** Name as v1 stores it: upper case, no spaces or slashes. */
const clean = (s: string) => s.toUpperCase().replace(/[\s/]/g, '');

/**
 * "+ New": pick equity or commodity and name it, press Start, then write with the same form as everything else.
 * The name is committed before the form exists, so editing it can never throw away typed text.
 */
export function NewBias({ biases, checklist, onSaved }: Props) {
  const [group, setGroup] = useState<Group>('equity');
  const [name, setName] = useState('');
  const [started, setStarted] = useState(false);
  const instrument = clean(name);
  const existing = biases.find((b) => b.instrument === instrument);
  const hasOwnPage = CCYS.includes(instrument) || isMajorPair(instrument);
  const canStart = !!instrument && !existing && !hasOwnPage;

  const change = () => {
    if (hasDraft(instrument)) {
      if (!window.confirm('You have unsaved text for this market. Throw it away and change the name?')) return;
      clearDraft(instrument);
    }
    setStarted(false);
  };

  return (
    <div className="bias-new">
      <form
        className="bias-new-pick"
        onSubmit={(e) => {
          e.preventDefault();
          if (canStart) setStarted(true);
        }}
      >
        <label>
          Group{' '}
          <select value={group} disabled={started} onChange={(e) => setGroup(e.target.value as Group)}>
            <option value="equity">Equity</option>
            <option value="commodity">Commodity</option>
          </select>
        </label>{' '}
        <label>
          Instrument <input value={name} disabled={started} onChange={(e) => setName(e.target.value)} placeholder="SPX, GOLD, WTI" />
        </label>{' '}
        {started ? (
          <button type="button" onClick={change}>Change</button>
        ) : (
          <button type="submit" disabled={!canStart}>Start</button>
        )}
      </form>
      {!started && existing && (
        <p className="note">
          {instrument} already has a bias.{' '}
          <Link to={`/book/bias/${existing.group === 'currency' || existing.group === 'pair' ? existing.instrument : existing.id}`}>Open it</Link> to update it.
        </p>
      )}
      {!started && hasOwnPage && <p className="note">{instrument} has its own page in the lists on the left.</p>}
      {started && (
        <BiasForm
          key={`${group}:${instrument}`}
          instrument={instrument}
          group={group}
          current={null}
          checklist={checklist}
          onSaved={(file, commit) => onSaved(file, commit, instrument)}
          onCancel={() => setStarted(false)}
        />
      )}
    </div>
  );
}
