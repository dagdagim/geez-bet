import type { Metadata } from 'next';
import Link from 'next/link';
import { CashierTabs } from '@/components/CashierTabs';
import { groupCode } from '@/components/TicketPaper';
import { creditLog, isPeriod, KIND_NAME, type CreditLine, type Period } from '@/lib/cashier';
import { getDb } from '@/lib/db';
import { credits, signed } from '@/lib/format';
import { requirePlayer } from '@/lib/session';

export const metadata: Metadata = { title: 'Credit log' };

const NAME: Record<Period, string> = { day: 'Today', week: 'This week', month: 'This month' };

const WHAT: Record<CreditLine['kind'], string> = {
  START: 'Opening balance', DEPOSIT: 'Payment accepted', ADMIN: 'Changed by the admin', SALE: 'Ticket sold', WIN: 'Winnings',
  REFUND: 'Stake given back', WITHDRAWAL: 'Withdrawal',
};

export default async function CreditLogPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { id } = await requirePlayer();
  const asked = (await searchParams).period;
  const period: Period = isPeriod(asked) ? asked : 'day';
  const log = await creditLog(await getDb(), id, period, Date.now());
  return (
    <section className="panel page">
      <CashierTabs here="credits" />
      <div className="cash-head">
        <h1>Credit log</h1>
        <p className="muted">From {log.from} to {log.to}.</p>
      </div>
      <div className="switch" role="group" aria-label="Period">
        {(Object.keys(NAME) as Period[]).map((key) => (
          <Link key={key} href={`/cashier/credits?period=${key}`} className="switch-link" aria-current={key === period ? 'page' : undefined}>
            {NAME[key]}
          </Link>
        ))}
      </div>
      <div className="cash-hero">
        <p className="cash-hero-main">
          <span>Credits now</span>
          <strong>{credits(log.balance)}<small>credits</small></strong>
        </p>
        <dl className="cash-stats">
          <div><dt>Came in, {NAME[period].toLowerCase()}</dt><dd>+{credits(log.added)}</dd></div>
          <div><dt>Went out, {NAME[period].toLowerCase()}</dt><dd>−{credits(log.taken)}</dd></div>
        </dl>
      </div>
      {log.lines.length === 0 ? <p className="muted">No credits moved {NAME[period].toLowerCase()}.</p> : (
        <div className="scroll">
          <table className="results credit-log">
            <thead>
              <tr><th>Time</th><th>What</th><th>Ticket</th><th className="num">Change</th><th className="num">Balance</th></tr>
            </thead>
            <tbody>
              {log.lines.map((line) => (
                <tr key={line.id}>
                  <td>{line.at}</td>
                  <td>
                    <span className={`credit-kind credit-kind-${line.kind.toLowerCase()}`}>{WHAT[line.kind]}</span>
                    {line.note && <span className="sub">{line.note}</span>}
                  </td>
                  <td>
                    {line.code ? <><span className="code">{groupCode(line.code)}</span><span className="sub">{line.event}{line.game && ` · ${KIND_NAME[line.game]}`}</span></> : ''}
                  </td>
                  <td className={`num ${line.kind === 'START' ? '' : line.change < 0 ? 'credit-out' : 'credit-in'}`}>{line.kind === 'START' ? credits(line.change) : `${line.change > 0 ? '+' : ''}${signed(line.change)}`}</td>
                  <td className="num">{credits(line.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {log.more && <p className="muted">Only the latest 500 changes are shown.</p>}
      <p className="muted">Credits go out when a ticket is sold, and come back when it wins, is cancelled or its race is made void.</p>
    </section>
  );
}
