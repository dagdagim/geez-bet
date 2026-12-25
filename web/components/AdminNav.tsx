'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/admin', 'Overview'], ['/admin/payments', 'Payments'], ['/admin/withdrawals', 'Withdrawals'], ['/admin/requests', 'Requests'], ['/admin/players', 'Accounts'],
  ['/admin/races', 'Dog races'], ['/admin/dogs', 'Dogs'], ['/admin/horse-races', 'Horse races'], ['/admin/horses', 'Horses'],
  ['/admin/motorbike-races', 'Motorbike races'], ['/admin/riders', 'Riders'], ['/admin/car-races', 'Car races'], ['/admin/drivers', 'Drivers'],
  ['/admin/keno', 'Keno'], ['/admin/spin', 'Spin'], ['/admin/bingo', 'Bingo'], ['/admin/bets', 'Bets'], ['/admin/settings', 'Settings'], ['/admin/log', 'Log'],
  ['/admin/test', 'Risk'],
];

/** `waiting` is how many requests are waiting for an answer, by the name of the link. */
export function AdminNav({ waiting }: { waiting: Record<string, number> }) {
  const path = usePathname();
  return (
    <nav className="admin-nav" aria-label="Admin">
      {LINKS.map(([href, label]) => {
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
