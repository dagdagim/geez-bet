export function Trap({ n, small }: { n: number; small?: boolean }) {
  return (
    <span className={`trap trap-${n}${small ? ' trap-small' : ''}`}>
      <b>{n}</b>
    </span>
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
