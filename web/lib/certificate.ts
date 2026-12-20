// A certificate this computer signs for itself, so that phones on the same Wi-Fi can open the site over HTTPS.
// Browsers warn about it once, but then allow the live camera.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const size = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const list = (...parts: Buffer[]) => der(0x30, ...parts);
const hex = (text: string) => Buffer.from(text, 'hex');
const time = (at: number) => der(0x17, Buffer.from(new Date(at).toISOString().slice(2, 19).replace(/[-:T]/g, '') + 'Z'));

// Object identifiers
const ECDSA_SHA256 = hex('06082a8648ce3d040302');
const COMMON_NAME = hex('0603550403');
const ALT_NAME = hex('0603551d11');
const KEY_USE = hex('0603551d25');
const SERVER = hex('06082b06010505070301');

/** Makes a key and a certificate for localhost and these IPv4 addresses, both as PEM. */
export function makeCertificate(addresses: string[], days = 365, now = Date.now()) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const name = list(der(0x31, list(COMMON_NAME, der(0x0c, Buffer.from('GreyHouse on this Wi-Fi')))));
  const names = list(
    der(0x82, Buffer.from('localhost')),
    ...addresses.map((address) => der(0x87, Buffer.from(address.split('.').map(Number)))),
  );
  const algorithm = list(ECDSA_SHA256);
  const details = list(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, Buffer.concat([Buffer.from([1]), randomBytes(15)])), // serial number
    algorithm,
    name, // signed by
    list(time(now - 86_400_000), time(now + days * 86_400_000)),
    name, // belongs to
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, list(list(ALT_NAME, der(0x04, names)), list(KEY_USE, der(0x04, list(SERVER))))),
  );
  const signature = der(0x03, Buffer.from([0]), sign('sha256', details, privateKey));
  const body = list(details, algorithm, signature).toString('base64').replace(/.{64}(?=.)/g, '$&\n');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    cert: `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`,
  };
}
