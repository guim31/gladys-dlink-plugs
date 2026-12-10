// -----------------------------------------------------------------------------
// Where to look for D-Link plugs: the mDNS announcements the Gladys core
// captures for the integration, the addresses typed in the configuration, and
// the addresses already known.
//
// The integration container sits on a bridge network: mDNS never reaches it.
// The core browses `_dhnap._tcp` (manifest `network_discovery`) and relays
// the raw records; the TXT record of an HNAP device carries `mac`,
// `model_number` and `mydlink=true` (what ioBroker.mydlink reads).
// -----------------------------------------------------------------------------

import { parseMdnsTxt } from '@gladysassistant/integration-sdk';
import { DEFAULT_PORT } from './config.js';

export const SCAN_TIMEOUT_SECONDS = 5;
export const MDNS_SERVICE = '_dhnap._tcp';

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** `00:00:5e:00:53:01` -> `00005e005301`; null when not a MAC. */
export function normalizeMac(raw) {
  const hex = String(raw ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');
  return hex.length === 12 && hex !== '000000000000' ? hex : null;
}

/**
 * Devices announced on the network: `[{ host, port, mac, model }]`.
 * @param {Array} services raw mDNS results `[{ name, host, addresses, port, txt }]`
 */
export function parseMdnsServices(services) {
  const found = new Map();
  for (const service of Array.isArray(services) ? services : []) {
    if (!service || typeof service !== 'object') {
      continue;
    }
    if (
      !String(service.name ?? '')
        .toLowerCase()
        .includes(`.${MDNS_SERVICE}`)
    ) {
      continue;
    }
    const txt = parseMdnsTxt(Array.isArray(service.txt) ? service.txt : []);
    const lower = Object.fromEntries(
      Object.entries(txt).map(([key, value]) => [key.toLowerCase(), value]),
    );
    const host = (Array.isArray(service.addresses) ? service.addresses : []).find(
      (entry) => typeof entry === 'string' && IPV4.test(entry),
    );
    if (!host) {
      continue;
    }
    const port =
      Number.isInteger(service.port) && service.port > 0 && service.port < 65536
        ? service.port
        : DEFAULT_PORT;
    const model = typeof lower.model_number === 'string' ? lower.model_number : null;
    if (model && !/^DSP-/i.test(model)) {
      // Another mydlink device (motion or water sensor, siren, camera).
      continue;
    }
    found.set(`${host}:${port}`, { host, port, mac: normalizeMac(lower.mac), model });
  }
  return [...found.values()];
}

/**
 * Run `task` on every item, `limit` at a time; resolves with the results in
 * order (`{ value }` or `{ error }`).
 */
export async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = { value: await task(items[index]) };
      } catch (error) {
        results[index] = { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
