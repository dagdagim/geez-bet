import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createSession, createUser, getUser, sessionUserId, verifyUser } from '../lib/accounts.ts';
import {
  adjustBalance, AdminError, getPlayer, listAllBets, listPlayers, newPassword, overview, raceBook, readLog, saveDog,
  setBlocked, setHouse, setPaused, setRole, setRules, voidBet, voidRace,
} from '../lib/admin.ts';
import { BetError, getRace, listBets, settleBets } from '../lib/betting.ts';
import { openDatabase } from '../lib/db.ts';
import { newDog } from '../lib/racing.ts';
import { buildRoom } from '../lib/room.ts';
import { placeBet, testDatabase } from './helpers.ts';
import { lastFinished, nextRules, raceIdAt, scheduleOf } from '../lib/schedule.ts';

const RACE = 20_000_000;
const win = (first: number) => ({ type: 'WIN', first, second: null }) as const;

async function setup() {
  const db = testDatabase();
  const times = scheduleOf(db, RACE);
  const now = times.opensAt + 1000;
  const id = (await createUser(db, 'Player', 'correct horse', now))!;
  const admin = { id: (await createUser(db, 'Boss', 'correct horse', now))!, name: 'Boss' };
  return { db, times, now, id, admin, balance: () => getUser(db, id)!.balance };
}

test('the schedule runs in order and lines up with race ids', async () => {
  const { db, times: s } = await setup();
  assert.ok(s.opensAt < s.closesAt && s.closesAt < s.startsAt && s.startsAt < s.settlesAt && s.settlesAt < s.endsAt);
  assert.equal(raceIdAt(db, s.opensAt), RACE);
  assert.equal(raceIdAt(db, s.endsAt), RACE + 1);
  assert.equal(lastFinished(db, s.settlesAt - 1), RACE - 1);
  assert.equal(lastFinished(db, s.settlesAt), RACE);
});

test('new timings start with the next race and leave earlier races alone', async () => {
  const { db, times, now, admin } = await setup();
  const before = [getRace(db, RACE - 5), getRace(db, RACE)];
  const margins = { win: 30, place: 30, quinella: 30, exacta: 30 };
  setRules(db, admin, now, { betting: 30_000, results: 20_000, margins });
  setRules(db, admin, now + 1, { betting: 120_000, results: 10_000, margins }); // a second thought
  assert.deepEqual(scheduleOf(db, RACE), times);
  assert.deepEqual([getRace(db, RACE - 5), getRace(db, RACE)], before);
  const next = scheduleOf(db, RACE + 1);
  assert.equal(next.opensAt, times.endsAt);
  assert.equal(next.closesAt - next.opensAt, 120_000);
  assert.equal(next.endsAt - next.settlesAt, 10_000);
  for (const at of [next.opensAt, next.endsAt - 1]) assert.equal(raceIdAt(db, at), RACE + 1);
  assert.equal(raceIdAt(db, next.endsAt), RACE + 2);
  const race = getRace(db, RACE + 1);
  const favourite = race.runners.reduce((a, b) => (a.chance > b.chance ? a : b));
  assert.ok((favourite.chance * favourite.win) / 100 <= 1 / 1.3);
  assert.throws(() => setRules(db, admin, now, { betting: 1000, results: 10_000, margins }), AdminError);
  assert.throws(() => setRules(db, admin, now, { betting: NaN, results: 10_000, margins }), AdminError);
});

test('pausing lets the current race finish, and no race number is used twice', async () => {
  const { db, times, now, admin, id } = await setup();
  placeBet(db, id, RACE, win(1), 1000, now);
  setPaused(db, admin, now, true);
  assert.equal(raceIdAt(db, times.endsAt - 1), RACE);
  assert.equal(raceIdAt(db, times.endsAt), null);
  assert.equal(buildRoom(db, null, times.endsAt + 5000), null);
  assert.equal(lastFinished(db, times.endsAt + 5000), RACE);
  assert.equal(scheduleOf(db, RACE + 1).settlesAt, Infinity);
  settleBets(db, times.endsAt + 5000);
  assert.notEqual(listBets(db, id)[0].status, 'OPEN');

  const later = times.endsAt + 7_654_321;
  setPaused(db, admin, later, false);
  assert.equal(raceIdAt(db, later), RACE + 1);
  assert.equal(scheduleOf(db, RACE + 1).opensAt, later);
  // Changing your mind before the pause begins changes nothing.
  setPaused(db, admin, later + 10, true);
  setPaused(db, admin, later + 20, false);
  assert.equal(raceIdAt(db, scheduleOf(db, RACE + 1).endsAt), RACE + 2);
});

test('a void race returns every stake, takes no more bets and shows no result', async () => {
  const { db, times, now, admin, id, balance } = await setup();
  const start = balance();
  placeBet(db, id, RACE, win(1), 1000, now);
  placeBet(db, id, RACE, win(2), 2000, now);
  voidRace(db, admin, times.startsAt, RACE);
  assert.equal(balance(), start);
  assert.ok(listBets(db, id).every((bet) => bet.status === 'VOID' && bet.paid === bet.stake));
  assert.throws(() => placeBet(db, id, RACE, win(1), 1000, now), BetError);
  settleBets(db, times.endsAt);
  assert.equal(balance(), start);
  const room = buildRoom(db, null, times.settlesAt)!;
  assert.ok(room.void && room.result === null);
  assert.throws(() => voidRace(db, admin, times.startsAt, RACE), /already void/);
  assert.throws(() => voidRace(db, admin, times.settlesAt, RACE), AdminError);
  assert.throws(() => voidRace(db, admin, now, RACE + 1), AdminError);
});

test('one bet can be refunded, but not once it has been paid', async () => {
  const { db, times, now, admin, id, balance } = await setup();
  const start = balance();
  placeBet(db, id, RACE, win(1), 1000, now);
  voidBet(db, admin, now, listBets(db, id)[0].id);
  assert.equal(balance(), start);
  placeBet(db, id, RACE, win(1), 1000, now);
  assert.throws(() => voidBet(db, admin, times.settlesAt, listBets(db, id)[0].id), AdminError);
});

test('switches, limits and starting balance take effect at once', async () => {
  const { db, now, admin, id } = await setup();
  setHouse(db, admin, now, { betting: false });
  assert.throws(() => placeBet(db, id, RACE, win(1), 1000, now), /switched off/);
  setHouse(db, admin, now, { betting: true, minStake: 2000, maxStake: 3000, startBalance: 777, cbe: '10002000300' });
  assert.match(readLog(db, 1)[0].action, /smallest stake to 20\.00, largest stake to 30\.00/);
  for (const bad of [{ minStake: 5000 }, { minStake: 0 }, { maxStake: NaN }, { telebirr: '09-pay-me' }, { startBalance: -1 }, {}]) {
    assert.throws(() => setHouse(db, admin, now, bad), AdminError);
  }
  assert.throws(() => placeBet(db, id, RACE, win(1), 1999, now), BetError);
  assert.throws(() => placeBet(db, id, RACE, win(1), 3001, now), BetError);
  placeBet(db, id, RACE, win(1), 2000, now);
  const other = (await createUser(db, 'Later', 'correct horse', now))!;
  assert.equal(getUser(db, other)!.balance, 777);
});

test('dogs can be added, renamed and rested without touching the race on now', async () => {
  const { db, now, admin } = await setup();
  const before = getRace(db, RACE);
  saveDog(db, admin, now, null, newDog('Brand New'));
  saveDog(db, admin, now, 'Copper Lane', { ...newDog('Copper Road'), speed: 100 });
  assert.deepEqual(getRace(db, RACE), before);
  assert.equal(nextRules(db).rules.dogs.length, 37);
  assert.throws(() => saveDog(db, admin, now, null, newDog('brand new')), /already/);
  assert.throws(() => saveDog(db, admin, now, 'Copper Lane', newDog('X Y')), /no longer/);
  assert.throws(() => saveDog(db, admin, now, null, newDog('<b>')), AdminError);
  assert.throws(() => saveDog(db, admin, now, null, { ...newDog('Too Fast'), speed: 101 }), AdminError);
  const { dogs } = nextRules(db).rules;
  for (const dog of dogs.slice(6)) saveDog(db, admin, now, dog.name, { ...dog, active: false });
  assert.throws(() => saveDog(db, admin, now, dogs[0].name, { ...dogs[0], active: false }), /At least 6/);
  const racing = new Set(dogs.slice(0, 6).map((dog) => dog.name));
  for (let i = 1; i < 40; i++) assert.deepEqual(new Set(getRace(db, RACE + i).runners.map((r) => r.name)), racing);
});

test('players can be paid, blocked, promoted and given a new password', async () => {
  const { db, now, admin, id, balance } = await setup();
  const start = balance();
  adjustBalance(db, admin, now, id, 5000, 'prize');
  adjustBalance(db, admin, now, id, -2000, '');
  assert.equal(balance(), start + 3000);
  assert.throws(() => adjustBalance(db, admin, now, id, -start * 2, ''), AdminError);
  assert.throws(() => adjustBalance(db, admin, now, 999, 100, ''), AdminError);

  const token = createSession(db, id, now);
  setBlocked(db, admin, now, id, true);
  assert.equal(sessionUserId(db, token, now), null);
  assert.equal(getUser(db, id), null);
  assert.deepEqual(await verifyUser(db, 'Player', 'correct horse', now), { error: 'blocked' });
  setBlocked(db, admin, now, id, false);
  const password = await newPassword(db, admin, now, id);
  assert.deepEqual(await verifyUser(db, 'Player', 'correct horse', now), { error: 'wrong' });
  assert.deepEqual(await verifyUser(db, 'Player', password, now), { id });
  setRole(db, admin, now, id, 'admin');
  assert.equal(getUser(db, id)!.role, 'admin');
  for (const own of [() => setBlocked(db, admin, now, admin.id, true), () => setRole(db, admin, now, admin.id, 'player')]) {
    assert.throws(own, AdminError);
  }
  const log = readLog(db, 1);
  assert.match(log.at(-1)!.action, /Gave 50\.00 credits to Player\. Reason: prize/);
  assert.ok(!JSON.stringify(log).includes(password));
});

test('the figures add up, and the race book does not give the result away', async () => {
  const { db, times, now, admin, id } = await setup();
  const { order, seed } = { ...getRace(db, RACE), ...getRace(db, RACE).result };
  placeBet(db, id, RACE, win(order[0]), 1000, now);
  placeBet(db, id, RACE, win(order[1]), 3000, now);
  const book = raceBook(db, now)!;
  assert.equal(book.staked, 4000);
  assert.equal(book.runners[order[1] - 1].win.staked, 3000);
  const sent = JSON.stringify(book);
  assert.ok(!sent.includes(seed) && !/order|result|chance/.test(sent));
  assert.equal(overview(db, now).open.staked, 4000);
  const done = overview(db, times.settlesAt);
  const paid = listAllBets(db, times.settlesAt, { status: 'WON' }, 1)[0].paid;
  assert.deepEqual(done.all, { bets: 2, staked: 4000, paid });
  assert.equal(done.open.bets, 0);
  assert.equal(getPlayer(db, times.settlesAt, id)!.money.paid, paid);
  assert.deepEqual(listPlayers(db, now, 'PLAY', 1).map((p) => p.name), ['Player']);
  assert.equal(listPlayers(db, now, '%', 1).length, 0);
  assert.equal(listAllBets(db, now, { userId: admin.id }, 1).length, 0);
});

test('a database from before the admin pages is upgraded with nothing lost', () => {
  const file = path.join(tmpdir(), `greyhouse-upgrade-${process.pid}.db`);
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL,
      balance INTEGER NOT NULL CHECK (balance >= 0), created_at INTEGER NOT NULL);
    CREATE TABLE races (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE bets (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      race_id INTEGER NOT NULL REFERENCES races(id), type TEXT NOT NULL, first INTEGER NOT NULL, second INTEGER,
      stake INTEGER NOT NULL, odds INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN', paid INTEGER NOT NULL DEFAULT 0,
      placed_at INTEGER NOT NULL);
    CREATE INDEX bets_user ON bets (user_id, id);
    CREATE INDEX bets_open ON bets (user_id, race_id) WHERE status = 'OPEN';
    INSERT INTO settings VALUES ('race_secret', 'old secret');
    INSERT INTO users VALUES (4, 'Early', 'x:y', 96150, 5);
    INSERT INTO races VALUES (9, '{"id":9}');
    INSERT INTO bets VALUES (7, 4, 9, 'EXACTA', 2, 3, 500, 1200, 'WON', 6000, 55);
  `);
  old.close();
  for (let i = 0; i < 2; i++) {
    const db = openDatabase(file);
    assert.deepEqual(getUser(db, 4), { id: 4, name: 'Early', balance: 96150, role: 'player' });
    const bet = db.prepare('SELECT * FROM bets').get()!;
    assert.deepEqual({ ...bet }, {
      id: 7, user_id: 4, race_id: 9, type: 'EXACTA', first: 2, second: 3, stake: 500, odds: 1200, status: 'WON', paid: 6000,
      placed_at: 55, ticket_id: null,
    });
    assert.equal(db.prepare("SELECT value FROM settings WHERE key = 'race_secret'").get()!.value, 'old secret');
    assert.equal(raceIdAt(db, 90_000 * 50), 50);
    db.close();
  }
  for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
});
