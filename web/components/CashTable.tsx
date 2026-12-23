import { type Cash, type Kind, KIND_NAME, KINDS } from '@/lib/cashier';
import { credits, signed } from '@/lib/format';

/** Cash in and out, in all and for each game. */
export function CashTable({ all, games }: { all: Cash; games: Record<Kind, Cash> }) {
  const row = (name: string, cash: Cash, total = false) => (
    <tr key={name} className={total ? 'cash-total' : undefined}>
      <th scope="row">{name}</th>
      <td className="num">{cash.tickets}</td>
      <td className="num">{credits(cash.taken)}</td>
      <td className="num">{credits(cash.paid)}</td>
      <td className="num">{signed(cash.net)}</td>
    </tr>
  );
  return (
    <div className="scroll">
      <table className="results">
        <thead>
          <tr><th>Game</th><th className="num">Tickets</th><th className="num">Cash in</th><th className="num">Paid out</th><th className="num">In the drawer</th></tr>
        </thead>
        <tbody>
          {KINDS.map((kind) => row(KIND_NAME[kind], games[kind]))}
          {row('All games', all, true)}
        </tbody>
      </table>
    </div>
  );
}
