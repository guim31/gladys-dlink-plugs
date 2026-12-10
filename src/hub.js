// -----------------------------------------------------------------------------
// The D-Link plug hub: finds the plugs (mDNS through the core, typed
// addresses, known addresses), finds the PIN code of each one among the codes
// of the configuration, publishes them, reads the plugs added in Gladys on its
// own clock, sends the commands, and watches whether each plug answers.
//
// Everything time-related goes through `now` and the `timers` switch, so the
// tests drive the hub without waiting.
// -----------------------------------------------------------------------------

import { createLogger, DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { addressOf } from './config.js';
import { buildDevice, DEVICE_TYPE, FEATURES, featureKeyOf, plugName, statesOf } from './devices.js';
import {
  mapLimit,
  MDNS_SERVICE,
  normalizeMac,
  parseMdnsServices,
  SCAN_TIMEOUT_SECONDS,
} from './discovery.js';
import { HnapClient } from './hnap/client.js';
import { ACTION_TEXT, ActionFailure, CONNECTION_TEXT, failureOf } from './texts.js';
import { TRIGGERS } from './triggers.js';

export const WIDGET_KEY = 'plugs_overview';

export const HUB_TIMINGS = {
  // The hub's clock: readings, reachability.
  tickMs: 5000,
  // Readings missed in a row before a plug is reported as not answering.
  offlineAfterFailures: 2,
  // While a plug is unreachable, look for a new address this often.
  rescanMs: 10 * 60 * 1000,
  // Until a search has succeeded, search again this often.
  retrySearchMs: 60 * 1000,
  // After a plug refuses a PIN code, wait this long before trying the next
  // one: one PIN per plug and per search, never a burst of wrong codes that
  // could make a plug lock its logins.
  pinRetryMs: 30 * 1000,
  // An unchanged state is published again this often (Gladys shows "no
  // recent value" past 48 hours).
  heartbeatMs: 6 * 60 * 60 * 1000,
};

const CONCURRENCY = 4;
const FALLBACK_ID = /^ip-/;

/** The local id of a plug known only by its address. */
export function addressId({ host, port }) {
  return `ip-${host.replace(/[^a-z0-9]/gi, '-')}-${port}`.toLowerCase();
}

export class PlugHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake)
   * @param {boolean} [options.timers] run the hub's clock (off in most tests)
   * @param {object} [options.timings] overrides of HUB_TIMINGS
   * @param {() => number} [options.now] clock
   * @param {object} [options.logger]
   * @param {number} [options.requestTimeoutMs] HNAP request timeout
   */
  constructor({ gladys, timers = true, timings = {}, now, logger, requestTimeoutMs }) {
    this.gladys = gladys;
    this.useTimers = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.log = logger ?? createLogger({ name: 'dlink' });
    this.requestTimeoutMs = requestTimeoutMs;
    this.config = null;
    /** @type {Map<string, object>} local id -> record */
    this.records = new Map();
    // Addresses no PIN code opens, skipped by the automatic searches until
    // the configuration changes (no PIN tried again and again).
    this.noPin = new Set();
    // Bumped by every configuration change: a search started before it does
    // not mark addresses as locked with the old PIN codes.
    this.generation = 0;
    // One client per address, so requests to a plug share one session and
    // one queue (discovery, clock and commands alike).
    this.clients = new Map();
    // PIN trials per address: { refused: Set, nextAt, generation }.
    this.pinTries = new Map();
    // The PIN that opened a plug, by MAC address (RAM only): tried first,
    // wherever the plug shows up.
    this.pinByMac = new Map();
    // A plug answered at the address of another one: search again.
    this.rescanWanted = false;
    this.pending = null;
    this.pendingRetry = false;
    this.timer = null;
    this.ticking = null;
    this.discovering = null;
    this.lastScan = 0;
    this.lastSummary = null;
    this.connectionKey = null;
    this.stopped = false;
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    this.config = config;
    this.log.info('Starting');
    // The clock first: a failed first search must not leave the hub idle.
    this.#armClock();
    await this.discover();
  }

  #armClock() {
    if (this.useTimers && !this.timer && !this.stopped) {
      this.timer = setInterval(() => {
        this.tick().catch((err) => this.log.error('Clock failed', err));
      }, this.timings.tickMs);
    }
  }

  /** Gladys reconnected: it may have lost states, publish everything again. */
  async resync(config) {
    this.config = config;
    this.gladys.forgetPublishedStates();
    this.connectionKey = null;
    this.#armClock();
    await this.discover();
    await Promise.all(this.createdRecords().map((record) => this.publish(record)));
    await this.#publishTransports();
  }

  async reconfigure(config) {
    this.config = config;
    this.generation += 1;
    this.noPin.clear();
    this.pinTries.clear();
    await this.discover({ retryPins: true });
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    this.timer = null;
    await Promise.allSettled([this.ticking, this.discovering]);
  }

  // --- Discovery -------------------------------------------------------------

  /** Search, identify, publish; one search at a time. Resolves the summary. */
  async discover({ retryPins = false } = {}) {
    if (this.discovering) {
      // A search is running, maybe with an older configuration: one more
      // after it, so a new PIN or a Search click is never lost.
      this.pendingRetry ||= retryPins;
      this.pending ??= this.discovering
        .catch(() => {})
        .then(() => {
          const retry = this.pendingRetry;
          this.pending = null;
          this.pendingRetry = false;
          return this.discover({ retryPins: retry });
        });
      return this.pending;
    }
    this.discovering = this.#discover(retryPins)
      .catch((err) => {
        this.connectionKey = null;
        throw err;
      })
      .finally(() => {
        this.discovering = null;
      });
    return this.discovering;
  }

  async #scan() {
    this.lastScan = this.now();
    try {
      return {
        scan: 'ok',
        found: parseMdnsServices(
          await this.gladys.scanNetwork('mdns', { timeoutSeconds: SCAN_TIMEOUT_SECONDS }),
        ),
      };
    } catch (err) {
      this.log.debug(`mDNS scan of ${MDNS_SERVICE} unavailable: ${err?.message ?? err}`);
      return { scan: err?.status === 429 ? 'busy' : 'unavailable', found: [] };
    }
  }

  /**
   * The shared client of an address, for the PIN that opened it. A record
   * that expects another plug than the one the shared client was opened on
   * (a plug gone, its address now given to another one) gets a client of its
   * own: it never rides on the session of the other plug, and its next login
   * fails with `moved`.
   */
  #client(host, port, pin, expectedMac = null) {
    const key = `${host}:${port}`;
    let client = this.clients.get(key);
    if (
      client?.pin === pin &&
      client.expectedMac &&
      expectedMac &&
      client.expectedMac !== expectedMac
    ) {
      return new HnapClient({
        host,
        port,
        pin,
        now: this.now,
        timeoutMs: this.requestTimeoutMs,
        expectedMac,
      });
    }
    if (!client || client.pin !== pin) {
      client = new HnapClient({
        host,
        port,
        pin,
        now: this.now,
        timeoutMs: this.requestTimeoutMs,
      });
      this.clients.set(key, client);
    }
    client.expectedMac ??= expectedMac;
    return client;
  }

  /**
   * Opens the plug at `entry` and reads its identity. One PIN at most per
   * call: the remembered one (it worked last time), else the next one not
   * refused yet, and after a refusal nothing more on this address for
   * `pinRetryMs`. With several codes, a plug is found over a few searches.
   */
  async #identify(entry, retryPins) {
    const key = `${entry.host}:${entry.port}`;
    const generation = this.generation;
    let tries = this.pinTries.get(key);
    if (!tries || tries.generation !== generation) {
      tries = { refused: new Set(), nextAt: 0, waiting: false, generation };
      this.pinTries.set(key, tries);
    }
    if (this.noPin.has(key)) {
      if (!retryPins) {
        return { entry, error: 'noPin' };
      }
      // Search clicked: go through the codes again, still one at a time.
      this.noPin.delete(key);
      tries.refused.clear();
    }
    const known = entry.id ? this.records.get(entry.id) : undefined;
    const mac = entry.mac ?? known?.mac ?? null;
    const remembered = (mac && this.pinByMac.get(mac)) || known?.pin;
    const candidates = this.config.pins.filter((pin) => !tries.refused.has(pin));
    if (remembered && candidates.includes(remembered)) {
      candidates.splice(candidates.indexOf(remembered), 1);
      candidates.unshift(remembered);
    }
    if (candidates.length === 0) {
      this.noPin.add(key);
      return { entry, error: 'noPin' };
    }
    if (this.now() < tries.nextAt) {
      return { entry, error: 'pinPending' };
    }
    const [pin] = candidates;
    const shared = this.clients.get(key);
    const trial = () =>
      new HnapClient({
        host: entry.host,
        port: entry.port,
        pin,
        now: this.now,
        timeoutMs: this.requestTimeoutMs,
      });
    // A trial runs on its own client: a wrong code never replaces the
    // session the address already has.
    let client = shared?.pin === pin ? shared : trial();
    try {
      let info;
      try {
        if (!client.session) {
          await client.login();
        }
        info = await client.getInfo();
      } catch (err) {
        if (err.code !== 'moved') {
          throw err;
        }
        // The shared client expects the plug that had this address; another
        // one answers now (the PIN was accepted): read who it is.
        this.clients.delete(key);
        client = trial();
        await client.login();
        info = await client.getInfo();
      }
      const opened = normalizeMac(info.mac) ?? mac;
      // From now on every login of this client checks it is still this plug.
      client.expectedMac = normalizeMac(info.mac) ?? client.expectedMac;
      this.clients.set(key, client);
      if (opened) {
        this.pinByMac.set(opened, pin);
      }
      this.pinTries.delete(key);
      return { entry, pin, client, info };
    } catch (err) {
      if (err.code === 'auth') {
        if (generation === this.generation) {
          tries.refused.add(pin);
          tries.nextAt = this.now() + this.timings.pinRetryMs;
          tries.waiting = true;
          if (candidates.length === 1) {
            this.noPin.add(key);
            return { entry, error: 'noPin' };
          }
        }
        return { entry, error: 'pinPending' };
      }
      // Gone: the next codes wait for a later search, not for the clock.
      tries.waiting = false;
      this.log.debug(`${addressOf(entry)}: ${err.message}`);
      return { entry, error: err.code === 'unsupported' ? 'unsupported' : 'unreachable' };
    }
  }

  async #discover(retryPins) {
    const { scan, found } =
      this.config.pins.length > 0 ? await this.#scan() : { scan: 'ok', found: [] };

    // Every address to read, once: announced, typed, known.
    const candidates = new Map();
    const add = (entry) => {
      const key = `${entry.host}:${entry.port}`;
      const previous = candidates.get(key) ?? {};
      candidates.set(key, {
        ...previous,
        ...Object.fromEntries(Object.entries(entry).filter(([, value]) => value != null)),
      });
    };
    for (const entry of found) {
      add({ ...entry, announced: true });
    }
    for (const entry of this.config.hosts) {
      add(entry);
    }
    this.#adoptCreated();
    for (const record of this.records.values()) {
      add({ id: record.id, mac: record.mac, host: record.host, port: record.port });
    }

    const summary = {
      devices: [],
      noPin: [],
      pinPending: [],
      unsupported: [],
      unidentified: [],
      scan,
      invalidHosts: this.config.invalidHosts,
      pins: this.config.pins.length,
    };
    if (this.config.pins.length === 0) {
      for (const record of this.records.values()) {
        record.reachable = false;
      }
    } else {
      const results = await mapLimit([...candidates.values()], CONCURRENCY, (entry) =>
        this.#identify(entry, retryPins),
      );
      // Trials of addresses no longer listed are dropped: nothing to retry.
      for (const key of this.pinTries.keys()) {
        if (!candidates.has(key)) {
          this.pinTries.delete(key);
        }
      }
      const seen = new Set();
      // Answers first, and among them the address a plug already has: a plug
      // typed by name and announced by IP does not flip between the two.
      const rank = ({ entry, info }) => {
        if (!info) {
          return 2;
        }
        const current = [...this.records.values()].some(
          (record) => record.host === entry.host && record.port === entry.port,
        );
        return current ? 0 : 1;
      };
      const outcomes = results.map(({ value }) => value).sort((a, b) => rank(a) - rank(b));
      for (const value of outcomes) {
        const { entry, info, pin, client, error } = value;
        if (info && !info.socket) {
          summary.unsupported.push(addressOf(entry));
          continue;
        }
        if (info) {
          const mac = normalizeMac(info.mac) ?? entry.mac ?? null;
          const atAddress = [...this.records.values()].find(
            (record) =>
              FALLBACK_ID.test(record.id) &&
              record.host === entry.host &&
              record.port === entry.port &&
              // Another plug that took the address is not that device.
              (!mac || record.mac === mac),
          );
          const id = atAddress?.id ?? mac ?? addressId(entry);
          if (seen.has(id)) {
            continue;
          }
          seen.add(id);
          const record = this.#upsert(id, { host: entry.host, port: entry.port });
          Object.assign(record, {
            mac: mac ?? record.mac,
            model: info.model ?? record.model,
            name: info.name ?? record.name,
            firmware: info.firmware ?? record.firmware,
            caps: { power: info.power, energy: info.energy, temperature: info.temperature },
            pin,
            client,
            reachable: true,
          });
          continue;
        }
        if (error === 'noPin') {
          summary.noPin.push(addressOf(entry));
        } else if (error === 'pinPending') {
          summary.pinPending.push(addressOf(entry));
        } else if (error === 'unsupported') {
          summary.unsupported.push(addressOf(entry));
        } else if (!entry.id) {
          summary.unidentified.push(addressOf(entry));
        }
        if (entry.id && this.records.has(entry.id) && !seen.has(entry.id)) {
          this.records.get(entry.id).reachable = false;
        }
      }
    }

    const devices = [...this.records.values()].map((record) =>
      buildDevice(this.gladys, record, this.config.language),
    );
    await this.gladys.publishDiscoveredDevices(devices);
    await this.#updateConnectionStatus();

    summary.devices = [...this.records.values()].map((record) => ({
      name: this.displayName(record),
      address: addressOf(record),
      reachable: Boolean(record.reachable),
    }));
    this.lastSummary = summary;
    return this.lastSummary;
  }

  #upsert(id, { host, port }) {
    let record = this.records.get(id);
    if (!record) {
      record = {
        id,
        mac: null,
        model: null,
        name: null,
        firmware: null,
        host,
        port,
        caps: { power: false, energy: false, temperature: false },
        pin: null,
        client: null,
        on: null,
        power: null,
        energy: null,
        temperature: null,
        online: null,
        reachable: false,
        failures: 0,
        lastRead: 0,
      };
      this.records.set(id, record);
    }
    if (record.host !== host || record.port !== port) {
      if (record.client) {
        this.log.info(`${this.displayName(record)} moved to ${addressOf({ host, port })}`);
      }
      record.host = host;
      record.port = port;
      record.client = null;
    }
    return record;
  }

  // --- Devices added in Gladys ---------------------------------------------

  externalIdOf(record) {
    return this.gladys.externalIds(DEVICE_TYPE, record.id).device;
  }

  /** The device of Gladys for a record, or undefined when not added. */
  gladysDevice(record) {
    const externalId = this.externalIdOf(record);
    return (this.gladys.devices ?? []).find((device) => device.external_id === externalId);
  }

  isCreated(record) {
    return this.gladysDevice(record) !== undefined;
  }

  /** The name the user sees: the one given in Gladys, else the plug's. */
  displayName(record) {
    return this.gladysDevice(record)?.name ?? plugName(record, this.config?.language ?? 'en');
  }

  /** The added plugs. */
  createdRecords() {
    return [...this.records.values()].filter((record) => this.isCreated(record));
  }

  /** The record behind a device external id; throws the user-facing error. */
  resolve(externalId) {
    const record = [...this.records.values()].find(
      (entry) => this.externalIdOf(entry) === externalId,
    );
    if (!record || !this.isCreated(record)) {
      throw new ActionFailure(ACTION_TEXT.unknownDevice);
    }
    return record;
  }

  /** Records for the plugs added in Gladys the hub does not know yet. */
  #adoptCreated() {
    const prefix = this.gladys.externalId(`${DEVICE_TYPE}:`);
    for (const device of this.gladys.devices ?? []) {
      if (!device?.external_id?.startsWith(prefix)) {
        continue;
      }
      const id = device.external_id.slice(prefix.length);
      const param = (name) => device.params?.find((entry) => entry.name === name)?.value;
      const host = param('IP_ADDRESS');
      const port = Number(param('PORT')) || 80;
      if (!id || !host || this.records.has(id)) {
        continue;
      }
      const has = (key) =>
        (device.features ?? []).some((feature) => featureKeyOf(feature.external_id) === key);
      const record = this.#upsert(id, { host, port });
      Object.assign(record, {
        mac: normalizeMac(param('MAC')),
        model: param('MODEL') ?? null,
        firmware: param('FIRMWARE') ?? null,
        caps: {
          power: has(FEATURES.POWER),
          energy: has(FEATURES.ENERGY),
          temperature: has(FEATURES.TEMPERATURE),
        },
      });
    }
  }

  async onDeviceCreated() {
    this.#adoptCreated();
    // Read the new plugs at once, and send everything again: a state
    // published before the device existed in Gladys was dropped.
    for (const record of this.createdRecords()) {
      record.lastRead = 0;
    }
    this.gladys.forgetPublishedStates();
    await Promise.all(this.createdRecords().map((record) => this.publish(record)));
    await this.#publishTransports();
    await this.#updateConnectionStatus();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
    await this.tick();
  }

  async onDeviceChanged() {
    this.#adoptCreated();
    await this.#updateConnectionStatus();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  // --- States ----------------------------------------------------------------

  /** Publishes the changed states of an added plug. */
  async publish(record) {
    if (!this.isCreated(record)) {
      return;
    }
    const states = statesOf(this.gladys, record);
    if (states.length === 0) {
      return;
    }
    const result = await this.gladys.publishChangedStates(states, {
      heartbeat: this.timings.heartbeatMs,
    });
    if (result?.count > 0) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** The client of a record, with the PIN that opened it. */
  #clientOf(record) {
    if (!record.pin || !this.config.pins.includes(record.pin)) {
      return null;
    }
    record.client = this.#client(record.host, record.port, record.pin, record.mac);
    return record.client;
  }

  /**
   * The client of a record; a plug known from Gladys but not opened yet
   * (down when the integration started, or its PIN changed) is opened now.
   * @returns {Promise<{ client: object|null, error?: string }>}
   */
  async #open(record) {
    const client = this.#clientOf(record);
    if (client) {
      return { client };
    }
    const { pin, info, error } = await this.#identify(
      { id: record.id, host: record.host, port: record.port },
      false,
    );
    if (!info) {
      return { client: null, error };
    }
    const mac = normalizeMac(info.mac);
    const expected = record.mac ?? (FALLBACK_ID.test(record.id) ? null : record.id);
    if (mac && expected && mac !== expected) {
      // Another plug holds this address now (DHCP after a power cut).
      this.rescanWanted = true;
      return { client: null, error: 'unreachable' };
    }
    Object.assign(record, {
      pin,
      mac: normalizeMac(info.mac) ?? record.mac,
      firmware: info.firmware ?? record.firmware,
    });
    return { client: this.#clientOf(record) };
  }

  /** Reads a plug; resolves whether it answered. */
  async read(record) {
    record.lastRead = this.now();
    const { client } = await this.#open(record);
    if (!client) {
      this.#failed(record, 'not opened');
      return false;
    }
    try {
      record.on = await client.getState();
    } catch (err) {
      if (err.code === 'moved') {
        this.rescanWanted = true;
      }
      this.#failed(record, err.message);
      return false;
    }
    const optional = [
      ['power', record.caps.power, () => client.getPower()],
      ['energy', record.caps.energy, () => client.getEnergy()],
      ['temperature', record.caps.temperature, () => client.getTemperature()],
    ];
    for (const [key, offered, get] of optional) {
      if (offered) {
        try {
          record[key] = await get();
        } catch (err) {
          this.log.debug(`${this.displayName(record)}: ${key} not read (${err.message})`);
        }
      }
    }
    record.failures = 0;
    record.reachable = true;
    this.#setOnline(record, true);
    await this.publish(record);
    return true;
  }

  #failed(record, reason) {
    record.failures += 1;
    this.log.debug(`${this.displayName(record)}: ${reason}`);
    if (record.failures >= this.timings.offlineAfterFailures) {
      record.reachable = false;
      this.#setOnline(record, false);
    }
  }

  // --- Reachability ----------------------------------------------------------

  #setOnline(record, online) {
    const previous = record.online;
    if (previous === online) {
      return;
    }
    record.online = online;
    if (!this.isCreated(record)) {
      return;
    }
    const name = this.displayName(record);
    if (online && previous === false) {
      this.log.info(`${name} answers again`);
    } else if (!online) {
      this.log.info(`${name} does not answer`);
    }
    // Fire only on a change seen after the first verdict (see src/triggers.js).
    if (previous !== null) {
      this.gladys
        .publishSceneEvent(online ? TRIGGERS.ONLINE : TRIGGERS.OFFLINE, {
          device: this.externalIdOf(record),
          name,
        })
        .catch((err) => this.log.warn(`Scene trigger not sent: ${err.message}`));
    }
    this.#publishTransports().catch((err) => this.log.debug(`Transports: ${err.message}`));
    this.#updateConnectionStatus().catch((err) => this.log.debug(`Status: ${err.message}`));
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  async #publishTransports() {
    const entries = this.createdRecords()
      .filter((record) => record.online !== null)
      .map((record) => ({
        external_id: this.externalIdOf(record),
        transport: record.online ? DEVICE_TRANSPORTS.LOCAL : DEVICE_TRANSPORTS.UNREACHABLE,
      }));
    if (entries.length > 0) {
      await this.gladys.publishTransports(entries);
    }
  }

  async #updateConnectionStatus() {
    const created = this.createdRecords();
    let status = { connected: true };
    if (this.config.pins.length === 0) {
      status = { connected: false, message: CONNECTION_TEXT.noPin };
    } else if (this.records.size === 0) {
      status = { connected: false, message: CONNECTION_TEXT.noDevice };
    } else if (created.length > 0 && created.every((record) => record.online === false)) {
      status = { connected: false, message: CONNECTION_TEXT.noAnswer };
    }
    const key = JSON.stringify(status);
    if (key === this.connectionKey) {
      return;
    }
    this.connectionKey = key;
    await this.gladys.setConnectionStatus(status.connected, status.message);
  }

  /** One beat of the hub's clock. */
  async tick() {
    if (this.ticking) {
      return this.ticking;
    }
    this.ticking = this.#tick().finally(() => {
      this.ticking = null;
    });
    return this.ticking;
  }

  async #tick() {
    if (this.stopped || !this.config) {
      return;
    }
    if (this.lastSummary === null && this.discovering) {
      // The first search is still identifying the plugs.
      return;
    }
    const pollMs = this.config.pollSeconds * 1000;
    const due = this.createdRecords().filter((record) => this.now() - record.lastRead >= pollMs);
    const results = await mapLimit(due, CONCURRENCY, (record) => this.read(record));
    for (const { error } of results) {
      if (error) {
        this.log.debug(`Reading failed: ${error.message}`);
      }
    }
    if (this.config.pins.length === 0) {
      return;
    }
    // A plug answered at another one's address, or PIN codes remain to try
    // on a plug once its delay is over: search again now.
    const pinDue = [...this.pinTries.entries()].some(
      ([key, tries]) => tries.waiting && !this.noPin.has(key) && this.now() >= tries.nextAt,
    );
    // A plug at another one's address: search again, at most once a
    // minute (a plug gone for good keeps failing its readings).
    const moved = this.rescanWanted && this.now() - this.lastScan >= this.timings.retrySearchMs;
    if (moved || pinDue) {
      this.rescanWanted = false;
      await this.discover().catch((err) => this.log.debug(`Search failed: ${err.message}`));
      return;
    }
    // No search has succeeded yet (Gladys refused the publication).
    if (this.lastSummary === null) {
      if (this.now() - this.lastScan >= this.timings.retrySearchMs) {
        await this.discover().catch((err) => this.log.debug(`Search failed: ${err.message}`));
      }
      return;
    }
    // A plug that stopped answering may have a new address (DHCP).
    if (
      this.createdRecords().some((record) => record.online === false) &&
      this.now() - this.lastScan >= this.timings.rescanMs
    ) {
      await this.discover().catch((err) => this.log.debug(`Search failed: ${err.message}`));
    }
  }

  // --- Commands --------------------------------------------------------------

  async #opened(record) {
    const { client, error } = await this.#open(record);
    if (!client) {
      throw new ActionFailure(error === 'noPin' ? ACTION_TEXT.auth : ACTION_TEXT.unreachable);
    }
    return client;
  }

  async #switch(record, on) {
    const client = await this.#opened(record);
    try {
      await client.setState(on);
    } catch (err) {
      if (err.code === 'moved') {
        this.rescanWanted = true;
      }
      this.log.warn(`${this.displayName(record)}: command not applied (${err.message})`);
      throw failureOf(err);
    }
    record.on = on;
    if (!on && record.caps.power) {
      // Nothing flows through a socket turned off: no stale watts until the
      // next reading.
      record.power = 0;
    }
    record.failures = 0;
    this.#setOnline(record, true);
    // Read the power soon: the next beat of the clock.
    record.lastRead = 0;
    // The plug switched: a Gladys hiccup on publishing is not a failure.
    await this.publish(record).catch((err) =>
      this.log.debug(`State not published: ${err.message}`),
    );
  }

  /** onSetValue: the socket. */
  async setValue(device, feature, value) {
    const record = this.resolve(device?.external_id);
    if (featureKeyOf(feature?.external_id) !== FEATURES.SOCKET) {
      throw new ActionFailure(ACTION_TEXT.failed);
    }
    const on = Number(value) > 0;
    this.log.info(`${this.displayName(record)}: turn ${on ? 'on' : 'off'}`);
    await this.#switch(record, on);
  }

  /** Scene action: invert the socket; resolves whether it is now on. */
  async toggle(externalId) {
    const record = this.resolve(externalId);
    const client = await this.#opened(record);
    let current;
    try {
      current = await client.getState();
    } catch (err) {
      throw failureOf(err);
    }
    this.log.info(`${this.displayName(record)}: toggled ${current ? 'off' : 'on'}`);
    await this.#switch(record, !current);
    return !current;
  }

  /** Widget button: turn off the given added plugs; resolves how many. */
  async allOff(records) {
    if (records.length === 0) {
      throw new ActionFailure(ACTION_TEXT.noDevice);
    }
    this.log.info(`Turning off ${records.length} plug(s)`);
    const results = await Promise.allSettled(records.map((record) => this.#switch(record, false)));
    const done = results.filter((result) => result.status === 'fulfilled').length;
    if (done === 0) {
      throw new ActionFailure(ACTION_TEXT.noneOff);
    }
    return { done, total: records.length };
  }
}
