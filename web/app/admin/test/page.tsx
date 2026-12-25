import { notFound } from 'next/navigation';
import { switchTestMode, testBingo, testKeno, testRace, testSpin } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { getRace } from '@/lib/betting';
import { getDb } from '@/lib/db';
import { localTime } from '@/lib/format';
import { requireAdmin } from '@/lib/session';
import { ALL_SPORTS, numberOf, SPORTS } from '@/lib/sports';
import {
  bingoTarget, kenoTarget, listTestPicks, raceTarget, spinTarget, testModeLock, testModeOn,
} from '@/lib/test-mode';

// Only for the admin, and only on a test copy of the site: the live site has no such page. It has no title of its own,
// so the tab of someone sent away from it gives nothing away.
export default async function TestPage() {
  await requireAdmin();
  if (testModeLock()) notFound();
  const db = await getDb();
  const now = Date.now();
  const on = await testModeOn(db);
  const picks = await listTestPicks(db);
  const races = on
    ? await Promise.all(ALL_SPORTS.map(async (sport) => {
      const target = await raceTarget(db, sport, now);
      return { sport, target, race: target && (await getRace(db, target.id)) };
    }))
    : [];
  const [keno, spin, bingo] = on ? await Promise.all([kenoTarget(db, now), spinTarget(db, now), bingoTarget(db, now)]) : [];
  const until = (closesAt: number) => `betting open until ${localTime(closesAt)}`;
  return (
    <>
      <h1>Test mode</h1>
      <p className="muted">
        For checking tickets, results, payouts and reports from start to end. It works only on this test copy of the site,
        with its own database on this computer. It never works on the live site. Cashier accounts can&rsquo;t see it. Every
        change here is written to the Log.
      </p>
      <section className="panel">
        <div className="test-switch">
          <h2>Test mode is {on ? 'ON' : 'off'}</h2>
          <ActionForm action={switchTestMode} button={on ? 'Turn test mode off' : 'Turn test mode on'} look={on ? 'secondary' : 'danger'}>
            <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
          </ActionForm>
        </div>
        {on && <p className="muted">Every page shows a TEST MODE notice while it is on, and tickets on a chosen result print TEST TICKET.</p>}
      </section>
      {on && (
        <>
          <section className="panel">
            <h2>Races</h2>
            <p className="muted">
              Choose the winner, and if you like the runner in 2nd place, of the next race. It applies to the race open now if
              nothing is sold on it yet, or else to the one after. The rest finish in the order they would have.
            </p>
            {races.map(({ sport, target, race }) => (
              <div key={sport}>
                <h3>{SPORTS[sport].title}: {target ? `${target.name}, ${until(target.schedule.closesAt)}` : 'paused'}</h3>
                {target && race && (
                  <ActionForm key={target.id} action={testRace} button="Choose" className="fields">
                    <input type="hidden" name="sport" value={sport} />
                    <div>
                      <label htmlFor={`first-${sport}`}>Wins</label>
                      <select id={`first-${sport}`} name="first" required defaultValue="">
                        <option value="" disabled>Pick one</option>
                        {race.runners.map((runner) => (
                          <option key={runner.trap} value={runner.trap}>{numberOf(runner)} {runner.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`second-${sport}`}>2nd (optional)</label>
                      <select id={`second-${sport}`} name="second" defaultValue="">
                        <option value="">As it falls</option>
                        {race.runners.map((runner) => (
                          <option key={runner.trap} value={runner.trap}>{numberOf(runner)} {runner.name}</option>
                        ))}
                      </select>
                    </div>
                  </ActionForm>
                )}
              </div>
            ))}
          </section>
          <section className="panel">
            <h2>Keno: {keno!.name}, {until(keno!.schedule.closesAt)}</h2>
            <ActionForm key={keno!.id} action={testKeno} button="Choose" className="fields">
              <div className="whole">
                <label htmlFor="numbers">Numbers that will be drawn (up to 10, such as 7 23 60)</label>
                <input id="numbers" name="numbers" autoComplete="off" required />
              </div>
            </ActionForm>
          </section>
          <section className="panel">
            <h2>Spin: {spin!.name}, {until(spin!.schedule.closesAt)}</h2>
            <ActionForm key={spin!.id} action={testSpin} button="Choose" className="fields">
              <div>
                <label htmlFor="number">Where the ball stops (0 to 36)</label>
                <input id="number" name="number" inputMode="numeric" autoComplete="off" required />
              </div>
            </ActionForm>
          </section>
          <section className="panel">
            <h2>Bingo: {bingo!.name}, {until(bingo!.schedule.closesAt)}</h2>
            <ActionForm key={bingo!.id} action={testBingo} button="Choose" className="fields">
              <div>
                <label htmlFor="card">Card that completes its top line (1 to 1000)</label>
                <input id="card" name="card" inputMode="numeric" autoComplete="off" required />
              </div>
            </ActionForm>
          </section>
        </>
      )}
      <section className="panel">
        <h2>Results chosen</h2>
        {picks.length === 0 ? <p className="muted">None yet.</p> : (
          <ul>
            {picks.map((pick) => (
              <li key={`${pick.kind}${pick.id}`}>{localTime(pick.at)}: {pick.admin} chose {pick.chosen}</li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
