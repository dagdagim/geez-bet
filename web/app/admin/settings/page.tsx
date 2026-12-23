import type { Metadata } from 'next';
import { saveSettings } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { TelegramPanel } from '@/components/TelegramPanel';
import { getDb } from '@/lib/db';
import { CREDITS_PER_BIRR, PROMOTION_CREDITS_PER_BIRR } from '@/lib/deposits';
import { getHouse } from '@/lib/house';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Settings' };

const SWITCHES = [
  ['betting', 'Take bets'], ['registration', 'Let new players join'],
  ['promotion', `Promotion: 1 birr buys ${PROMOTION_CREDITS_PER_BIRR} credits instead of ${CREDITS_PER_BIRR} (2000 birr = ${(2000 * PROMOTION_CREDITS_PER_BIRR).toLocaleString('en-US')} credits)`],
] as const;
const AMOUNTS = [
  ['minStake', 'Smallest stake'], ['maxStake', 'Largest stake'], ['startBalance', 'Free credits for a new account'],
] as const;
const ACCOUNTS = [['telebirr', 'Telebirr number'], ['cbe', 'CBE account number']] as const;

export default async function SettingsPage() {
  const admin = await requireAdmin();
  const house = await getHouse(await getDb());
  return (
    <>
      <h1>Settings</h1>
      <section className="panel">
        <p className="muted">These take effect at once. Pages that are already open notice within 15 seconds.</p>
        <ActionForm action={saveSettings} button="Save settings" className="fields">
          <div className="whole">
            {SWITCHES.map(([name, label]) => (
              <label key={name} className="check">
                <input type="checkbox" name={name} defaultChecked={house[name]} /> {label}
              </label>
            ))}
          </div>
          {AMOUNTS.map(([name, label]) => (
            <div key={name}>
              <label htmlFor={name}>{label}</label>
              <input
                id={name} name={name} inputMode="decimal" autoComplete="off" required
                defaultValue={(house[name] / 100).toFixed(2)}
              />
            </div>
          ))}
          <p className="whole muted">
            Players send money to these accounts to buy credits. Leave one empty to stop taking money that way.
          </p>
          {ACCOUNTS.map(([name, label]) => (
            <div key={name}>
              <label htmlFor={name}>{label}</label>
              <input id={name} name={name} inputMode="numeric" autoComplete="off" maxLength={30} defaultValue={house[name]} />
            </div>
          ))}
          <div className="whole">
            <label htmlFor="announcement">Announcement on the player site (leave empty for none)</label>
            <input id="announcement" name="announcement" maxLength={200} autoComplete="off" defaultValue={house.announcement} />
          </div>
        </ActionForm>
      </section>
      <TelegramPanel admin={admin.id} />
    </>
  );
}
