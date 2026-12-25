import Link from 'next/link';
import { takeBackWithdrawal } from '@/app/withdraw-actions';
import { ActionForm } from '@/components/ActionForm';
import { credits, localTime } from '@/lib/format';
import { METHODS, type Withdrawal } from '@/lib/withdrawals';

const STATE = { PENDING: 'Waiting', PAID: 'Paid', REFUSED: 'Refused, credits given back', CANCELLED: 'Cancelled, credits given back' };

/**
 * Withdrawals that players asked for. With `player`, for admins: who asked. Otherwise for the player who asked, who can
 * cancel one that is still waiting. Only use it on the server.
 */
export function WithdrawalTable({ withdrawals, player = false }: { withdrawals: Withdrawal[]; player?: boolean }) {
  return (
    <div className="scroll">
      <table className="results">
        <thead>
          <tr>
            <th>Asked</th>{player && <th>Player</th>}<th>To</th><th className="num">Credits</th><th className="num">Birr</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {withdrawals.map((w) => (
            <tr key={w.id}>
              <td>{localTime(w.sentAt)}</td>
              {player && <td><Link href={`/admin/players/${w.userId}`}>{w.player}</Link></td>}
              <td>{METHODS[w.method]}<span className="sub code">{w.account}</span></td>
              <td className="num">{credits(w.credits)}</td>
              <td className="num">{credits(w.birr)}</td>
              <td className="payment-state">
                <span className={w.status === 'PAID' ? 'status status-won' : 'status'}>{STATE[w.status]}</span>
                {w.status === 'PAID' && w.reference && <span className="sub">Transaction <span className="code">{w.reference}</span></span>}
                {w.decidedAt !== null && w.status !== 'CANCELLED' && (
                  <span className="sub">{localTime(w.decidedAt)}{player && w.decidedBy && `, by ${w.decidedBy}`}</span>
                )}
                {w.note && <span className="sub">{w.note}</span>}
                {!player && w.status === 'PENDING' && (
                  <ActionForm
                    action={takeBackWithdrawal} button="Cancel" look="link"
                    confirm="Cancel this withdrawal? The credits go back into your account."
                  >
                    <input type="hidden" name="id" value={w.id} />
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
