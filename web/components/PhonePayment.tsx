import { addByPhone } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { CREDITS_PER_BIRR, PROMOTION_CREDITS_PER_BIRR } from '@/lib/deposits';
import type { PayAccount } from '@/lib/pay-accounts';

type Props = {
  accounts: PayAccount[];
  /** Whether the promotion is on, which ticks its box to start with. */
  promotion: boolean;
  /** The player, on their own page. Elsewhere the admin types the name, from `players`. */
  player?: number;
  players?: string[];
};

/** Credits for a player who asks by phone: no transaction ID or screenshot, and accepted at once. */
export function PhonePayment({ accounts, promotion, player, players = [] }: Props) {
  return (
    <ActionForm
      action={addByPhone} button="Add credits now" clears className="fields"
      confirm="Add these credits now? The player can use them at once."
    >
      {player ? (
        <input type="hidden" name="id" value={player} />
      ) : (
        <div>
          <label htmlFor="phone-player">Player</label>
          <input id="phone-player" name="player" list="phone-players" required autoComplete="off" spellCheck={false} />
          <datalist id="phone-players">{players.map((name) => <option key={name} value={name} />)}</datalist>
        </div>
      )}
      <div>
        <label htmlFor="phone-amount">Birr paid</label>
        <input id="phone-amount" name="amount" inputMode="decimal" required autoComplete="off" />
      </div>
      <div>
        <label htmlFor="phone-account">Paid with</label>
        <select id="phone-account" name="account">
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>{account.bank} {account.number}</option>
          ))}
          <option value="">Cash or other</option>
        </select>
      </div>
      <div className="whole">
        <label htmlFor="phone-note">Note for the log (optional)</label>
        <input id="phone-note" name="note" maxLength={200} autoComplete="off" />
      </div>
      <label className="check whole promo-check">
        <input type="checkbox" name="promotion" defaultChecked={promotion} />
        Promotion: give {PROMOTION_CREDITS_PER_BIRR} credits for each birr ({PROMOTION_CREDITS_PER_BIRR}×) instead of {CREDITS_PER_BIRR}
      </label>
    </ActionForm>
  );
}
