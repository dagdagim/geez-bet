import type { Metadata } from 'next';
import Link from 'next/link';
import { createAccount } from '@/app/admin/actions';
import { ActionForm } from '@/components/ActionForm';
import { Pager, readSearch, type Search } from '@/components/Pager';
import { listPlayers, PAGE } from '@/lib/admin';
import { getDb } from '@/lib/db';
import { credits, localTime, ROLE, signed } from '@/lib/format';
import { requireAdmin } from '@/lib/session';

export const metadata: Metadata = { title: 'Accounts' };

export default async function PlayersPage({ searchParams }: { searchParams: Search }) {
  await requireAdmin();
  const { one, page } = await readSearch(searchParams);
  const search = one('q').trim().slice(0, 20);
  const players = await listPlayers(await getDb(), Date.now(), search, page);
  return (
    <>
      <h1>Accounts</h1>
      <section className="panel">
        <form className="filter" role="search">
          <label htmlFor="q">Find a username</label>
          <input id="q" name="q" type="search" defaultValue={search} maxLength={20} />
          <button className="button secondary">Search</button>
        </form>
        {players.length === 0 ? (
          <p className="muted">{search ? `No username contains “${search}”.` : 'No accounts yet.'}</p>
        ) : (
          <div className="scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>Username</th><th>Role</th><th className="num">Balance</th><th className="num">Bets</th>
                  <th className="num">Staked</th><th className="num">Won</th><th className="num">House profit</th><th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/admin/players/${p.id}`}>{p.name}</Link></td>
                    <td>{ROLE[p.role]}{p.blocked && <> <span className="status bad">Blocked</span></>}</td>
                    <td className="num">{credits(p.balance)}</td>
                    <td className="num">{p.money.bets}</td>
                    <td className="num">{credits(p.money.staked)}</td>
                    <td className="num">{credits(p.money.paid)}</td>
                    <td className="num">{signed(p.money.staked - p.money.paid)}</td>
                    <td>{localTime(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager path="/admin/players" query={search ? { q: search } : {}} page={page} more={players.length === PAGE} />
      </section>
      <section className="panel">
        <h2>Add an account</h2>
        <p className="muted">
          Players sell tickets at their own place from their own balance. Admins control everything here.
        </p>
        <ActionForm action={createAccount} button="Add account" clears className="fields">
          <div>
            <label htmlFor="new-name">Username</label>
            <input id="new-name" name="name" required maxLength={20} autoComplete="off" />
          </div>
          <RoleSelect id="new-role" role="player" />
        </ActionForm>
      </section>
    </>
  );
}

function RoleSelect({ id, role }: { id: string; role: string }) {
  return (
    <div>
      <label htmlFor={id}>Role</label>
      <select id={id} name="role" defaultValue={role}>
        {Object.entries(ROLE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
  );
}
