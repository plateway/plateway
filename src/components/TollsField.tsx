import { useEffect, useState } from 'react';
import { readPrice } from '../lib/expense';
import { money } from '../lib/pay';
import { ownKey, TOLLS, TOLLS_CHECKED, tollById, tollToAdd, type JobToll } from '../lib/tolls';
import { useStore } from '../store';
import { Icon } from './bits';

type Props = {
  value: JobToll[];
  onChange: (tolls: JobToll[]) => void;
  /** Tolls the job's road route crosses, by id, offered first. */
  onRoute?: string[];
};

/** One toll on the job, with its price ready to change to what was really paid. */
function TollRow({ toll, onAmount, onRemove }: { toll: JobToll; onAmount: (n: number) => void; onRemove: () => void }) {
  const [text, setText] = useState(toll.amount.toFixed(2));
  // Follow a change made elsewhere, such as the account price picked from a toast.
  useEffect(() => {
    if (readPrice(text) !== toll.amount) setText(toll.amount.toFixed(2));
  }, [toll.amount]);
  const listed = tollById(toll.key);
  const bad = readPrice(text) == null;
  return (
    <li className="toll-row">
      <span className="toll-name">
        <b>{toll.name}</b>
        {listed?.account != null && toll.amount !== listed.account && (
          <button type="button" className="link" onClick={() => onAmount(listed.account!)}>
            Have an account? Use {money(listed.account)}
          </button>
        )}
      </span>
      <span className="exp-money">
        £
        <input
          className="num"
          inputMode="decimal"
          value={text}
          aria-label={`${toll.name} price`}
          aria-invalid={bad}
          onChange={(e) => {
            setText(e.target.value);
            const n = readPrice(e.target.value);
            if (n != null) onAmount(n);
          }}
        />
      </span>
      <button type="button" className="icon-btn small" onClick={onRemove} aria-label={`Remove the ${toll.name} toll`}>
        <Icon name="x" size={16} />
      </button>
    </li>
  );
}

/** Tolls paid on a job: picked from a list of UK tolls, or typed in. Each price is remembered for next time. */
export function TollsField({ value, onChange, onRoute = [] }: Props) {
  const used = useStore((s) => s.tollsUsed);
  const remember = useStore((s) => s.rememberToll);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');

  const has = (key: string) => value.some((t) => t.key === key);
  const add = (toll: JobToll) => {
    onChange([...value, toll]);
    remember(toll);
    setOpen(false);
  };
  const setAmount = (i: number, amount: number) => {
    const next = value.map((t, k) => (k === i ? { ...t, amount } : t));
    onChange(next);
    remember(next[i]);
  };

  // The driver's own tolls, then tolls on the route, then the rest of the list.
  const own = Object.entries(used).filter(([k]) => k.startsWith('own:') && !has(k));
  const listed = [...TOLLS].sort((a, b) => Number(onRoute.includes(b.id)) - Number(onRoute.includes(a.id))).filter((t) => !has(t.id));
  const typed = readPrice(price);
  const addOwn = () => {
    if (!name.trim() || typed == null) return;
    add({ key: ownKey(name), name: name.trim(), amount: typed });
    setName('');
    setPrice('');
  };

  return (
    <div className="tolls">
      <span className="spot-of">Tolls</span>
      {value.length > 0 && (
        <ul className="toll-list">
          {value.map((t, i) => (
            <TollRow key={t.key} toll={t} onAmount={(n) => setAmount(i, n)} onRemove={() => onChange(value.filter((_, k) => k !== i))} />
          ))}
        </ul>
      )}
      {!open ? (
        <button type="button" className="link spot-add" onClick={() => setOpen(true)}>
          + Add a toll
        </button>
      ) : (
        <div className="toll-pick">
          <div className="toll-grid" role="list">
            {own.map(([key, t]) => (
              <button type="button" role="listitem" key={key} onClick={() => add({ key, name: t.name, amount: t.amount })}>
                <b>{t.name}</b>
                <small>{money(t.amount)} · yours</small>
              </button>
            ))}
            {listed.map((t) => {
              const ready = tollToAdd(t.id, used);
              const mine = used[t.id];
              return (
                <button
                  type="button"
                  role="listitem"
                  key={t.id}
                  className={onRoute.includes(t.id) ? 'on-route' : undefined}
                  onClick={() => (ready ? add(ready) : (setName(t.name), setPrice('')))}
                >
                  <b>{t.name}</b>
                  <small>
                    {onRoute.includes(t.id) ? 'On your route · ' : ''}
                    {mine ? `${money(mine.amount)}, as last time` : t.price == null ? 'Type the price' : `${money(t.price)}${t.account != null ? ` · ${money(t.account)} with an account` : ''}`}
                  </small>
                </button>
              );
            })}
          </div>
          <div className="toll-own">
            <label className="mini">
              <span>Another toll</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Swinford Bridge" autoComplete="off" />
            </label>
            <label className="mini">
              <span>Price (£)</span>
              <input className="num" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0.00" aria-invalid={price.trim() !== '' && typed == null} />
            </label>
            <button type="button" className="chip-btn" disabled={!name.trim() || typed == null} onClick={addOwn}>
              Add
            </button>
          </div>
          <p className="hint">Car prices checked {TOLLS_CHECKED}. Change a price to what you paid and it is remembered next time.</p>
          <button type="button" className="link" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
