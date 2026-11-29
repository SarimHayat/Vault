import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { validateMediaUrl } from './security.ts';

export class SafeFetchError extends Error {
  status: number;
  constructor(message: string, status = 404) {
    super(message);
    this.name = 'SafeFetchError';
    this.status = status;
  }
}

function isPrivateIPv4(ip: string): boolean {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return (
    a === 0 || // "this" network
    a === 10 || // private
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0 && p[2] === 0) || // IETF protocol assignments
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast + reserved
  );
}

export function isPrivateAddress(raw: string): boolean {
  const ip = raw.replace(/^\[|\]$/g, '').toLowerCase().split('%')[0];
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (!net.isIPv6(ip)) return true; // unknown format: block

  if (ip === '::' || ip === '::1') return true;

  // IPv4-mapped (::ffff:a.b.c.d or ::ffff:xxxx:xxxx)
  const mappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedDotted) return isPrivateIPv4(mappedDotted[1]);
  const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    return isPrivateIPv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }

  const first = parseInt(ip.split(':')[0] || '0', 16);
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/**
 * DNS lookup used by the socket itself. The address we validate is the exact
 * address the connection is made to, so a hostname that resolves to a public IP
 * on one lookup and 127.0.0.1 on the next (DNS rebinding) can't slip through.
 */
const safeLookup = ((hostname: string, options: any, callback: any) => {
  const opts = typeof options === 'function' ? {} : options || {};
  const cb = typeof options === 'function' ? options : callback;

  dns.lookup(
    hostname,
    { ...opts, all: true },
    (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => {
    if (err) return cb(err);
    const list = addresses;
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) {
      return cb(new SafeFetchError('Blocked: address is not publicly routable.', 404));
    }
    if (opts.all) return cb(null, list);
    return cb(null, list[0].address, list[0].family);
  });
}) as net.LookupFunction;

interface SafeImageOptions {
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
  headers?: Record<string, string>;
}

export interface SafeImage {
  contentType: string;
  body: Buffer;
}

function requestOnce(url: URL, opts: SafeImageOptions): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.get(
      url,
      { lookup: safeLookup, headers: opts.headers, timeout: opts.timeoutMs },
      resolve
    );
    req.on('timeout', () => req.destroy(new SafeFetchError('Upstream timed out.', 404)));
    req.on('error', reject);
  });
}

/**
 * Fetches an image with SSRF protection on every hop, a hard byte cap enforced
 * while streaming, and an image/* content-type requirement.
 */
export async function fetchImageSafely(rawUrl: string, opts: SafeImageOptions): Promise<SafeImage> {
  let current = await validateMediaUrl(rawUrl);

  for (let hop = 0; hop <= opts.maxRedirects; hop++) {
    if (current.protocol !== 'http:' && current.protocol !== 'https:') {
      throw new SafeFetchError('Unsupported protocol.', 404);
    }
    const host = current.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && isPrivateAddress(host)) {
      throw new SafeFetchError('Blocked: address is not publicly routable.', 404);
    }

    const res = await requestOnce(current, opts);
    const status = res.statusCode ?? 0;

    if (status >= 300 && status < 400) {
      const location = res.headers.location;
      res.resume();
      if (!location) throw new SafeFetchError('Redirect without location.', 404);
      current = await validateMediaUrl(new URL(location, current).toString());
      continue;
    }

    if (status < 200 || status >= 300) {
      res.resume();
      throw new SafeFetchError('Upstream error.', 404);
    }

    const contentType = String(res.headers['content-type'] || '');
    if (!contentType.startsWith('image/')) {
      res.destroy();
      throw new SafeFetchError('Not an image.', 415);
    }

    const declared = Number(res.headers['content-length'] || 0);
    if (declared > opts.maxBytes) {
      res.destroy();
      throw new SafeFetchError('Image too large.', 413);
    }

    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of res) {
      total += (chunk as Buffer).length;
      if (total > opts.maxBytes) {
        res.destroy();
        throw new SafeFetchError('Image too large.', 413);
      }
      chunks.push(chunk as Buffer);
    }
    return { contentType, body: Buffer.concat(chunks) };
  }

  throw new SafeFetchError('Too many redirects.', 404);
}
