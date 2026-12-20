// Text messages, sent through smshub.et. Used only for the code that new players get.
// SMS Hub's rules forbid betting sites, sign-in codes included. Set SMSHUB_KEY only once they have agreed in writing.
// To use another company, change sendSms.

export class SmsError extends Error {}
export type Send = (phone: string, text: string) => Promise<void>;

/** Without a key, new players join without a phone number. */
export const smsIsOn = () => Boolean(process.env.SMSHUB_KEY);

/** One spelling for each Ethiopian mobile number, such as 0911234567. Null if it isn't one. */
export function readPhone(text: string) {
  const match = /^(?:\+?251|0)([79]\d{8})$/.exec(text.replace(/[\s()-]/g, ''));
  return match ? `0${match[1]}` : null;
}

export const sendSms: Send = async (phone, text) => {
  let answer: { status?: string; error_type?: string; message?: string };
  try {
    const response = await fetch('https://api.smshub.et/api/sms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.SMSHUB_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ msisdn: phone, text }),
      signal: AbortSignal.timeout(15_000),
    });
    answer = await response.json();
  } catch (error) {
    answer = { message: String(error) };
  }
  if (answer.status === 'success') return;
  if (answer.error_type === 'invalid_msisdn' || answer.error_type === 'fake_number') {
    throw new SmsError('That phone number does not work. Check it and try again.');
  }
  console.error('A text message was not sent:', answer.error_type, answer.message);
  throw new SmsError('We could not send the code. Wait a minute and try again.');
};
