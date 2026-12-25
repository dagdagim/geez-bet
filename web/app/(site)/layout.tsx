import Link from 'next/link';
import { logout } from '@/app/actions';
import { Nav } from '@/components/Nav';
import { getDb } from '@/lib/db';
import { credits } from '@/lib/format';
import { getHouse } from '@/lib/house';
import { currentUser } from '@/lib/session';
import { testModeOn } from '@/lib/test-mode';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const db = await getDb();
  const { announcement, registration } = await getHouse(db);
  const test = await testModeOn(db);
  return (
    <>
      <header className="site-header">
        <div className="wrap">
          <Link href="/" className="logo">GreyHouse</Link>
          <Nav role={user?.role ?? null} />
          {user ? (
            <div className="account">
              {user.role === 'player' && (
                <span className="balance"><strong>{credits(user.balance)}</strong> credits</span>
              )}
              <form action={logout}><button className="header-button">Sign out</button></form>
            </div>
          ) : (
            <div className="account">
              <Link className="header-button" href="/login">Sign in</Link>
              {registration && <Link className="button" href="/register">Join</Link>}
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
        {test && <p className="notice test-banner" role="status">TEST MODE: this is a test copy, not real money. Results can be chosen by the admin.</p>}
        {announcement && <p className="notice announcement">{announcement}</p>}
        {children}
      </main>
      <footer className="wrap">
        <p>18+. Only bet what you can afford to lose.</p>
        <p>
          Dogs made from{' '}
          <a href="https://commons.wikimedia.org/wiki/File:Slow_motion_of_running_greyhound.webm">
            greyhound footage by Supreme Chungus
          </a>
          {' '}and cheering from{' '}
          <a href="https://commons.wikimedia.org/wiki/File:Arrowhead_Stadium_crowd_noise.wav">
            a crowd recording by Kj1595
          </a>
          , both edited, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>. Horses made from
          photographs by Eadweard Muybridge, 1887. Amharic Keno voice: Built with Higgs Materials licensed from Boson AI
          USA, Inc., Copyright Boson AI USA, Inc., All Rights Reserved and Meta Llama 3 licensed under the Meta Llama 3
          Community License, Copyright Meta Platforms, Inc., All Rights Reserved.
        </p>
      </footer>
    </>
  );
}
