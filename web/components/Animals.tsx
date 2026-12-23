import { editAnimal } from '@/app/admin/actions';
import { getDb } from '@/lib/db';
import type { Animal } from '@/lib/racing';
import { nextRules } from '@/lib/schedule';
import { requireAdmin } from '@/lib/session';
import { SPORTS, type Sport } from '@/lib/sports';
import { ActionForm } from './ActionForm';

const RATINGS = [
  ['speed', 'Speed'], ['acceleration', 'Acceleration'], ['stamina', 'Stamina'], ['consistency', 'Consistency'],
] as const;
const BLANK: Animal = { name: '', active: true, speed: 83, acceleration: 83, stamina: 83, consistency: 77, trapPreference: 3 };

function AnimalForm({ sport, animal, field }: { sport: Sport; animal: Animal; field: number }) {
  const { entrant: one, number } = SPORTS[sport];
  const isNew = animal === BLANK;
  const at = isNew ? 'new' : animal.name.replaceAll(' ', '-');
  return (
    <ActionForm action={editAnimal} button={isNew ? `Add ${one}` : 'Save'} clears={isNew} className="fields">
      <input type="hidden" name="sport" value={sport} />
      {!isNew && <input type="hidden" name="old" value={animal.name} />}
      <div>
        <label htmlFor={`${at}-name`}>Name</label>
        <input id={`${at}-name`} name="name" required maxLength={24} autoComplete="off" defaultValue={animal.name} />
      </div>
      {RATINGS.map(([key, label]) => (
        <div key={key}>
          <label htmlFor={`${at}-${key}`}>{label} (50 to 100)</label>
          <input id={`${at}-${key}`} name={key} type="number" min={50} max={100} required defaultValue={animal[key]} />
        </div>
      ))}
      <div>
        <label htmlFor={`${at}-trap`}>Favourite {number === 'Trap' ? 'trap' : sport === 'horses' ? 'gate' : 'grid place'}</label>
        <input
          id={`${at}-trap`} name="trapPreference" type="number" min={1} max={field} required
          defaultValue={Math.min(animal.trapPreference, field)}
        />
      </div>
      <label className="check"><input type="checkbox" name="active" defaultChecked={animal.active} /> Racing</label>
    </ActionForm>
  );
}

/** The admin's page for the dogs, horses, riders or drivers that races are drawn from. */
export async function Animals({ sport }: { sport: Sport }) {
  await requireAdmin();
  const { entrant: one, entrants: many } = SPORTS[sport];
  const title = many[0].toUpperCase() + many.slice(1);
  const { animals, field } = (await nextRules(await getDb(), sport)).rules;
  return (
    <>
      <h1>{title}</h1>
      <p className="muted">
        {animals.filter((animal) => animal.active).length} of {animals.length} {many} are racing. {field} are drawn for each race, and
        better ratings give shorter odds. Changes start with the next race.
      </p>
      <section className="panel">
        <h2>Add a {one}</h2>
        <p className="muted">
          The commentator knows the {many} that came with the site by name. He calls new and renamed ones by their number.
        </p>
        <AnimalForm sport={sport} animal={BLANK} field={field} />
      </section>
      <section className="panel">
        <h2>All {many}</h2>
        <ul className="dogs">
          {animals.map((animal) => (
            <li key={animal.name}>
              <details>
                <summary>
                  <strong>{animal.name}</strong>
                  <span className="muted">
                    Speed {animal.speed}, acceleration {animal.acceleration}, stamina {animal.stamina}
                  </span>
                  <span className={animal.active ? 'status status-won' : 'status'}>{animal.active ? 'Racing' : 'Resting'}</span>
                </summary>
                <AnimalForm sport={sport} animal={animal} field={field} />
              </details>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
