import Link from 'next/link';
import { refundBet } from '@/app/admin/actions';
import type { listAllBets } from '@/lib/admin';
import { BET_TYPE, credits, decimal, localTime } from '@/lib/format';
import { raceNumber } from '@/lib/racing';
import { ActionForm } from './ActionForm';
import { STATUS } from './BetList';
import { groupCode } from './TicketPaper';
import { Trap } from './Trap';

/** Bets for admins, with a refund button on the open ones. */
export function BetTable({ bets, player = true }: { bets: Awaited<ReturnType<typeof listAllBets>>; player?: boolean }) {
  if (bets.length === 0) return <p className="muted">No bets here.</p>;
  return (
    <div className="scroll">
      <table className="results">
        <thead>
          <tr>
            <th>Placed</th>{player && <th>Player</th>}<th>Race</th><th>Bet</th><th className="num">Stake</th>
            <th className="num">Odds</th><th>Status</th>
          </tr>
        </thead>
        <tbody>
          {bets.map((bet) => (
            <tr key={bet.id}>
              <td>{localTime(bet.placedAt)}</td>
              {player && (
                <td>
                  <Link href={`/admin/players/${bet.userId}`}>{bet.player}</Link>
                  {bet.ticket !== null && <span className="sub">Ticket {groupCode(bet.ticket)}</span>}
                </td>
              )}
              <td>{raceNumber(bet.raceId)}</td>
              <td>
                <span className="winner">
                  {BET_TYPE[bet.type]} <Trap n={bet.first} small /> {bet.firstName}
                  {bet.second !== null && <><Trap n={bet.second} small /> {bet.secondName}</>}
                </span>
              </td>
              <td className="num">{credits(bet.stake)}</td>
              <td className="num">{decimal(bet.odds)}</td>
              <td>
                <span className={bet.status === 'WON' ? 'status status-won' : 'status'}>
                  {STATUS[bet.status]}{bet.status === 'WON' && ` ${credits(bet.paid)}`}
                </span>{' '}
                {bet.status === 'OPEN' && (
                  <ActionForm
                    action={refundBet} button="Refund" look="link" className="inline-form"
                    confirm={`Cancel this bet and return ${credits(bet.stake)}?`}
                  >
                    <input type="hidden" name="id" value={bet.id} />
                  </ActionForm>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
