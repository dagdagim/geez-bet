'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Role } from '@/lib/accounts';

export function Nav({ role }: { role: Role | null }) {
  const path = usePathname();
  // The games themselves are reached from the cards at the bottom of each one.
  const links = [['/', 'Play'], ['/results', 'Results']];
  if (role === 'player') links.push(['/cashier', 'Cashier'], ['/bets', 'My bets'], ['/scan', 'Scan'], ['/add-money', 'Add money'], ['/withdraw', 'Withdraw']);
  if (role === 'admin') links.push(['/admin', 'Admin']);
  return (
    <nav aria-label="Main">
      {links.map(([href, label]) => {
        const active = href === '/' ? ['/', '/horses', '/keno'].includes(path) : path.startsWith(href);
        return <Link key={href} href={href} aria-current={active ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
