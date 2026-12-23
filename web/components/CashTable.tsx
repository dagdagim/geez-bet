import { type Cash, type Kind, KIND_NAME, KINDS } from '@/lib/cashier';
import { credits, signed } from '@/lib/format';

/**
 * Cash in and out, in all and for each game the place sells (`kinds`), and any other game it still has cash on. A game
 * that had no cash is greyed.
 */
export function CashTable({ all, games, kinds }: { all: Cash; games: Record<Kind, Cash>; kinds: Kind[] }) {
  const row = (key: string, name: string, cash: Cash, total = false) => {
    const empty = !total && cash.tickets === 0 && cash.taken === 0 && cash.paid === 0;
    return (
      <tr key={key} className={total ? 'cash-total' : empty ? 'cash-empty' : undefined}>
        <th scope="row"><span className="cash-game">{!total && <span className={`cash-dot cash-dot-${key}`} aria-hidden="true" />}{name}</span></th>
        <td className="num">{cash.tickets}</td>
        <td className="num">{credits(cash.taken)}</td>
        <td className="num">{credits(cash.paid)}</td>
        <td className="num"><strong>{signed(cash.net)}</strong></td>
      </tr>
    );
  };
  return (
    <div className="scroll">
      <table className="results cash-table">
        <thead>
          <tr><th>Game</th><th className="num">Tickets</th><th className="num">Cash in</th><th className="num">Paid out</th><th className="num">In the drawer</th></tr>
        </thead>
        <tbody>
          {KINDS.filter((kind) => kinds.includes(kind) || games[kind].tickets > 0 || games[kind].paid > 0)
            .map((kind) => row(kind, KIND_NAME[kind], games[kind]))}
          {row('all', 'All games', all, true)}
        </tbody>
      </table>
    </div>
  );
}
