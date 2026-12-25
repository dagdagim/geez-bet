'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/admin', 'Overview'], ['/admin/payments', 'Payments'], ['/admin/requests', 'Requests'], ['/admin/players', 'Accounts'],
  ['/admin/races', 'Dog races'], ['/admin/dogs', 'Dogs'], ['/admin/horse-races', 'Horse races'], ['/admin/horses', 'Horses'],
  ['/admin/motorbike-races', 'Motorbike races'], ['/admin/riders', 'Riders'], ['/admin/car-races', 'Car races'], ['/admin/drivers', 'Drivers'],
  ['/admin/keno', 'Keno'], ['/admin/spin', 'Spin'], ['/admin/bingo', 'Bingo'], ['/admin/bets', 'Bets'], ['/admin/settings', 'Settings'], ['/admin/log', 'Log'],
];

/**
 * `waiting` is how many requests are waiting for an answer, by the name of the link. `test` adds the Test page, only on a
 * copy of the site where test mode can work: never on the live site.
 */
export function AdminNav({ waiting, test }: { waiting: Record<string, number>; test: boolean }) {
  const path = usePathname();
  const links = test ? [...LINKS, ['/admin/test', 'Test']] : LINKS;
  return (
    <nav className="admin-nav" aria-label="Admin">
      {links.map(([href, label]) => {
        const active = href === '/admin' ? path === href : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
            {label}
            {waiting[label] > 0 && <span className="count">{waiting[label]}<span className="unseen"> waiting</span></span>}
          </Link>
        );
      })}
    </nav>
  );
}
