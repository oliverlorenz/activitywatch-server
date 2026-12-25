import { lookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { z } from 'zod';
import { isAllowedRedirectUri } from './redirect-uri.js';

/**
 * Client ID Metadata Documents: the client_id is an https URL that describes the
 * client. Fetching a caller-supplied URL is an SSRF risk, hence the address checks,
 * no redirects, a size limit and a timeout.
 */
const MAX_BYTES = 16 * 1024;
const TIMEOUT_MS = 5000;

const privateAddresses = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  privateAddresses.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  privateAddresses.addSubnet(network, prefix, 'ipv6');
}

export function isPrivateAddress(address: string): boolean {
  return privateAddresses.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

/** Checks the address actually connected to, which also defeats DNS rebinding. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    const first = error === null ? addresses.at(0) : undefined;
    if (first === undefined) {
      callback(error ?? new Error(`No address for ${hostname}`), '', 0);
    } else if (addresses.some((entry) => isPrivateAddress(entry.address))) {
      callback(new Error(`Refusing to connect to a private address: ${hostname}`), '', 0);
    } else if (options.all === true) {
      callback(null, addresses);
    } else {
      callback(null, first.address, first.family);
    }
  });
};

async function download(url: URL): Promise<string> {
  return await new Promise((resolve, reject) => {
    const req = request(
      url,
      { lookup: publicLookup, signal: AbortSignal.timeout(TIMEOUT_MS) },
      (res) => {
        if (res.statusCode !== 200) {
          res.destroy();
          reject(new Error(`Client metadata request failed: ${String(res.statusCode)}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          body += chunk;
          if (body.length > MAX_BYTES) res.destroy(new Error('Client metadata is too large'));
        });
        res.on('end', () => resolve(body));
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

export type ClientRegistration = { redirectUris: string[]; clientName: string };
export type ClientMetadataFetcher = (clientId: string) => Promise<ClientRegistration>;

const documentSchema = z.object({
  client_id: z.string(),
  client_name: z.string().min(1),
  redirect_uris: z.array(z.string().refine(isAllowedRedirectUri)).min(1),
});

export function parseClientMetadata(clientId: string, body: string): ClientRegistration {
  const document = documentSchema.parse(JSON.parse(body));
  if (document.client_id !== clientId) {
    throw new Error('client_id in the metadata document does not match its URL');
  }
  return { redirectUris: document.redirect_uris, clientName: document.client_name };
}

export const fetchClientMetadata: ClientMetadataFetcher = async (clientId) => {
  const url = new URL(clientId);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.pathname === '/' || isIP(host) !== 0) {
    throw new Error('client_id must be an https URL with a host name and a path');
  }
  return parseClientMetadata(clientId, await download(url));
};
