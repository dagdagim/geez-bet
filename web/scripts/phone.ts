// npm run phone [-- port]
// Runs the site like `npm run dev`, and also over HTTPS for phones on the same Wi-Fi. Browsers only allow the live
// camera over HTTPS. For trying things out: a real website has a real certificate and doesn't need this.
import { spawn } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { makeCertificate } from '../lib/certificate.ts';

const port = Number(process.argv[2] ?? 3000);
const securePort = Number(process.env.CAMERA_PORT ?? 3443);
const web = path.resolve(import.meta.dirname, '..');
const addresses = Object.entries(networkInterfaces())
  .flatMap(([name, list]) => (name.startsWith('vEthernet') ? [] : list ?? [])) // those are inside this computer
  .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address);

/** The same certificate as last time if it still fits, so that the phone doesn't warn again. */
function certificate(): { key: string; cert: string } {
  const file = path.join(web, 'data', 'phone-certificate.json');
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    const cert = new X509Certificate(saved.cert);
    if (Date.parse(cert.validTo) > Date.now() + 86_400_000 && addresses.every((a) => cert.checkIP(a))) return saved;
  } catch {} // none yet
  const made = makeCertificate(addresses);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(made), { mode: 0o600 });
  return made;
}

const forward = (req: http.IncomingMessage) => http.request({
  host: 'localhost', port, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https' },
});

const secure = https.createServer(certificate(), (req, res) => {
  const site = forward(req);
  site.on('response', (reply) => {
    res.writeHead(reply.statusCode!, reply.headers);
    reply.on('error', () => res.destroy());
    reply.pipe(res);
  });
  site.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end('The site is still starting. Try again.')));
  res.on('close', () => site.destroy());
  req.pipe(site);
});

// The connection that `next dev` uses to refresh pages
secure.on('upgrade', (req, phone, head) => {
  const site = forward(req);
  phone.on('error', () => site.destroy());
  site.on('error', () => phone.destroy());
  site.on('response', () => phone.destroy()); // refused
  site.on('upgrade', (reply, socket, first) => {
    const headers = reply.rawHeaders.flatMap((name, i, all) => (i % 2 ? [] : [`${name}: ${all[i + 1]}`]));
    phone.write(`HTTP/1.1 101 Switching Protocols\r\n${headers.join('\r\n')}\r\n\r\n`);
    phone.write(first);
    socket.write(head);
    socket.on('error', () => phone.destroy());
    socket.on('close', () => phone.destroy());
    phone.on('close', () => socket.destroy());
    socket.pipe(phone).pipe(socket);
  });
  site.end();
});

secure.on('error', (error) => {
  console.error(`The address for phones could not be opened on port ${securePort}: ${error.message}`);
  process.exit(1);
});
secure.listen(securePort, () => {
  console.log(`For the phone's camera: ${addresses.map((a) => `https://${a}:${securePort}/scan`).join('  or  ')}`);
  const next = spawn(process.execPath, [path.join(web, 'node_modules/next/dist/bin/next'), 'dev', '-p', String(port)], {
    cwd: web, stdio: 'inherit', env: { ...process.env, CAMERA_PORT: String(securePort) },
  });
  next.on('exit', (code) => process.exit(code ?? 1));
  process.on('exit', () => next.kill());
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit());
});
