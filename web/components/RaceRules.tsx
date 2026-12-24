import { saveRules } from '@/app/admin/actions';
import { getDb } from '@/lib/db';
import { BET_TYPE } from '@/lib/format';
import { PACES, type Margins } from '@/lib/racing';
import { nextRules } from '@/lib/schedule';
import { requireAdmin } from '@/lib/session';
import { isMotor, SPORTS, type Sport } from '@/lib/sports';
import { ActionForm } from './ActionForm';
import { RaceControl } from './RaceControl';

/** The admin's page for the races of one sport. */
export async function RaceRules({ sport }: { sport: Sport }) {
  await requireAdmin();
  const { race, many, bets } = SPORTS[sport];
  const { rules } = await nextRules(await getDb(), sport);
  const fields = [
    ['betting', 'Betting open (seconds)', rules.betting / 1000, 15, 3600],
    ['results', 'Result on screen (seconds)', rules.results / 1000, 8.5, 300],
    // Dogs and horses only: motorbikes and cars already race at their own speeds.
    ...(isMotor(sport) ? [] : [['pace', 'Running speed (%)', rules.pace ?? 100, PACES.least, PACES.most] as const]),
    ...bets.map((type) => {
      const key = type.toLowerCase() as keyof Margins;
      return [key, `${BET_TYPE[type]} margin (%)`, rules.margins[key], 0, 50] as const;
    }),
  ] as const;
  return (
    <>
      <h1>{race}s</h1>
      <RaceControl sport={sport} />
      <section className="panel">
        <h2>Timing and odds</h2>
        <p className="muted">
          The margin is the house’s share: a higher one means lower odds.{' '}
          {!isMotor(sport) && `Running speed is how fast the ${many} run: 100% is their first pace, more is faster. A race
          still lasts as long, so the schedule does not change. `}
          Changes start with the next race, so a race never changes while people are betting on it.
        </p>
        <ActionForm action={saveRules} button="Save" className="fields">
          <input type="hidden" name="sport" value={sport} />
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
          opens, and players can check it afterwards. Use margins, {many} and stake limits to shape the game, or make a
          race void if something goes wrong.
        </p>
      </section>
    </>
  );
}
