'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/admin', 'Overview'], ['/admin/payments', 'Payments'], ['/admin/players', 'Accounts'], ['/admin/races', 'Races'],
  ['/admin/dogs', 'Dogs'], ['/admin/bets', 'Bets'], ['/admin/settings', 'Settings'], ['/admin/log', 'Log'],
];

/** `payments` is how many are waiting to be checked. */
export function AdminNav({ payments }: { payments: number }) {
  const path = usePathname();
  return (
    <nav className="admin-nav" aria-label="Admin">
      {LINKS.map(([href, label]) => {
        const active = href === '/admin' ? path === href : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
            {label}
            {label === 'Payments' && payments > 0 && <span className="count">{payments}<span className="unseen"> waiting</span></span>}
          </Link>
        );
      })}
    </nav>
  );
}
