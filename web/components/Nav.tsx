'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function Nav({ signedIn }: { signedIn: boolean }) {
  const path = usePathname();
  const links = [['/', 'Race'], ['/results', 'Results'], ...(signedIn ? [['/bets', 'My bets']] : [])];
  return (
    <nav aria-label="Main">
      {links.map(([href, label]) => {
        const active = href === '/' ? path === '/' : path.startsWith(href);
        return <Link key={href} href={href} aria-current={active ? 'page' : undefined}>{label}</Link>;
      })}
    </nav>
  );
}
