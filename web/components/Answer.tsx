'use client';

import { useEffect, useRef } from 'react';
import type { TicketReply } from '@/app/ticket-actions';
import { BET_TYPE, credits, decimal } from '@/lib/format';
import { payout } from '@/lib/payout';
import type { Ticket } from '@/lib/tickets';
import { groupCode } from './TicketPaper';
import { Trap } from './Trap';

/** What the player sees after a scan. */
const ANSWER: Record<Ticket['state'], { title: string; tone: 'good' | 'bad' | 'wait' }> = {
  WON: { title: 'Winner', tone: 'good' },
  REFUND: { title: 'Refund the stake', tone: 'good' },
  LOST: { title: 'Not a winner', tone: 'bad' },
  PAID: { title: 'Already paid', tone: 'bad' },
  CANCELLED: { title: 'Cancelled ticket', tone: 'bad' },
  RUNNING: { title: 'Race not finished', tone: 'wait' },
};

type AnswerProps = { answer: TicketReply; busy: boolean; onClose: () => void; onPay: (ticket: Ticket) => void };

/** Says whether a scanned ticket has won, and what to pay. */
export function Answer({ answer, busy, onClose, onPay }: AnswerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  const { ticket, error } = answer;
  const { title, tone } = ticket ? ANSWER[ticket.state] : { title: 'Not valid', tone: 'bad' as const };
  const owed = ticket && (ticket.state === 'WON' || ticket.state === 'REFUND');
  return (
    <dialog ref={dialog} className={`answer answer-${tone}`} aria-labelledby="answer-title" onClose={onClose}>
      <div className="answer-head" role="status">
        <h2 id="answer-title">{title}</h2>
        {owed && <p className="answer-due">Give {credits(ticket.due)} birr in cash</p>}
        {owed && <p>It is already in your account.</p>}
        {error && <p>{error}</p>}
        {ticket?.state === 'PAID' && <p>{credits(ticket.due)} birr was paid on {ticket.paidOn}. Don’t pay it again.</p>}
        {ticket?.state === 'CANCELLED' && <p>The stake of {credits(ticket.staked)} is back in your account. The customer gets it back in cash, once.</p>}
        {ticket?.state === 'RUNNING' && <p>Scan it again after the race.</p>}
      </div>
      {ticket && (
        <div className="answer-body">
          <p>Race {ticket.raceNumber}, {ticket.starts}. Ticket <span className="code">{groupCode(ticket.code)}</span></p>
          <ul className="bet-list">
            {ticket.bets.map((bet) => (
              <li key={bet.id}>
                <span className="bet-pick">
                  <span className="bet-type">{BET_TYPE[bet.type]}</span>
                  <span className="winner"><Trap n={bet.first} small /> {bet.firstName}</span>
                  {bet.second !== null && <span className="winner"><Trap n={bet.second} small /> {bet.secondName}</span>}
                </span>
                <span>{credits(bet.stake)} at {decimal(bet.odds)}</span>
                <strong>
                  {bet.status === 'OPEN' ? `Can win ${credits(payout(bet.stake, bet.odds))}` : bet.status === 'LOST' ? 'Lost'
                    : `${bet.status === 'WON' ? 'Won' : 'Refund'} ${credits(bet.paid)}`}
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="answer-buttons">
        {owed && (
          <button type="button" className="button" disabled={busy} onClick={() => onPay(ticket)}>
            {busy ? 'One moment…' : 'Cash given'}
          </button>
        )}
        <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>Close</button>
      </div>
    </dialog>
  );
}
