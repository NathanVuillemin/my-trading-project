import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Bias, BiasFile, Checklist, Group } from '../lib/bias';
import { BiasForm } from './BiasForm';

type Props = {
  biases: Bias[];
  checklist: Checklist;
  onSaved(file: BiasFile, commit: string, instrument: string): void;
};

/** Name as v1 stores it: upper case, no spaces or slashes. */
const clean = (s: string) => s.toUpperCase().replace(/[\s/]/g, '');

/** "+ New": pick equity or commodity and name it, then write it with the same form as everything else. */
export function NewBias({ biases, checklist, onSaved }: Props) {
  const [group, setGroup] = useState<Group>('equity');
  const [name, setName] = useState('');
  const instrument = clean(name);
  const existing = biases.find((b) => b.instrument === instrument);

  return (
    <div className="bias-new">
      <div className="bias-new-pick">
        <label>
          Group{' '}
          <select value={group} onChange={(e) => setGroup(e.target.value as Group)}>
            <option value="equity">Equity</option>
            <option value="commodity">Commodity</option>
          </select>
        </label>{' '}
        <label>
          Instrument <input value={name} onChange={(e) => setName(e.target.value)} placeholder="SPX, GOLD, WTI" />
        </label>
      </div>
      {existing ? (
        <p className="note">
          {instrument} already has a bias. <Link to={`/book/bias/${existing.id}`}>Open it</Link> to update it.
        </p>
      ) : (
        instrument && (
          <BiasForm
            key={`${group}:${instrument}`}
            instrument={instrument}
            group={group}
            current={null}
            checklist={checklist}
            onSaved={(file, commit) => onSaved(file, commit, instrument)}
            onCancel={() => setName('')}
          />
        )
      )}
    </div>
  );
}
