import type { Metadata } from 'next';
import Link from 'next/link';
import { CashierTabs } from '@/components/CashierTabs';
import { groupCode } from '@/components/TicketPaper';
import { cashierState, gamesOf, isKind, KIND_NAME, ticketsToday, type Kind } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { credits } from '@/lib/format';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Tickets' };

const LOOK: Record<string, string> = { 'Win, not cashed out': 'status status-won', 'Refund, not given': 'status status-won', Lost: 'status status-lost' };

export default async function CashierTicketsPage({ searchParams }: { searchParams: Promise<{ game?: string }> }) {
  const { id } = await requirePlayer();
  const asked = (await searchParams).game;
  const db = await getDb();
  const kinds = await gamesOf(db, id);
  const kind: Kind = isKind(asked) && kinds.includes(asked) ? asked : 'dogs';
  const tickets = await ticketsToday(db, id, kind, Date.now());
  const states = tickets.map(cashierState);
  const count = (state: string) => states.filter((s) => s === state).length;
  const waiting = tickets.filter((t) => t.state === 'WON' || t.state === 'REFUND').reduce((sum, t) => sum + t.due, 0);
  return (
    <section className="panel page">
      <CashierTabs here="tickets" />
      <div className="cash-head">
        <h1>Today’s tickets</h1>
        <p className="muted">Lost, won, and cashed out or not.</p>
      </div>
      <div className="switch" role="group" aria-label="Game">
        {kinds.map((key) => (
          <Link key={key} href={`/cashier/tickets?game=${key}`} className="switch-link" aria-current={key === kind ? 'page' : undefined}>
            {KIND_NAME[key]}
          </Link>
        ))}
      </div>
      {tickets.length === 0 ? <p className="muted">No {KIND_NAME[kind].toLowerCase()} tickets sold today.</p> : (
        <>
          <ul className="cash-chips" aria-label="Today in short">
            <li><strong>{tickets.length}</strong>{tickets.length === 1 ? 'ticket' : 'tickets'}</li>
            <li><strong>{count('Cashed out')}</strong>cashed out</li>
            <li className={waiting > 0 ? 'cash-chip-due' : undefined}>
              <strong>{count('Win, not cashed out')}</strong>won, not cashed out{waiting > 0 && ` · ${credits(waiting)} birr to pay`}
            </li>
            <li><strong>{count('Lost')}</strong>lost</li>
            <li><strong>{count('Not run yet')}</strong>not run yet</li>
          </ul>
          <div className="scroll">
            <table className="results">
              <thead><tr><th>Ticket</th><th>Game</th><th className="num">Stake</th><th className="num">Pays</th><th>Status</th></tr></thead>
              <tbody>
                {tickets.map((ticket, i) => (
                  <tr key={ticket.code}>
                    <td><span className="code">{groupCode(ticket.code)}</span><span className="sub">{ticket.sold}</span></td>
                    <td>{ticket.event}</td>
                    <td className="num">{credits(ticket.staked)}</td>
                    <td className="num">{ticket.due > 0 ? credits(ticket.due) : ''}</td>
                    <td>
                      <span className={LOOK[states[i]] ?? 'status'}>{states[i]}</span>
                      {ticket.paidOn && <span className="sub">{ticket.paidOn}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
