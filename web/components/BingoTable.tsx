'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CARDS, cardOf, isCard } from '@/lib/bingo-rules';
import { preloadBingo } from '@/lib/bingo-sound';
import { credits } from '@/lib/format';
import type { Rights } from '@/lib/games';
import type { BingoRoom } from '@/lib/room';
import { soundChoice } from '@/lib/sound';
import type { Ticket } from '@/lib/tickets';
import { BingoCard } from './BingoCard';
import { BingoPays } from './BingoPays';
import { BingoSlip, MAX_CARDS, type BingoSet } from './BingoSlip';
import { BingoBall, BingoStage } from './BingoStage';
import { FullscreenButton } from './FullscreenButton';
import { GameCards } from './GameCard';
import { KeyBar } from './KeyBar';
import { focusStake, useShortcuts } from './useShortcuts';
import { countdown, useServerClock } from './useServerClock';

type Props = {
  room: BingoRoom;
  signedIn: boolean;
  /** Only players sell tickets. For anyone else the page is a screen to watch. */
  onSold?: (ticket: Ticket) => void;
  /** Above the cards, for a place that can't sell Bingo yet. Draws then only fill the screen when asked to. */
  intro?: React.ReactNode;
  rights?: Rights;
};

const randomCard = () => 1 + Math.floor(Math.random() * CARDS);

/** Cards to bet on. When betting closes the draw fills the screen, and then it is back to betting. */
export function BingoTable({ room, signedIn, onSold, intro, rights }: Props) {
  const { now, serverTime } = useServerClock(room);
  const [draft, setDraft] = useState<{ drawId: number; sets: BingoSet[] }>({ drawId: room.id, sets: [] });
  const [typed, setTyped] = useState('1');
  const [choice, setChoice] = useState<{ id: number; watch: boolean }>(); // made for one draw
  const leave = useCallback(() => setChoice({ id: room.id, watch: false }), [room.id]);
  const watching = choice?.id === room.id ? choice.watch : !intro;
  const side = useRef<HTMLElement>(null);
  useEffect(() => {
    setTyped(String(randomCard())); // after the first paint, so the server and the browser agree on it
    if (soundChoice.read()) preloadBingo();
  }, []);

  const closed = now >= room.closesAt;
  const open = !closed && room.betting && !room.void;

  // A ticket being made only counts for the draw it was started on.
  const sets = draft.drawId === room.id ? draft.sets : [];
  const change = (sets: BingoSet[]) => setDraft({ drawId: room.id, sets });
  /** Puts a card on the ticket. Returns why it can't, if it can't. */
  const addCard = (card: number) => {
    if (!isCard(card)) return `Cards are numbered 1 to ${CARDS}.`;
    if (sets.some((set) => set.card === card)) return `Card ${card} is already on the ticket.`;
    if (sets.length >= MAX_CARDS) return `A ticket holds ${MAX_CARDS} cards.`;
    change([...sets, { card, stake: sets.at(-1)?.stake ?? '10' }]);
  };

  // Keyboard: a card number and Space adds it, R adds a card picked at random, C clears the ticket.
  const shortcuts = useShortcuts({
    on: open && !!onSold, digits: 4,
    keys: {
      ' ': (typed) => {
        if (typed === '') return 'Type a card number first, then press Space.';
        setTyped(typed);
        return addCard(Number(typed));
      },
      r: () => {
        if (sets.length >= MAX_CARDS) return `A ticket holds ${MAX_CARDS} cards.`;
        let card = randomCard();
        while (sets.some((set) => set.card === card)) card = randomCard();
        setTyped(String(card));
        return addCard(card);
      },
      c: () => change([]),
    },
    onEnter: () => (focusStake(side.current) ? undefined : 'Add a card first, then press Enter to type the stake.'),
  });

  if (closed && !room.void && watching) {
    return <BingoStage key={room.id} room={room} now={now} serverTime={serverTime} onLeave={leave} />;
  }

  // The card on show: the number being typed, or else the last one looked at.
  const card = Number(shortcuts.typed || typed);
  const good = isCard(card);
  const taken = sets.some((set) => set.card === card);
  const add = () => change([...sets, { card, stake: sets.at(-1)?.stake ?? '10' }]);

  const [last] = room.before;
  const won = room.lastBets.reduce((sum, bet) => sum + (bet.status === 'WON' ? bet.paid : 0), 0);
  return (
    <>
      <div className="race-bar">
        <h1>Bingo {room.number}</h1>
        <p className={!closed && room.closesAt - now < 10_000 ? 'countdown urgent' : 'countdown'}>
          {closed || room.void ? 'Next draw in' : room.betting ? 'Betting closes in' : 'Draw in'}{' '}
          <strong>{countdown((closed || room.void ? room.endsAt : room.closesAt) - now)}</strong>
        </p>
        {closed && !room.void && (
          <button type="button" className="button secondary" onClick={() => setChoice({ id: room.id, watch: true })}>Watch the draw</button>
        )}
        <FullscreenButton />
      </div>
      {room.void ? (
        <p className="notice bad strip" role="status">This draw is void. All stakes have been returned.</p>
      ) : !room.betting ? (
        <p className="notice bad strip" role="status">Betting on Bingo is switched off at the moment. You can still watch the draws.</p>
      ) : (
        <div className="strip">
          <span>Last draw</span>
          {last.void ? 'was void, and stakes were returned.' : <Link href={`/results/bingo/${last.id}`}>See its {last.numbers.length} balls and check a card</Link>}
          {!last.void && room.lastBets.length > 0 && (
            <strong className={won > 0 ? 'status status-won' : 'status'}>
              {won > 0 ? `Your cards won ${credits(won)}` : 'None of your cards won'}
            </strong>
          )}
        </div>
      )}
      {intro}
      <div className="room bingo-room">
        <div className="room-main">
          <section className="panel">
            <div className="card-head">
              <h2>{onSold ? 'Pick a card' : 'Look up a card'}</h2>
              <div className="bingo-pick">
                <label htmlFor="bingo-card">Card number</label>
                <input
                  id="bingo-card" inputMode="numeric" autoComplete="off" value={shortcuts.typed || typed} aria-invalid={!good}
                  onChange={(event) => {
                    shortcuts.clear();
                    setTyped(event.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  onKeyDown={(event) => {
                    // Space adds the card here too, and Enter goes to the stake.
                    if (!onSold || !open || (event.key !== ' ' && event.key !== 'Enter')) return;
                    event.preventDefault();
                    shortcuts.setError((event.key === ' ' ? addCard(card) : focusStake(side.current) ? '' : 'Add a card first, then press Enter to type the stake.') || '');
                  }}
                />
                <button
                  type="button" className="chip"
                  onClick={() => {
                    shortcuts.clear();
                    setTyped(String(randomCard()));
                  }}
                >
                  Pick for me
                </button>
              </div>
            </div>
            {good ? <BingoCard card={card} grid={cardOf(card)} /> : <p className="notice bad">Cards are numbered 1 to {CARDS}.</p>}
            {onSold && (
              <button type="button" className="button wide" disabled={!open || !good || taken || sets.length >= MAX_CARDS} onClick={add}>
                {taken ? 'This card is on the ticket' : sets.length >= MAX_CARDS ? `A ticket holds ${MAX_CARDS} cards` : 'Add this card to the ticket'}
              </button>
            )}
          </section>
          <BingoPays pays={room.pays} />
          {room.test
            ? <p className="fingerprint test-mark">TEST: the system picked the least-staked numbers. Ties were random.</p>
            : <p className="fingerprint">Result fingerprint (SHA-256), set before betting opened: {room.hash}</p>}
        </div>
        <aside className="room-side" ref={side}>
          {onSold ? (
            <BingoSlip
              key={room.id} room={room} open={open} sets={sets} onChange={change} onSold={onSold}
              onShow={(card) => {
                shortcuts.clear();
                setTyped(String(card));
              }}
              keyboard={open && (
                <KeyBar
                  typed={shortcuts.typed} error={shortcuts.error}
                  help={[
                    [['25', 'Space'], 'Adds card 25 to the ticket. A ticket can hold several cards'],
                    [['R'], 'Adds a card picked at random'],
                    [['C'], 'Clears the ticket'],
                  ]}
                />
              )}
            />
          ) : (
            <>
              <section className="panel page">
                <h2>Last draws</h2>
                {room.before.slice(0, 3).map((draw) => (
                  <div key={draw.id}>
                    <strong>Bingo {draw.number}</strong>{draw.void && ' (void)'}
                    <div className="balls">{draw.numbers.map((n) => <BingoBall key={n} n={n} />)}</div>
                  </div>
                ))}
              </section>
              {!signedIn && (
                <section className="panel page">
                  <h2>Have a place of your own?</h2>
                  <p className="muted">Sign in to sell Bingo cards for this draw.</p>
                  <Link className="button" href="/login">Sign in</Link>
                </section>
              )}
            </>
          )}
        </aside>
      </div>
      <GameCards here="bingo" now={now} rights={rights} />
    </>
  );
}
