import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { blockPlayer, changeBalance, changeRole, decideGame, givePassword } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { PhonePayment } from '@/components/PhonePayment';
import { BetTable } from '@/components/BetTable';
import { Pager, readSearch, type Search } from '@/components/Pager';
import { getPlayer, listAllBets, PAGE } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { getHouse } from '@/lib/house';
import { listPayAccounts } from '@/lib/pay-accounts';
import { credits, localTime, ROLE } from '@/lib/format';
import { ALL_GAMES, GAMES } from '@/lib/games';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Account' };

const STANDING = {
  NONE: 'Can’t sell it and has not asked to.',
  ASKED: 'Is asking to sell it.',
  ALLOWED: 'Can sell it.',
  REFUSED: 'Can’t sell it. The place can ask again.',
};

type Props = { params: Promise<{ id: string }>; searchParams: Search };

export default async function PlayerPage({ params, searchParams }: Props) {
  const admin = await requireAdmin();
  const id = Number((await params).id);
  const now = Date.now();
  const player = Number.isSafeInteger(id) ? await getPlayer(await getDb(), now, id) : null;
  if (!player) notFound();
  const { page } = await readSearch(searchParams);
  const bets = await listAllBets(await getDb(), now, { userId: id }, page);
  const who = <input type="hidden" name="id" value={id} />;
  const accounts = await listPayAccounts(await getDb());
  const { promotion } = await getHouse(await getDb());
  const { staked, paid } = player.money;
  return (
    <>
      <p><Link href="/admin/players">All accounts</Link></p>
      <h1>{player.name}</h1>
      <p className="muted">
        {ROLE[player.role]}, joined {localTime(player.createdAt)}. {player.phone && `Phone: ${player.phone}. `}Finished bets: {player.money.bets}, with{' '}
        {credits(staked)} staked and {credits(paid)} won back.
      </p>
      {player.blocked && <p className="notice bad">This account is blocked and can’t sign in.</p>}
      <section className="panel">
        <h2>Balance: {credits(player.balance)}</h2>
        <ActionForm action={changeBalance} button="Change balance" clears className="fields">
          {who}
          <div>
            <label htmlFor="direction">Change</label>
            <select id="direction" name="direction">
              <option value="give">Give credits</option>
              <option value="take">Take credits</option>
            </select>
          </div>
          <div>
            <label htmlFor="amount">Amount</label>
            <input id="amount" name="amount" inputMode="decimal" autoComplete="off" required />
          </div>
          <div>
            <label htmlFor="reason">Reason, for the log</label>
            <input id="reason" name="reason" maxLength={200} autoComplete="off" />
          </div>
        </ActionForm>
      </section>
      <section className="panel">
        <h2>Add money for a phone request</h2>
        <p className="muted">
          When {player.name} phones and asks for credits. Enter the birr they paid: no transaction ID or screenshot is needed.
        </p>
        <PhonePayment accounts={accounts} promotion={promotion} player={id} />
      </section>
      {player.role === 'player' && (
        <section className="panel">
          <h2>Games</h2>
          <p className="muted">Every place can sell dog races. Horse races and Keno need your approval.</p>
          <ul className="requests">
            {ALL_GAMES.map((game) => {
              const access = player.games[game];
              const { name, inText } = GAMES[game];
              return (
                <li key={game}>
                  <div><strong>{name}</strong><span className="sub">{STANDING[access]}</span></div>
                  <div className="switches">
                    {(access === 'ALLOWED' ? ['no'] : access === 'ASKED' ? ['yes', 'no'] : ['yes']).map((allowed) => (
                      <ActionForm
                        key={allowed} action={decideGame} look={allowed === 'yes' ? 'button' : 'secondary'}
                        button={allowed === 'yes' ? `Approve for ${inText}` : access === 'ASKED' ? 'Refuse' : `Stop ${inText} here`}
                        confirm={access === 'ALLOWED' ? `Stop ${player.name} from selling ${inText}? Tickets already sold are still paid.` : undefined}
                      >
                        {who}
                        <input type="hidden" name="game" value={game} />
                        <input type="hidden" name="allowed" value={allowed} />
                      </ActionForm>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {player.id === admin.id ? (
        <p className="muted">This is you. Another admin has to change your role, password or access.</p>
      ) : (
        <section className="panel">
          <h2>Access</h2>
          <ActionForm key={player.role} action={changeRole} button="Change role" look="secondary" className="filter">
            {who}
            <label htmlFor="role">Role</label>
            <select id="role" name="role" defaultValue={player.role}>
              {Object.entries(ROLE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </ActionForm>
          <div className="switches">
            <ActionForm
              action={givePassword} button="Give a new password" look="secondary"
              confirm={`Give ${player.name} a new password? The old one stops working and they are signed out.`}
            >
              {who}
            </ActionForm>
            <ActionForm
              action={blockPlayer} look={player.blocked ? 'secondary' : 'danger'}
              button={player.blocked ? 'Unblock' : 'Block this account'}
              confirm={player.blocked ? undefined : `Block ${player.name}? They are signed out at once.`}
            >
              {who}
              <input type="hidden" name="blocked" value={player.blocked ? 'no' : 'yes'} />
            </ActionForm>
          </div>
        </section>
      )}
      <section className="panel">
        <h2>Bets</h2>
        <BetTable bets={bets} player={false} />
        <Pager path={`/admin/players/${id}`} page={page} more={bets.length === PAGE} />
      </section>
    </>
  );
}
