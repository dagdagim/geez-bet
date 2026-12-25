import { notFound } from 'next/navigation';
import { sellSandboxTicket, switchTestMode } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { getTestDb } from '@/lib/db';
import { credits, localTime } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import { applyAutomaticTestPicks, listTestPicks, testSandboxOn } from '@/lib/test-mode';
import { testSandboxAvailable } from '@/lib/test-mode-state';
import { sandboxShopId } from '@/lib/test-sandbox';
import { listTickets } from '@/lib/tickets';

export default async function TestPage() {
  await requireAdmin();
  if (!testSandboxAvailable()) notFound();
  const db = await getTestDb();
  const now = Date.now();
  const on = await testSandboxOn(db);
  await applyAutomaticTestPicks(db, now, process.env, true);
  const shopId = await sandboxShopId(db);
  const tickets = shopId ? await listTickets(db, now, shopId, 30) : [];
  const picks = await listTestPicks(db);
  return (
    <>
      <h1>Test sandbox</h1>
      <p className="muted">
        This is an isolated sandbox in a separate database schema. Tickets, credits, automatic results and logs here never
        use real shop tickets, balances, payouts or results. Cashiers cannot open this page.
      </p>
      <section className="panel">
        <div className="test-switch">
          <h2>Test mode is {on ? 'ON' : 'off'}</h2>
          <ActionForm action={switchTestMode} button={on ? 'Turn test mode off' : 'Turn test mode on'} look={on ? 'secondary' : 'danger'}>
            <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
          </ActionForm>
        </div>
        <p className="muted">
          New sandbox tickets are marked as test tickets only while this switch is on. After betting closes, the system
          automatically picks the least-staked runner or number. Outcomes with no bets count as zero; ties are picked at
          random. Every pick and switch change is logged.
        </p>
      </section>
      {on && (
        <section className="panel">
          <h2>Create a sandbox ticket</h2>
          <p className="muted">
            Enter one pick and stake per line as <code>number:stake</code>, such as <code>1:10.00</code>. Race picks use
            the runner number shown on the card; Keno uses 1–80, Spin uses 0–36, and Bingo uses a card number. Up to eight
            picks per ticket. Sandbox credits have no cash value.
          </p>
          <ActionForm action={sellSandboxTicket} button="Sell test ticket" clears className="fields">
            <div>
              <label htmlFor="sandbox-game">Game</label>
              <select id="sandbox-game" name="game" required defaultValue="dogs">
                <option value="dogs">Dog racing</option>
                <option value="horses">Horse racing</option>
                <option value="motorbikes">Motorbike racing</option>
                <option value="cars">Car racing</option>
                <option value="keno">Keno</option>
                <option value="spin">Spin</option>
                <option value="bingo">Bingo</option>
              </select>
            </div>
            <div className="whole">
              <label htmlFor="sandbox-lines">Picks and stakes</label>
              <textarea id="sandbox-lines" name="lines" rows={4} required placeholder={'1:10.00\n2:5.00'} />
            </div>
          </ActionForm>
        </section>
      )}
      <section className="panel">
        <h2>Sandbox tickets</h2>
        {tickets.length === 0 ? <p className="muted">No sandbox tickets yet.</p> : (
          <ul>
            {tickets.map((ticket) => (
              <li key={ticket.code}>
                <strong>{ticket.test ? 'TEST' : 'Sandbox'} ticket {ticket.code}</strong> — {ticket.event}; {ticket.state};
                {' '}{credits(ticket.staked)} staked, {credits(ticket.due)} due
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <h2>Automatic test results</h2>
        {picks.length === 0 ? <p className="muted">None yet.</p> : (
          <ul>
            {picks.map((pick) => (
              <li key={`${pick.kind}${pick.id}`}>
                {localTime(pick.at)}: System picked {pick.chosen}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
