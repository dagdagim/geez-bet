import assert from 'node:assert/strict';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { makeCertificate } from '../lib/certificate.ts';

test('the certificate for phones is sound and names every address', async () => {
  const { key, cert } = makeCertificate(['192.168.1.20', '10.0.0.200']);
  const read = new X509Certificate(cert);
  assert.ok(read.verify(read.publicKey));
  assert.ok(read.checkPrivateKey(createPrivateKey(key)));
  for (const address of ['192.168.1.20', '10.0.0.200']) assert.equal(read.checkIP(address), address);
  assert.equal(read.checkIP('192.168.1.21'), undefined);
  assert.ok(Date.parse(read.validFrom) < Date.now() && Date.parse(read.validTo) > Date.now() + 300 * 86_400_000);

  // A browser that trusts it gets through.
  const server = https.createServer({ key, cert }, (_, res) => res.end('hello'));
  await new Promise<void>((done) => server.listen(0, done));
  const text = await new Promise<string>((done, fail) => {
    https.get({ host: 'localhost', port: (server.address() as AddressInfo).port, ca: cert }, (res) => {
      res.setEncoding('utf8').on('data', done);
    }).on('error', fail);
  });
  server.close();
  assert.equal(text, 'hello');
});
