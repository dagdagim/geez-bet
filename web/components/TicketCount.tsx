import { type Count, type Kind, KIND_NAME, KINDS } from '@/lib/cashier';
import { credits } from '@/lib/format';

/** The tickets of a time at a glance: confirmed stake, win balance, winning tickets and cancelled tickets. */
export function TicketTiles({ count }: { count: Count }) {
  return (
    <dl className="count-tiles">
      <div className="count-staked">
        <dt>Confirmed stake</dt>
        <dd>{credits(count.staked)} <small>birr</small></dd>
        <span>{count.confirmed} of {count.sold} {count.sold === 1 ? 'ticket' : 'tickets'} confirmed</span>
      </div>
      <div className="count-won">
        <dt>Win balance</dt>
        <dd>{credits(count.winnings)} <small>birr</small></dd>
        <span>{count.unpaid > 0 ? `${credits(count.unpaid)} birr not cashed out yet` : 'All cashed out'}</span>
      </div>
      <div className="count-winners">
        <dt>Winning tickets</dt>
        <dd>{count.won}</dd>
        <span>of {count.sold} sold</span>
      </div>
      <div className="count-cancelled">
        <dt>Cancelled tickets</dt>
        <dd>{count.cancelled}</dd>
        <span>{count.returned > 0 ? `${credits(count.returned)} birr given back` : 'Nothing given back'}</span>
      </div>
    </dl>
  );
}

/** The same, for each game the place sells (`kinds`), and any other game it sold tickets on. */
export function TicketTable({ all, games, kinds }: { all: Count; games: Record<Kind, Count>; kinds: Kind[] }) {
  const row = (key: string, name: string, count: Count, total = false) => (
    <tr key={key} className={total ? 'cash-total' : count.sold === 0 ? 'cash-empty' : undefined}>
      <th scope="row"><span className="cash-game">{!total && <span className={`cash-dot cash-dot-${key}`} aria-hidden="true" />}{name}</span></th>
      <td className="num">{count.sold}</td>
      <td className="num">{count.confirmed}</td>
      <td className="num">{credits(count.staked)}</td>
      <td className="num">{count.won}</td>
      <td className="num">{credits(count.winnings)}</td>
      <td className="num">{count.cancelled}</td>
    </tr>
  );
  return (
    <div className="scroll">
      <table className="results cash-table">
        <thead>
          <tr>
            <th>Game</th><th className="num">Sold</th><th className="num">Confirmed</th><th className="num">Confirmed stake</th>
            <th className="num">Won</th><th className="num">Win balance</th><th className="num">Cancelled</th>
          </tr>
        </thead>
        <tbody>
          {KINDS.filter((kind) => kinds.includes(kind) || games[kind].sold > 0).map((kind) => row(kind, KIND_NAME[kind], games[kind]))}
          {row('all', 'All games', all, true)}
        </tbody>
      </table>
    </div>
  );
}
