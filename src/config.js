// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two readings of a plug (`poll_interval` options).
export const POLL_INTERVALS = [10, 30, 60, 120, 300];

// The HNAP web server of the plugs listens on the HTTP port.
export const DEFAULT_PORT = 80;

export const DEFAULT_CONFIG = {
  hosts: '',
  poll_interval: '30',
  language: 'fr',
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
// A host name of the LAN (`dsp-w215.local`, `plug.lan`).
const HOST_NAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)*$/i;
const MAX_HOSTS = 32;
const MAX_PINS = 32;

/**
 * One address of the list: an IPv4 address or a host name, with an optional
 * `:port` (80 by default).
 * @returns {{ host: string, port: number } | null}
 */
export function parseHost(raw) {
  const entry = String(raw ?? '')
    .trim()
    // Forgive a pasted URL: http://192.168.1.20/HNAP1/ -> 192.168.1.20
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  if (!entry) {
    return null;
  }
  const [name, portText, ...rest] = entry.split(':');
  if (rest.length > 0) {
    return null;
  }
  let port = DEFAULT_PORT;
  if (portText !== undefined) {
    if (!/^\d{1,5}$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) {
      return null;
    }
    port = Number(portText);
  }
  const match = name.match(IPV4);
  if (match) {
    if (!match.slice(1).every((part) => Number(part) <= 255)) {
      return null;
    }
    // Leading zeros would make another string for the same address.
    return { host: match.slice(1).map(Number).join('.'), port };
  }
  if (HOST_NAME.test(name) && !/^\d+$/.test(name.replace(/\./g, ''))) {
    return { host: name.toLowerCase(), port };
  }
  return null;
}

/** `host` or `host:port` when the port is not the default one. */
export function addressOf({ host, port }) {
  return port === DEFAULT_PORT ? host : `${host}:${port}`;
}

/**
 * Parse the manual address list (commas, semicolons, spaces or new lines).
 * @returns {{ hosts: Array<{ host: string, port: number }>, invalid: string[] }}
 */
export function parseHosts(raw) {
  const hosts = [];
  const invalid = [];
  const entries = typeof raw === 'string' ? raw.split(/[\s,;]+/) : [];
  for (const entry of entries) {
    if (!entry.trim()) {
      continue;
    }
    const parsed = parseHost(entry);
    if (parsed === null) {
      invalid.push(entry.trim().slice(0, 64));
    } else if (
      !hosts.some((known) => known.host === parsed.host && known.port === parsed.port) &&
      hosts.length < MAX_HOSTS
    ) {
      hosts.push(parsed);
    }
  }
  return { hosts, invalid };
}

/**
 * The PIN codes (printed under each plug), separated by commas, spaces or
 * semicolons. A PIN is the password of the plug's `admin` account: it is
 * kept as typed (no case change), duplicates dropped.
 * @returns {string[]}
 */
export function parsePins(raw) {
  const pins = [];
  const entries = typeof raw === 'string' ? raw.split(/[\s,;]+/) : [];
  for (const entry of entries) {
    const pin = entry.trim();
    if (pin && pin.length <= 64 && !pins.includes(pin) && pins.length < MAX_PINS) {
      pins.push(pin);
    }
  }
  return pins;
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { hosts, invalid } = parseHosts(
    typeof source.hosts === 'string' ? source.hosts : DEFAULT_CONFIG.hosts,
  );
  const interval = Number(source.poll_interval ?? DEFAULT_CONFIG.poll_interval);
  return {
    hosts,
    invalidHosts: invalid,
    pins: parsePins(source.pins),
    pollSeconds: POLL_INTERVALS.includes(interval)
      ? interval
      : Number(DEFAULT_CONFIG.poll_interval),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
