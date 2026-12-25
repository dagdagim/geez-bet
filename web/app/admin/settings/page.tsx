import type { Metadata } from 'next';
import { deletePayAccount, newPayAccount, saveOdds, savePayAccount, saveSettings } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { TelegramPanel } from '@/components/TelegramPanel';
import { getDb } from '@/lib/db';
import { CREDITS_PER_BIRR, PROMOTION_CREDITS_PER_BIRR } from '@/lib/deposits';
import { getHouse } from '@/lib/house';
import { getOddsRules } from '@/lib/odds-cut';
import { listPayAccounts, MAX_PAY_ACCOUNTS, type PayAccount } from '@/lib/pay-accounts';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Settings' };

const SWITCHES = [
  ['betting', 'Take bets'], ['registration', 'Let new players join'],
  ['promotion', `Promotion: 1 birr buys ${PROMOTION_CREDITS_PER_BIRR} credits instead of ${CREDITS_PER_BIRR} (2000 birr = ${(2000 * PROMOTION_CREDITS_PER_BIRR).toLocaleString('en-US')} credits)`],
] as const;
const AMOUNTS = [
  ['minStake', 'Smallest stake'], ['maxStake', 'Largest stake'], ['startBalance', 'Free credits for a new account'],
] as const;
const BANKS = [
  'Telebirr', 'CBE', 'CBE Birr', 'M-Pesa', 'Awash Bank', 'Dashen Bank', 'Bank of Abyssinia', 'Wegagen Bank', 'Hibret Bank',
  'Nib Bank', 'Cooperative Bank of Oromia', 'Abay Bank', 'Bunna Bank', 'Zemen Bank', 'Amhara Bank', 'Siinqee Bank',
];

/** The three boxes of an account. `key` keeps the ids of the boxes apart. */
function AccountBoxes({ account, id }: { account?: PayAccount; id: string }) {
  return (
    <>
      <div>
        <label htmlFor={`bank-${id}`}>Bank or wallet</label>
        <input id={`bank-${id}`} name="bank" list="banks" required maxLength={40} autoComplete="off" defaultValue={account?.bank} />
      </div>
      <div>
        <label htmlFor={`number-${id}`}>Account number</label>
        <input id={`number-${id}`} name="number" inputMode="numeric" required maxLength={34} autoComplete="off" defaultValue={account?.number} />
      </div>
      <div>
        <label htmlFor={`holder-${id}`}>Account holder</label>
        <input id={`holder-${id}`} name="holder" required maxLength={60} autoComplete="off" defaultValue={account?.holder} />
      </div>
    </>
  );
}

export default async function SettingsPage() {
  const admin = await requireAdmin();
  const db = await getDb();
  const house = await getHouse(db);
  const odds = await getOddsRules(db);
  const accounts = await listPayAccounts(db);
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
          <div className="whole">
            <label htmlFor="announcement">Announcement on the player site (leave empty for none)</label>
            <input id="announcement" name="announcement" maxLength={200} autoComplete="off" defaultValue={house.announcement} />
          </div>
        </ActionForm>
      </section>
      <section className="panel">
        <h2>Odds that move with the money</h2>
        <p className="muted">
          When much is staked, the odds of new bets go down, as bookmakers do. Results stay random: only the odds change. The
          lower odds show on the racecard and the ticket before a bet is placed, and tickets already sold keep the odds printed
          on them. A cut takes a share off what a bet wins above its stake, so odds never go below 1.01. Races and Spin only:
          Keno and Bingo pay by fixed tables.
        </p>
        <ActionForm action={saveOdds} button="Save odds rules" className="fields">
          <div className="whole">
            <label className="check"><input type="checkbox" name="on" defaultChecked={odds.on} /> Let odds move with the money</label>
          </div>
          <div>
            <label htmlFor="runnerLoss">A runner or Spin number gets lower odds when the house would lose more than this on it</label>
            <input id="runnerLoss" name="runnerLoss" inputMode="decimal" autoComplete="off" required defaultValue={(odds.runnerLoss / 100).toFixed(2)} />
          </div>
          <div>
            <label htmlFor="runnerCut">Its odds go down by up to this percent, reached at three times that loss</label>
            <input id="runnerCut" name="runnerCut" inputMode="numeric" autoComplete="off" required defaultValue={odds.runnerCut} />
          </div>
          <div>
            <label htmlFor="shopLoss">A shop gets lower odds when it is down more than this today</label>
            <input id="shopLoss" name="shopLoss" inputMode="decimal" autoComplete="off" required defaultValue={(odds.shopLoss / 100).toFixed(2)} />
          </div>
          <div>
            <label htmlFor="shopCut">Its odds go down by this percent</label>
            <input id="shopCut" name="shopCut" inputMode="numeric" autoComplete="off" required defaultValue={odds.shopCut} />
          </div>
        </ActionForm>
      </section>
      <section className="panel">
        <h2>Accounts players pay into</h2>
        <p className="muted">
          Players see these on the Add money page, with the holder’s name, and say which one they paid into.
        </p>
        <datalist id="banks">{BANKS.map((bank) => <option key={bank} value={bank} />)}</datalist>
        {accounts.length === 0 && (
          <p className="notice bad">There are no accounts, so players can’t buy credits. Add one below.</p>
        )}
        <ul className="pay-accounts">
          {accounts.map((account) => (
            <li key={account.id}>
              <ActionForm action={savePayAccount} button="Save" className="fields">
                <input type="hidden" name="id" value={account.id} />
                <AccountBoxes account={account} id={String(account.id)} />
              </ActionForm>
              <ActionForm
                action={deletePayAccount} button="Remove" look="danger"
                confirm={`Remove ${account.bank} ${account.number}? Players will no longer see it.`}
              >
                <input type="hidden" name="id" value={account.id} />
              </ActionForm>
            </li>
          ))}
        </ul>
        {accounts.length < MAX_PAY_ACCOUNTS && (
          <>
            <h3>Add an account</h3>
            <ActionForm action={newPayAccount} button="Add account" clears className="fields">
              <AccountBoxes id="new" />
            </ActionForm>
          </>
        )}
      </section>
      <TelegramPanel admin={admin.id} />
    </>
  );
}
