import type { Metadata } from 'next';
import Link from 'next/link';
import { logout } from '@/app/actions';
import { AdminNav } from '@/components/AdminNav';
import { getDb } from '@/lib/db';
import { countWaiting } from '@/lib/deposits';
import { countRequests } from '@/lib/game-access';
import { requireAdmin } from '@/lib/session';
import { testModeLock, testModeOn } from '@/lib/test-mode';

export const metadata: Metadata = { title: { default: 'Admin', template: '%s | GreyHouse admin' } };

// Each page checks for itself too: a layout is not drawn again when moving between pages.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  const db = await getDb();
  return (
    <>
      <header className="site-header">
        <div className="wrap">
          <Link href="/admin" className="logo">GreyHouse admin</Link>
          <div className="account">
            <span className="balance">{user.name}</span>
            <Link className="header-button" href="/">Player site</Link>
            <form action={logout}><button className="header-button">Sign out</button></form>
          </div>
        </div>
      </header>
      <div className="wrap admin">
        <AdminNav waiting={{ Payments: await countWaiting(db), Requests: await countRequests(db) }} test={testModeLock() === null} />
        <main className="page">
          {(await testModeOn(db)) && (
            <p className="notice test-banner" role="status">
              TEST MODE is on. Test-event results are picked automatically by stake. <Link href="/admin/test">Test page</Link>
            </p>
          )}
          {children}
        </main>
      </div>
    </>
  );
}
