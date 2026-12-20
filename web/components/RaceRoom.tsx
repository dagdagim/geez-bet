'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CONDITION, decimal } from '@/lib/format';
import { START_DELAY } from '@/lib/race-plan';
import type { BetType, Selection } from '@/lib/racing';
import type { Room } from '@/lib/room';
import { BetList } from './BetList';
import { BetSlip } from './BetSlip';
import { RaceTrack } from './RaceTrack';
import { Trap } from './Trap';

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The server's time, ticking locally. Asks for new data when a race changes phase. */
function useServerClock(room: Room) {
  const router = useRouter();
  const offset = useRef(0);
  const asked = useRef(0);
  const [now, setNow] = useState(room.now);

  useEffect(() => {
    offset.current = room.now - Date.now();
    asked.current = 0;
    const tick = () => {
      const time = Date.now() + offset.current;
      setNow(time);
      const behind =
        time >= room.endsAt ||
        (time >= room.settlesAt && !room.settled) ||
        (time >= room.startsAt && room.result === null);
      if (behind && Date.now() - asked.current > 2000) {
        asked.current = Date.now();
        router.refresh();
      }
    };
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [room, router]);

  return { now, serverTime: useCallback(() => Date.now() + offset.current, []) };
}

export function RaceRoom({ room }: { room: Room }) {
  const { now, serverTime } = useServerClock(room);
  const [pick, setPick] = useState<(Selection & { raceId: number }) | null>(null);
  const [stake, setStake] = useState('10');
  const [market, setMarket] = useState<'single' | 'exacta'>('single');
  const [exacta, setExacta] = useState<{ raceId: number; first: number | null; second: number | null }>();
  const clear = useCallback(() => {
    setPick(null);
    setExacta(undefined);
  }, []);

  const open = now < room.closesAt;
  // A pick only counts for the race it was made on.
  const selection = pick?.raceId === room.id ? pick : null;
  const pair = exacta?.raceId === room.id ? exacta : { raceId: room.id, first: null, second: null };

  const oddsOf = (s: Selection) =>
    s.type === 'EXACTA'
      ? room.exacta.find((e) => e.first === s.first && e.second === s.second)!.odds
      : room.runners[s.first - 1][s.type === 'WIN' ? 'win' : 'place'];
  const isPicked = (type: BetType, first: number) => selection?.type === type && selection.first === first;

  const toggle = (type: 'WIN' | 'PLACE', first: number) => {
    setExacta(undefined);
    setPick(isPicked(type, first) ? null : { raceId: room.id, type, first, second: null });
  };

  const choosePair = (slot: 'first' | 'second', trap: number) => {
    const other = slot === 'first' ? 'second' : 'first';
    const next = { ...pair, [slot]: pair[slot] === trap ? null : trap };
    if (next[other] === trap) next[other] = null;
    setExacta(next);
    setPick(
      next.first !== null && next.second !== null
        ? { raceId: room.id, type: 'EXACTA', first: next.first, second: next.second }
        : null,
    );
  };

  const off = room.startsAt + START_DELAY * 1000; // when the traps open on screen
  const status = open
    ? ['Betting closes in', clock(room.closesAt - now)]
    : now < off
      ? ['Betting closed. Race starts in', clock(off - now)]
      : now < room.settlesAt
        ? ['They’re off', '']
        : ['Next race in', clock(room.endsAt - now)];

  return (
    <>
      <div className="race-bar">
        <h1>Race {room.number}</h1>
        <span>Track: {CONDITION[room.condition]}</span>
        <p className={open && room.closesAt - now < 10_000 ? 'countdown urgent' : 'countdown'}>
          {status[0]} {status[1] && <strong>{status[1]}</strong>}
        </p>
      </div>

      <div className="room">
        <div className="room-main">
          <RaceTrack
            raceId={room.id} runners={room.runners} seconds={room.seconds} result={room.result}
            clock={() => (serverTime() - room.startsAt) / 1000 - START_DELAY} live
          />

          {room.settled && room.result && (
            <section className="podium" aria-label="Result">
              {room.result.order.slice(0, 3).map((trap, i) => (
                <div key={trap}>
                  <span>{['1st', '2nd', '3rd'][i]}</span>
                  <Trap n={trap} /> <strong>{room.runners[trap - 1].name}</strong>
                </div>
              ))}
            </section>
          )}

          <section className="panel" aria-labelledby="card-title">
            <div className="card-head">
              <h2 id="card-title">Racecard</h2>
              <div className="switch" role="group" aria-label="Bet type">
                <button type="button" aria-pressed={market === 'single'} onClick={() => setMarket('single')}>
                  Win and place
                </button>
                <button type="button" aria-pressed={market === 'exacta'} onClick={() => setMarket('exacta')}>
                  Exacta
                </button>
              </div>
            </div>
            <p className="muted">
              {market === 'single'
                ? 'Win: your dog finishes first. Place: your dog finishes first or second.'
                : 'Pick the first two dogs in the right order.'}
            </p>
            <table>
              <thead>
                <tr>
                  <th>Trap</th>
                  <th>Dog</th>
                  <th className="odds-cell">{market === 'single' ? 'Win' : '1st'}</th>
                  <th className="odds-cell">{market === 'single' ? 'Place' : '2nd'}</th>
                </tr>
              </thead>
              <tbody>
                {room.runners.map((runner) => (
                  <tr key={runner.trap}>
                    <td><Trap n={runner.trap} /></td>
                    <td>
                      <strong className="dog-name">{runner.name}</strong>
                      <span className="sub">Form {runner.form.join(' ')}</span>
                    </td>
                    {market === 'single'
                      ? (['WIN', 'PLACE'] as const).map((type) => {
                          const odds = decimal(type === 'WIN' ? runner.win : runner.place);
                          return (
                            <td className="odds-cell" key={type}>
                              <button
                                type="button" className="odds" disabled={!open}
                                aria-pressed={isPicked(type, runner.trap)}
                                aria-label={`${runner.name} to ${type === 'WIN' ? 'win' : 'place'}, odds ${odds}`}
                                onClick={() => toggle(type, runner.trap)}
                              >
                                {odds}
                              </button>
                            </td>
                          );
                        })
                      : (['first', 'second'] as const).map((slot) => (
                          <td className="odds-cell" key={slot}>
                            <button
                              type="button" className="odds" disabled={!open}
                              aria-pressed={pair[slot] === runner.trap}
                              aria-label={`${runner.name} to finish ${slot}`}
                              onClick={() => choosePair(slot, runner.trap)}
                            >
                              {slot === 'first' ? '1st' : '2nd'}
                            </button>
                          </td>
                        ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <p className="fingerprint">Result fingerprint (SHA-256), set before betting opened: {room.hash}</p>
        </div>

        <aside className="room-side">
          <BetSlip
            key={room.id} room={room} open={open} stake={stake} onStake={setStake} onClear={clear}
            selection={selection && { ...selection, odds: oddsOf(selection) }}
          />
          {room.bets.length > 0 && (
            <section className="panel" aria-labelledby="race-bets-title">
              <h2 id="race-bets-title">Your bets on this race</h2>
              <BetList bets={room.bets} />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
