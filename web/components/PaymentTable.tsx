import Link from 'next/link';
import type { Deposit } from '@/lib/deposits';
import { credits, localTime } from '@/lib/format';

const STATE = { PENDING: 'Waiting', ACCEPTED: 'Added', REFUSED: 'Refused' };

/** Payments that players have sent. Only use it on the server. */
export function PaymentTable({ payments, player = false }: { payments: Deposit[]; player?: boolean }) {
  return (
    <div className="scroll">
      <table className="results">
        <thead>
          <tr>
            <th>Sent</th>{player && <th>Player</th>}<th>Paid with</th><th className="num">Birr sent</th>
            <th>Transaction ID</th><th>Screenshot</th><th>Status</th>
          </tr>
        </thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id}>
              <td>{localTime(p.sentAt)}</td>
              {player && <td><Link href={`/admin/players/${p.userId}`}>{p.player}</Link></td>}
              <td>{p.method}{p.paidTo && <span className="sub">{p.paidTo}</span>}</td>
              <td className="num">{credits(p.amount)}</td>
              <td>{p.reference ? <span className="code">{p.reference}</span> : <span className="muted">Not given</span>}</td>
              <td>{p.screenshot ? <a href={`/screenshots/${p.id}`} target="_blank">Open</a> : <span className="muted">None</span>}</td>
              <td className="payment-state">
                <span className={p.status === 'ACCEPTED' ? 'status status-won' : 'status'}>
                  {STATE[p.status]}{p.status === 'ACCEPTED' && ` ${credits(p.credited)} credits`}
                </span>
                {p.addedBy && <span className="sub">By phone, added by {p.addedBy}</span>}
                {p.note && <span className="sub">{p.note}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
