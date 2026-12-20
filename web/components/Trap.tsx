export function Trap({ n, small }: { n: number; small?: boolean }) {
  return (
    <span className={`trap trap-${n}${small ? ' trap-small' : ''}`}>
      <b>{n}</b>
    </span>
  );
}

/** The running order with names, for the big screen. */
export function Board({ order, names }: { order: number[]; names: Map<number, string> }) {
  return (
    <ol className="board" aria-label="Running order, leader first">
      {order.map((n) => (
        <li key={n}><Trap n={n} small /> <span>{names.get(n)}</span></li>
      ))}
    </ol>
  );
}

export function TrapList({ order, label }: { order: number[]; label: string }) {
  return (
    <ol className="trap-list" aria-label={label}>
      {order.map((n) => (
        <li key={n}><Trap n={n} small /></li>
      ))}
    </ol>
  );
}
