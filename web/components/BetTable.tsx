import Link from 'next/link';
import { refundBet } from '@/app/admin/actions';
import type { listAllBets } from '@/lib/admin';
import { credits, decimal, localTime } from '@/lib/format';
import { bingoNumber } from '@/lib/bingo-rules';
import { drawNumber } from '@/lib/keno-rules';
import { spinNumber } from '@/lib/spin-rules';
import { raceName } from '@/lib/sports';
import { ActionForm } from './ActionForm';
import { STATUS } from './BetList';
import { BetPick } from './BetPick';
import { groupCode } from './TicketPaper';

/** Bets for admins, with a refund button on the open ones. */
export function BetTable({ bets, player = true }: { bets: Awaited<ReturnType<typeof listAllBets>>; player?: boolean }) {
  if (bets.length === 0) return <p className="muted">No bets here.</p>;
  return (
    <div className="scroll">
      <table className="results">
        <thead>
          <tr>
            <th>Placed</th>{player && <th>Player</th>}<th>Game</th><th>Bet</th><th className="num">Stake</th>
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
              <td>{bet.type === 'BINGO' ? `Bingo ${bingoNumber(bet.drawId)}` : bet.type === 'KENO' ? `Keno ${drawNumber(bet.drawId)}` : bet.type === 'SPIN' ? `Spin ${spinNumber(bet.drawId)}` : raceName(bet.raceId)}</td>
              <td>
                <BetPick bet={bet} />
              </td>
              <td className="num">{credits(bet.stake)}</td>
              <td className="num">{bet.type === 'KENO' || bet.type === 'BINGO' ? '' : decimal(bet.odds)}</td>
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
