'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { cancel, check, pay, type TicketReply } from '@/app/ticket-actions';
import { credits, TICKET_STATE } from '@/lib/format';
import type { Rights } from '@/lib/games';
import type { BingoRoom, KenoRoom, Room, SpinRoom } from '@/lib/room';
import { paperWidth } from '@/lib/paper-width';
import { SPORTS, type Sport } from '@/lib/sports';
import type { Ticket, Till } from '@/lib/tickets';
import { Answer } from './Answer';
import { BingoTable } from './BingoTable';
import { GameCards } from './GameCard';
import { GameRequest } from './GameRequest';
import { KenoTable } from './KenoTable';
import { RaceRoom } from './RaceRoom';
import { SpinTable } from './SpinTable';
import { groupCode, TicketPaper } from './TicketPaper';
import { Waiting } from './Waiting';

/** `race` is null while racing is paused. */
type Game = { sport: Sport; race: Room | null } | { keno: KenoRoom } | { spin: SpinRoom } | { bingo: BingoRoom };
/** `rights` says which games this place may sell. */
type Props = { game: Game; rights: Rights; now: number; recent: Ticket[]; till: Till };

/** A player's own page: the game, with printing, checking and paying tickets around it. */
export function Desk({ game, rights, now, recent, till }: Props) {
  const width = useSyncExternalStore(paperWidth.subscribe, paperWidth.read, () => 80 as const);
  const [answer, setAnswer] = useState<TicketReply | null>(null);
  const [paper, setPaper] = useState<{ ticket: Ticket; copy: boolean } | null>(null);
  const [code, setCode] = useState('');
  const [busy, start] = useTransition();
  const scanBox = useRef<HTMLInputElement>(null);

  const lookUp = useCallback((text: string) => {
    setCode('');
    start(async () => setAnswer(await check(text.replace(/\D/g, ''))));
  }, []);
  useScanner(lookUp);

  // Printing waits until the ticket is on the page.
  useEffect(() => {
    if (paper) window.print();
  }, [paper]);

  const onSold = useCallback((ticket: Ticket) => setPaper({ ticket, copy: false }), []);

  // The cursor is left on the page, not in the check box, so the game's keyboard shortcuts work straight away.
  const close = () => {
    setAnswer(null);
    scanBox.current?.blur();
  };

  return (
    <>
      <div className="desk desk-top">
        <form
          className="scan"
          onSubmit={(event) => {
            event.preventDefault();
            if (code.trim()) lookUp(code);
          }}
        >
          <label htmlFor="code">Check a ticket</label>
          <input
            id="code" ref={scanBox} autoComplete="off" inputMode="numeric" value={code}
            placeholder="Scan the barcode or type its number" onChange={(event) => setCode(event.target.value)}
          />
          <button className="button secondary" disabled={busy}>{busy ? 'Checking…' : 'Check'}</button>
        </form>
        <dl className="till">
          <div><dt>Tickets today</dt><dd>{till.tickets}</dd></div>
          <div><dt>Cash taken</dt><dd>{credits(till.taken)}</dd></div>
          <div><dt>Cash paid</dt><dd>{credits(till.paid)}</dd></div>
          <div><dt>Not collected</dt><dd>{credits(till.waiting)}</dd></div>
        </dl>
      </div>

      {'bingo' in game ? (
        rights.bingo === 'ALLOWED'
          ? <BingoTable room={game.bingo} signedIn rights={rights} onSold={onSold} />
          : <BingoTable room={game.bingo} signedIn rights={rights} intro={<GameRequest game="bingo" rights={rights} />} />
      ) : 'spin' in game ? (
        rights.spin === 'ALLOWED'
          ? <SpinTable room={game.spin} signedIn rights={rights} onSold={onSold} />
          : <SpinTable room={game.spin} signedIn rights={rights} intro={<GameRequest game="spin" rights={rights} />} />
      ) : 'keno' in game ? (
        rights.keno === 'ALLOWED'
          ? <KenoTable room={game.keno} signedIn rights={rights} onSold={onSold} />
          : <KenoTable room={game.keno} signedIn rights={rights} intro={<GameRequest game="keno" rights={rights} />} />
      ) : game.race ? (
        game.sport !== 'dogs' && rights[game.sport] !== 'ALLOWED'
          ? <RaceRoom room={game.race} signedIn rights={rights} intro={<GameRequest game={game.sport} rights={rights} />} />
          : <RaceRoom room={game.race} signedIn rights={rights} onSold={onSold} />
      ) : (
        <Waiting>
          <p className="notice bad strip">
            {SPORTS[game.sport].One} racing is paused, so no tickets can be sold for it. You can still check and pay them.
          </p>
          <GameCards here={game.sport} rights={rights} />
        </Waiting>
      )}

      <section className="desk panel">
        <div className="card-head">
          <h2>Your latest tickets</h2>
          <label className="paper-choice">
            Printer paper
            <select value={width} onChange={(event) => paperWidth.set(event.target.value)}>
              <option value={80}>80 mm</option>
              <option value={58}>58 mm</option>
            </select>
          </label>
        </div>
        {recent.length === 0 ? (
          <p className="muted">Tickets you sell will be listed here.</p>
        ) : (
          <div className="scroll">
            <table className="results">
              <thead>
                <tr>
                  <th>Ticket</th><th>Game</th><th className="num">Bets</th><th className="num">Stake</th>
                  <th className="num">Can win</th><th>Status</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((ticket) => (
                  <tr key={ticket.code}>
                    <td><span className="code">{groupCode(ticket.code)}</span><span className="sub">{ticket.sold}</span></td>
                    <td>{ticket.event}</td>
                    <td className="num">{ticket.bets.length}</td>
                    <td className="num">{credits(ticket.staked)}</td>
                    <td className="num">{ticket.most === null ? '' : credits(ticket.most)}</td>
                    <td>
                      <span className={ticket.state === 'WON' ? 'status status-won' : 'status'}>
                        {TICKET_STATE[ticket.state]}{ticket.due > 0 && ` ${credits(ticket.due)}`}
                      </span>
                    </td>
                    <td>
                      <button type="button" className="link-button" onClick={() => setPaper({ ticket, copy: true })}>
                        Print again
                      </button>{' '}
                      {ticket.state === 'RUNNING' && now < ticket.closesAt && (
                        <button
                          type="button" className="link-button" disabled={busy}
                          onClick={() => {
                            if (confirm(`Cancel this ticket and give back ${credits(ticket.staked)} birr?`)) {
                              start(async () => setAnswer(await cancel(ticket.code)));
                            }
                          }}
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {answer && (
        <Answer
          answer={answer} busy={busy} onClose={close}
          onPay={(ticket) => start(async () => setAnswer(await pay(ticket.code)))}
        />
      )}
      {paper && <TicketPaper {...paper} width={width} />}
    </>
  );
}

/**
 * A barcode scanner is a very fast keyboard: the digits, then Enter. Listening to the whole page means that it
 * works wherever the player last clicked, with an answer still open, and over a running race.
 */
function useScanner(onScan: (code: string) => void) {
  useEffect(() => {
    let digits = '';
    let last = -Infinity;
    const onKey = (event: KeyboardEvent) => {
      const quick = event.timeStamp - last < 100; // nobody types twelve digits this fast
      last = event.timeStamp;
      if (/^\d$/.test(event.key)) {
        digits = quick ? digits + event.key : event.key;
      } else if (event.key === 'Enter' && quick && digits.length >= 12) {
        event.preventDefault(); // or it would also press the button in focus
        onScan(digits.slice(-12));
        digits = '';
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onScan]);
}
