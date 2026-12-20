import type { Metadata } from 'next';
import { editDog } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { getDb } from '@/lib/db';
import type { Dog } from '@/lib/racing';
import { nextRules } from '@/lib/schedule';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Dogs' };

const RATINGS = [
  ['speed', 'Speed'], ['acceleration', 'Acceleration'], ['stamina', 'Stamina'], ['consistency', 'Consistency'],
] as const;
const BLANK: Dog = { name: '', active: true, speed: 83, acceleration: 83, stamina: 83, consistency: 77, trapPreference: 3 };

function DogForm({ dog }: { dog: Dog }) {
  const isNew = dog === BLANK;
  const at = isNew ? 'new' : dog.name.replaceAll(' ', '-');
  return (
    <ActionForm action={editDog} button={isNew ? 'Add dog' : 'Save'} clears={isNew} className="fields">
      {!isNew && <input type="hidden" name="old" value={dog.name} />}
      <div>
        <label htmlFor={`${at}-name`}>Name</label>
        <input id={`${at}-name`} name="name" required maxLength={24} autoComplete="off" defaultValue={dog.name} />
      </div>
      {RATINGS.map(([key, label]) => (
        <div key={key}>
          <label htmlFor={`${at}-${key}`}>{label} (50 to 100)</label>
          <input id={`${at}-${key}`} name={key} type="number" min={50} max={100} required defaultValue={dog[key]} />
        </div>
      ))}
      <div>
        <label htmlFor={`${at}-trap`}>Favourite trap</label>
        <input
          id={`${at}-trap`} name="trapPreference" type="number" min={1} max={6} required defaultValue={dog.trapPreference}
        />
      </div>
      <label className="check"><input type="checkbox" name="active" defaultChecked={dog.active} /> Racing</label>
    </ActionForm>
  );
}

export default async function DogsPage() {
  await requireAdmin();
  const { dogs } = (await nextRules(await getDb())).rules;
  return (
    <>
      <h1>Dogs</h1>
      <p className="muted">
        {dogs.filter((dog) => dog.active).length} of {dogs.length} dogs are racing. Six are drawn for each race, and
        better ratings give shorter odds. Changes start with the next race.
      </p>
      <section className="panel">
        <h2>Add a dog</h2>
        <p className="muted">
          The commentator knows the first 36 dogs by name. He calls new and renamed dogs by their trap number.
        </p>
        <DogForm dog={BLANK} />
      </section>
      <section className="panel">
        <h2>All dogs</h2>
        <ul className="dogs">
          {dogs.map((dog) => (
            <li key={dog.name}>
              <details>
                <summary>
                  <strong>{dog.name}</strong>
                  <span className="muted">
                    Speed {dog.speed}, acceleration {dog.acceleration}, stamina {dog.stamina}
                  </span>
                  <span className={dog.active ? 'status status-won' : 'status'}>{dog.active ? 'Racing' : 'Resting'}</span>
                </summary>
                <DogForm dog={dog} />
              </details>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
