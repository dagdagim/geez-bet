import type { Sport } from '@/lib/sports';

/** A runner's number in its colours: the trap of a dog, or the saddle cloth of a horse. */
export function Trap({ n, sport, small }: { n: number; sport: Sport; small?: boolean }) {
  return (
    <span className={`trap ${sport === 'dogs' ? 'trap' : 'cloth'}-${n}${small ? ' trap-small' : ''}`}>
      <b>{n}</b>
    </span>
  );
}

/** The running order with names, for the big screen. */
export function Board({ order, sport, names }: { order: number[]; sport: Sport; names: Map<number, string> }) {
  return (
    <ol className="board" aria-label="Running order, leader first">
      {order.map((n) => (
        <li key={n}><Trap n={n} sport={sport} small /> <span>{names.get(n)}</span></li>
      ))}
    </ol>
  );
}

export function TrapList({ order, sport, label }: { order: number[]; sport: Sport; label: string }) {
  return (
    <ol className="trap-list" aria-label={label}>
      {order.map((n) => (
        <li key={n}><Trap n={n} sport={sport} small /></li>
      ))}
    </ol>
  );
}
