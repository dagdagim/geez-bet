import type { Metadata } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';
import Link from 'next/link';
import { Nav } from '@/components/Nav';
import { credits } from '@/lib/format';
import { currentUser } from '@/lib/session';
import { logout } from './actions';
import './globals.css';

const body = Barlow({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-body' });
const display = Barlow_Condensed({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-display' });

export const metadata: Metadata = {
  title: { default: 'GreyHouse: greyhound racing', template: '%s | GreyHouse' },
  description: 'Back a greyhound with play credits. A new race every 90 seconds.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`}>
      <body>
        <header className="site-header">
          <div className="wrap">
            <Link href="/" className="logo">GreyHouse</Link>
            <Nav signedIn={user !== null} />
            {user ? (
              <div className="account">
                <span className="balance"><strong>{credits(user.balance)}</strong> credits</span>
                <form action={logout}><button className="header-button">Sign out</button></form>
              </div>
            ) : (
              <div className="account">
                <Link className="header-button" href="/login">Sign in</Link>
                <Link className="button" href="/register">Join</Link>
              </div>
            )}
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer className="wrap">
          <p>18+. GreyHouse uses play credits only. They have no cash value and can’t be bought or cashed out.</p>
          <p>
            Dogs made from{' '}
            <a href="https://commons.wikimedia.org/wiki/File:Slow_motion_of_running_greyhound.webm">
              greyhound footage by Supreme Chungus
            </a>
            {' '}and cheering from{' '}
            <a href="https://commons.wikimedia.org/wiki/File:Arrowhead_Stadium_crowd_noise.wav">
              a crowd recording by Kj1595
            </a>
            , both edited, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>.
          </p>
        </footer>
      </body>
    </html>
  );
}
