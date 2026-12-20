const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const credits = (cents: number) => money.format(cents / 100);
export const signed = (cents: number) => `${cents < 0 ? '−' : ''}${credits(Math.abs(cents))}`;
export const decimal = (hundredths: number) => (hundredths / 100).toFixed(2);

/** Reads a stake typed by a person. Returns cents, or null if it is not an amount. */
export function parseStake(text: string) {
  return /^\d{1,6}(\.\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text) * 100) : null;
}

export const CONDITION = { FAST: 'Fast', NORMAL: 'Normal', WET: 'Wet', HEAVY: 'Heavy' };
export const ROLE = { player: 'Player', admin: 'Admin' };
export const METHOD = { telebirr: 'Telebirr', cbe: 'CBE' };
export const TICKET_STATE = {
  WON: 'To pay', REFUND: 'To refund', LOST: 'Lost', PAID: 'Paid', CANCELLED: 'Cancelled', RUNNING: 'Open',
};
export const BET_TYPE = { WIN: 'Win', PLACE: 'Place', QUINELLA: 'Quinella', EXACTA: 'Exacta' };

export function raceTime(ms: number) {
  const day = new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${day}, ${new Date(ms).toISOString().slice(11, 16)} UTC`;
}

/** In the server's own time zone, for tickets and the admin pages. Only use it on the server. */
export function localTime(ms: number) {
  return new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
