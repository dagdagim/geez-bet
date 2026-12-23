const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const credits = (cents: number) => money.format(cents / 100);
export const signed = (cents: number) => `${cents < 0 ? '−' : ''}${credits(Math.abs(cents))}`;
export const decimal = (hundredths: number) => (hundredths / 100).toFixed(2);

/** Reads a stake typed by a person. Returns cents, or null if it is not an amount. */
export function parseStake(text: string) {
  return /^\d{1,6}(\.\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text) * 100) : null;
}

export const ROLE = { player: 'Player', admin: 'Admin' };
export const METHOD = { telebirr: 'Telebirr', cbe: 'CBE' };
export const TICKET_STATE = {
  WON: 'To pay', REFUND: 'To refund', LOST: 'Lost', PAID: 'Paid', CANCELLED: 'Cancelled', RUNNING: 'Open',
};
export const BET_TYPE = {
  WIN: 'Win', PLACE: 'Place', SHOW: 'Show', QUINELLA: 'Quinella', EXACTA: 'Exacta', TRIFECTA: 'Trifecta',
};

export function raceTime(ms: number) {
  const day = new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${day}, ${new Date(ms).toISOString().slice(11, 16)} UTC`;
}

// For tickets and the admin pages, so only for use on the server. The server's own zone unless TIME_ZONE is set.
const zone = () => process.env.TIME_ZONE || undefined;

export function localTime(ms: number) {
  return new Date(ms).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone(),
  });
}

/** How far local time is ahead of UTC at a moment, in ms. */
export function zoneOffset(ms: number) {
  const second = Math.floor(ms / 1000) * 1000;
  return Date.parse(`${new Date(second).toLocaleString('sv-SE', { timeZone: zone() }).replace(' ', 'T')}Z`) - second;
}

export function startOfDay(ms: number) {
  const day = Math.floor((ms + zoneOffset(ms)) / 86_400_000) * 86_400_000;
  return day - zoneOffset(day - zoneOffset(ms)); // the offset at midnight, as clocks may have changed since
}

/** Whole years and months between a birthday and a moment. */
export function ageAt(born: number, at: number) {
  const a = new Date(born), b = new Date(at);
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - Number(b.getUTCDate() < a.getUTCDate());
  return { years: Math.floor(months / 12), months: months % 12 };
}

/** Such as “3 yrs 4 mo”, for a dog on the racecard. */
export function age(born: number, at: number) {
  const { years, months } = ageAt(born, at);
  return `${years} ${years === 1 ? 'yr' : 'yrs'}${months ? ` ${months} mo` : ''}`;
}
