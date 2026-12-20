import type { Metadata } from 'next';
import { saveRules } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { RaceControl } from '@/components/RaceControl';
import { getDb } from '@/lib/db';
import { nextRules } from '@/lib/schedule';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Races' };

export default async function RacesPage() {
  await requireAdmin();
  const { rules } = await nextRules(await getDb());
  const fields = [
    ['betting', 'Betting open (seconds)', rules.betting / 1000, 15, 3600],
    ['results', 'Result on screen (seconds)', rules.results / 1000, 8.5, 300],
    ['win', 'Win margin (%)', rules.margins.win, 0, 50],
    ['place', 'Place margin (%)', rules.margins.place, 0, 50],
    ['quinella', 'Quinella margin (%)', rules.margins.quinella, 0, 50],
    ['exacta', 'Exacta margin (%)', rules.margins.exacta, 0, 50],
  ] as const;
  return (
    <>
      <h1>Races</h1>
      <RaceControl />
      <section className="panel">
        <h2>Timing and odds</h2>
        <p className="muted">
          The margin is the house’s share: a higher one means lower odds. Changes start with the next race, so a race
          never changes while people are betting on it.
        </p>
        <ActionForm action={saveRules} button="Save" className="fields">
          {fields.map(([name, label, value, min, max]) => (
            <div key={name}>
              <label htmlFor={name}>{label}</label>
              <input id={name} name={name} type="number" step="any" min={min} max={max} required defaultValue={value} />
            </div>
          ))}
        </ActionForm>
      </section>
      <section className="panel">
        <h2>Who wins</h2>
        <p>
          Nobody can choose a winner or see one before the race, admins included. Each result is fixed before betting
          opens, and players can check it afterwards. Use margins, dogs and stake limits to shape the game, or make a
          race void if something goes wrong.
        </p>
      </section>
    </>
  );
}
