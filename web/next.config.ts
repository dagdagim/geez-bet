import { networkInterfaces } from 'node:os';
import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Room for a 5 MB screenshot of a payment. See MAX_SCREENSHOT in lib/deposits.ts.
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  // `npm run dev` only answers this computer, unless told otherwise. This lets phones on the same Wi-Fi use it too.
  allowedDevOrigins: Object.values(networkInterfaces()).flatMap((list) => list ?? []).filter((a) => a.family === 'IPv4').map((a) => a.address),
  turbopack: { root: path.resolve(import.meta.dirname) },
};

export default nextConfig;
