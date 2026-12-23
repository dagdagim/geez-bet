import Link from 'next/link';
import { bingoIdAt, bingoSchedule } from '@/lib/bingo-rules';
import type { Access, Rights } from '@/lib/games';
import { drawIdAt, drawSchedule, MAX_PICKS, NUMBERS } from '@/lib/keno-rules';
import { spinIdAt, spinSchedule } from '@/lib/spin-rules';
import type { Sport } from '@/lib/sports';
import { Icon } from './Icon';
import { countdown } from './useServerClock';

type Here = Sport | 'keno' | 'spin' | 'bingo';

const CARDS: Record<Here, { title: string; about: string; href: string }> = {
  dogs: { title: 'Dog racing', about: 'Six greyhounds. Betting is open for 4 minutes.', href: '/' },
  horses: { title: 'Horse racing', about: 'Six horses, a race every 2 minutes.', href: '/horses' },
  motorbikes: { title: 'Motorbike racing', about: 'Six riders on superbikes. Bet on the winner or the first three.', href: '/motorbikes' },
  cars: { title: 'Car racing', about: 'Six racing cars, flat out from the lights to the flag.', href: '/cars' },
  keno: { title: 'Keno', about: `Pick 1 to ${MAX_PICKS} of ${NUMBERS}. A draw every 3 minutes.`, href: '/keno' },
  spin: { title: 'Spin', about: 'A wheel of 0 to 36. A number pays 36 times. A spin every 3 minutes.', href: '/spin' },
  bingo: { title: 'Bingo', about: 'Numbered cards, 35 balls of 75. The more lines, the more a card pays. A draw every 4 minutes.', href: '/bingo' },
};

/** What a place still has to do before it can sell a game. */
const BADGE: Record<Exclude<Access, 'ALLOWED'>, string> = {
  NONE: 'Ask to start', ASKED: 'Waiting for approval', REFUSED: 'Not approved',
};

const BALLS = [7, 23, 58];
const BINGO_BALLS = [['B', 7], ['N', 38], ['O', 66]] as const;

function Card({ game, now, access }: { game: Here; now?: number; access?: Access }) {
  const { title, about, href } = CARDS[game];
  let time = null;
  if ((game === 'keno' || game === 'spin' || game === 'bingo') && now !== undefined) {
    const { closesAt, endsAt } = game === 'keno' ? drawSchedule(drawIdAt(now))
      : game === 'bingo' ? bingoSchedule(bingoIdAt(now)) : spinSchedule(spinIdAt(now));
    const next = game === 'spin' ? 'Next spin in' : 'Next draw in';
    time = <>{now < closesAt ? 'Closes in' : next} <strong>{countdown((now < closesAt ? closesAt : endsAt) - now)}</strong></>;
  }
  return (
    <Link href={href} className={`game-card game-card-${game}`}>
      <span className="game-art" aria-hidden="true">
        {game === 'keno'
          ? BALLS.map((n) => <span key={n} className="game-ball">{n}</span>)
          : game === 'bingo'
            ? BINGO_BALLS.map(([letter, n]) => <span key={n} className={`game-ball bingo-ball-${letter}`}><small>{letter}</small>{n}</span>)
            : <img src={`/cards/${game}.webp`} alt="" />}
      </span>
      <span className="game-text">
        <strong>{title}</strong>
        <span>{about}</span>
      </span>
      <span className="game-foot">
        {access && access !== 'ALLOWED' ? <span className="game-badge">{BADGE[access]}</span> : time && <span className="game-time">{time}</span>}
        <span className="game-go">Open <Icon d="M5 12h14M13 6l6 6-6 6" /></span>
      </span>
    </Link>
  );
}

/**
 * The way to the other games, side by side at the bottom of each one. The whole card can be pressed. `rights` is
 * there for a place, to show which games still need the admin's approval.
 */
export function GameCards({ here, now, rights }: { here: Here; now?: number; rights?: Rights }) {
  const others = (['dogs', 'horses', 'motorbikes', 'cars', 'keno', 'spin', 'bingo'] as const).filter((game) => game !== here);
  return (
    // Not a <nav>: the menu's own styles would reach the cards.
    <div className="game-cards" role="navigation" aria-label="Other games">
      {others.map((game) => (
        <Card key={game} game={game} now={now} access={game === 'dogs' ? undefined : rights?.[game]} />
      ))}
    </div>
  );
}
