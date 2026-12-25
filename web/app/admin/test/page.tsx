import { notFound } from 'next/navigation';
import { switchTestMode } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { getDb } from '@/lib/db';
import { localTime } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import { listTestPicks, testModeLock, testModeOn } from '@/lib/test-mode';

// Only admins can open this page, and only on a test copy of the site.
export default async function TestPage() {
  await requireAdmin();
  if (testModeLock()) notFound();
  const db = await getDb();
  const on = await testModeOn(db);
  const picks = await listTestPicks(db);
  return (
    <>
      <h1>Test mode</h1>
      <p className="muted">
        Test mode works only on this copy of the site with its own database on this computer. Cashiers cannot open this page.
        A test event is marked when its first ticket is sold while test mode is on. After betting closes, the system
        automatically picks the runner or numbers with the least money staked on them. Outcomes with no bets count as zero;
        ties are picked at random. For combination bets, the stake counts toward each runner or number on that bet.
      </p>
      <section className="panel">
        <div className="test-switch">
          <h2>Test mode is {on ? 'ON' : 'off'}</h2>
          <ActionForm action={switchTestMode} button={on ? 'Turn test mode off' : 'Turn test mode on'} look={on ? 'secondary' : 'danger'}>
            <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
          </ActionForm>
        </div>
        {on && <p className="muted">Every automatic result and switch change is written to the Log. Test events stay marked through their result.</p>}
      </section>
      <section className="panel">
        <h2>Automatic test results</h2>
        {picks.length === 0 ? <p className="muted">None yet.</p> : (
          <ul>
            {picks.map((pick) => (
              <li key={`${pick.kind}${pick.id}`}>
                {localTime(pick.at)}: {pick.admin === 'System' ? 'System picked' : `${pick.admin} chose`} {pick.chosen}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
