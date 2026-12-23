import Link from 'next/link';
import type { Sport } from '@/lib/sports';

const TABS = [
  ['dogs', '/results', 'Dog races'], ['horses', '/results/horses', 'Horse races'], ['motorbikes', '/results/motorbikes', 'Motorbikes'],
  ['cars', '/results/cars', 'Cars'], ['keno', '/results/keno', 'Keno'], ['spin', '/results/spin', 'Spin'],
  ['bingo', '/results/bingo', 'Bingo'],
];

export function ResultTabs({ game }: { game: Sport | 'keno' | 'spin' | 'bingo' }) {
  return (
    <nav className="tabs" aria-label="Game">
      {TABS.map(([key, href, label]) => (
        <Link key={key} href={href} aria-current={game === key ? 'page' : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
