'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Role } from '@/lib/accounts';

export function Nav({ role }: { role: Role | null }) {
  const path = usePathname();
  const links = [['/', 'Race'], ['/results', 'Results']];
  if (role === 'player') links.push(['/bets', 'My bets'], ['/scan', 'Scan'], ['/add-money', 'Add money']);
  if (role === 'admin') links.push(['/admin', 'Admin']);
  return (
    <nav aria-label="Main">
      {links.map(([href, label]) => {
        const active = href === '/' ? path === '/' : path.startsWith(href);
        return <Link key={href} href={href} aria-current={active ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
