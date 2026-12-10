// -----------------------------------------------------------------------------
// HNAP client of a D-Link Wi-Fi plug (DSP-W215, DSP-W110...): SOAP over HTTP
// on `http://<plug>/HNAP1/`, signed with HMAC-MD5.
//
// Login, in two requests (same algorithm as pyW215 and bikerp/dsp-w215-hnap):
//   1. `Login` with Action=request: the plug answers Challenge, Cookie and
//      PublicKey;
//   2. PrivateKey = HMAC_MD5(key: PublicKey + PIN, message: Challenge),
//      LoginPassword = HMAC_MD5(key: PrivateKey, message: Challenge), both in
//      upper-case hex; `Login` with Action=login and LoginPassword answers
//      LoginResult=success (anything else: wrong PIN).
// Every later request carries `Cookie: uid=<Cookie>` and
// `HNAP_AUTH: HMAC_MD5(key: PrivateKey, message: timestamp + SOAPAction) timestamp`.
// The plug drops an idle session after a few minutes and then answers 403 (or
// a Result of ERROR): the client logs in again once and retries.
//
// The plug's web server is small: requests to one plug are sent one at a time.
// -----------------------------------------------------------------------------

import { createHmac } from 'node:crypto';
import { blocksOf, elements, envelope, HNAP_NS, textOf, textsOf } from './xml.js';
import { DEFAULT_PORT } from '../config.js';

export const USERNAME = 'admin';

/** `00:00:5E:00:53:01` -> `00005e005301`; null when not a MAC. */
export function macOf(raw) {
  const hex = String(raw ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');
  return hex.length === 12 && hex !== '000000000000' ? hex : null;
}
export const REQUEST_TIMEOUT_MS = 6000;

export class HnapError extends Error {
  /**
   * @param {string} message
   * @param {'unreachable'|'auth'|'unsupported'|'failed'|'session'|'moved'} code
   */
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** Upper-case hex HMAC-MD5. */
export function hmacMd5(key, message) {
  return createHmac('md5', key).update(message).digest('hex').toUpperCase();
}

/** The keys of a login, from the challenge and the PIN. */
export function loginKeys({ challenge, publicKey, pin }) {
  const privateKey = hmacMd5(publicKey + pin, challenge);
  return { privateKey, loginPassword: hmacMd5(privateKey, challenge) };
}

/** The HNAP_AUTH header of a request. */
export function hnapAuth(privateKey, action, timestamp) {
  return `${hmacMd5(privateKey, `${timestamp}"${HNAP_NS}${action}"`)} ${timestamp}`;
}

const MODULE = { SOCKET: 1, METER: 2, THERMOMETER: 3 };

const number = (text) => {
  if (text === null || text === '') {
    return null;
  }
  const value = Number(String(text).replace(',', '.'));
  return Number.isFinite(value) ? value : null;
};

export class HnapClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number} [options.port]
   * @param {string} options.pin
   * @param {() => number} [options.now] clock, for the HNAP_AUTH timestamps
   * @param {number} [options.timeoutMs]
   */
  constructor({
    host,
    port = DEFAULT_PORT,
    pin,
    now,
    timeoutMs = REQUEST_TIMEOUT_MS,
    expectedMac = null,
  }) {
    // When set (12 hex digits), every login checks that the plug answering
    // at this address is still that one: after a power cut, DHCP may give
    // the address to another plug, maybe with the same PIN.
    this.expectedMac = expectedMac;
    this.host = host;
    this.port = port;
    this.pin = String(pin ?? '');
    this.now = now ?? (() => Date.now());
    this.timeoutMs = timeoutMs;
    this.url = `http://${host}${port === DEFAULT_PORT ? '' : `:${port}`}/HNAP1/`;
    this.session = null;
    this.queue = Promise.resolve();
  }

  /** Runs `task` after the requests already queued for this plug. */
  #serial(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async #post(action, body, headers = {}) {
    let response;
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/xml; charset=utf-8',
          SOAPAction: `"${HNAP_NS}${action}"`,
          ...headers,
        },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new HnapError(
        `no answer from ${this.host} (${err.cause?.code ?? err.cause?.errors?.[0]?.code ?? err.name})`,
        'unreachable',
      );
    }
    let text;
    try {
      text = await response.text();
    } catch (err) {
      throw new HnapError(`answer cut from ${this.host} (${err.name})`, 'unreachable');
    }
    return { status: response.status, text };
  }

  #signed(action) {
    const timestamp = Math.round(this.now() / 1000);
    return {
      HNAP_AUTH: hnapAuth(this.session.privateKey, action, timestamp),
      Cookie: `uid=${this.session.cookie}`,
    };
  }

  async #login() {
    this.session = null;
    const first = await this.#post(
      'Login',
      envelope(
        'Login',
        `${elements({ Action: 'request', Username: USERNAME })}<LoginPassword/><Captcha/>`,
      ),
    );
    const challenge = textOf(first.text, 'Challenge');
    const cookie = textOf(first.text, 'Cookie');
    const publicKey = textOf(first.text, 'PublicKey');
    if (!challenge || !cookie || !publicKey) {
      // DSP-W115 and W118 with a recent firmware speak another protocol
      // (WebSocket): their HNAP server answers a SOAP fault or HTTP 500.
      throw new HnapError(
        `${this.host} does not speak HNAP (HTTP ${first.status})`,
        first.status === 404 || first.status >= 500 || /Fault>/.test(first.text)
          ? 'unsupported'
          : 'failed',
      );
    }
    const { privateKey, loginPassword } = loginKeys({ challenge, publicKey, pin: this.pin });
    this.session = { privateKey, cookie };
    let second;
    try {
      second = await this.#post(
        'Login',
        envelope(
          'Login',
          `${elements({ Action: 'login', Username: USERNAME, LoginPassword: loginPassword })}<Captcha/>`,
        ),
        this.#signed('Login'),
      );
    } catch (err) {
      this.session = null;
      throw err;
    }
    const result = textOf(second.text, 'LoginResult');
    if (second.status !== 200 || String(result).toLowerCase() !== 'success') {
      this.session = null;
      // Only an explicit refusal means a wrong PIN; anything else is a plug
      // in trouble, not a reason to give up its address.
      const refused = second.status === 200 && result !== null;
      throw new HnapError(
        refused
          ? `login refused by ${this.host} (wrong PIN?)`
          : `login failed on ${this.host} (HTTP ${second.status})`,
        refused ? 'auth' : 'failed',
      );
    }
    if (this.expectedMac) {
      const check = await this.#post(
        'GetDeviceSettings',
        envelope('GetDeviceSettings'),
        this.#signed('GetDeviceSettings'),
      );
      const mac = macOf(textOf(check.text, 'DeviceMacId'));
      if (check.status === 200 && mac && mac !== this.expectedMac) {
        this.session = null;
        throw new HnapError(`another plug answers at ${this.host}`, 'moved');
      }
    }
  }

  /** Logs in now (checks the PIN). */
  login() {
    return this.#serial(() => this.#login());
  }

  async #call(action, params, retried = false) {
    if (!this.session) {
      await this.#login();
    }
    const { status, text } = await this.#post(
      action,
      envelope(action, params),
      this.#signed(action),
    );
    const result = textOf(text, `${action}Result`);
    if (
      status === 403 ||
      status === 401 ||
      (status === 200 && (result === null || /^error$/i.test(result)))
    ) {
      // Session dropped by the plug: log in again, once.
      this.session = null;
      if (!retried) {
        return this.#call(action, params, true);
      }
      throw new HnapError(
        `${action} refused by ${this.host}`,
        status === 200 ? 'failed' : 'session',
      );
    }
    if (status !== 200) {
      throw new HnapError(`${action}: HTTP ${status} from ${this.host}`, 'failed');
    }
    if (!/^ok$/i.test(result)) {
      throw new HnapError(`${action}: ${result} from ${this.host}`, 'failed');
    }
    return text;
  }

  /** Sends an action; resolves the raw response once its Result is OK. */
  call(action, params = '') {
    return this.#serial(() => this.#call(action, params));
  }

  /**
   * Identity and capabilities of the plug.
   * @returns {Promise<{ mac: string|null, model: string|null, name: string|null,
   *   firmware: string|null, socket: boolean, power: boolean, energy: boolean,
   *   temperature: boolean }>}
   */
  async getInfo() {
    const settings = await this.call('GetDeviceSettings');
    const model = textOf(settings, 'ModelName') || null;
    const info = {
      mac: textOf(settings, 'DeviceMacId') || null,
      model,
      name: textOf(settings, 'DeviceName') || null,
      firmware: textOf(settings, 'FirmwareVersion') || null,
      socket: true,
      power: false,
      energy: false,
      temperature: false,
    };
    let actions;
    try {
      const modules = await this.call('GetModuleSOAPActions', elements({ ModuleID: 0 }));
      actions = new Set(
        blocksOf(modules, 'SOAPActions').flatMap((block) => textsOf(block, 'Action')),
      );
    } catch (err) {
      if (err.code === 'unreachable') {
        throw err;
      }
      // An older firmware without the module list: what pyW215 reads works
      // on the DSP-W215, the only model of the family with a meter.
      actions = /W215/i.test(model ?? '')
        ? new Set(['GetCurrentPowerConsumption', 'GetPMWarningThreshold', 'GetCurrentTemperature'])
        : new Set();
      if (/^DSP-/i.test(model ?? '')) {
        actions.add('GetSocketSettings');
      }
    }
    // A mydlink sensor or siren answers HNAP too, without a socket.
    info.socket = actions.has('GetSocketSettings');
    info.power = actions.has('GetCurrentPowerConsumption');
    info.energy = actions.has('GetPMWarningThreshold');
    info.temperature = actions.has('GetCurrentTemperature');
    return info;
  }

  /** Whether the socket is on. */
  async getState() {
    const text = await this.call('GetSocketSettings', elements({ ModuleID: MODULE.SOCKET }));
    const status = textOf(text, 'OPStatus');
    if (!/^(true|false)$/i.test(status ?? '')) {
      throw new HnapError(`GetSocketSettings: no OPStatus from ${this.host}`, 'failed');
    }
    return status.toLowerCase() === 'true';
  }

  /** Switches the socket on or off. */
  async setState(on) {
    await this.call(
      'SetSocketSettings',
      elements({
        ModuleID: MODULE.SOCKET,
        NickName: 'Socket 1',
        Description: 'Socket 1',
        OPStatus: on ? 'true' : 'false',
        Controller: 1,
      }),
    );
  }

  /** Power drawn now, in W (null when the plug gives none). */
  async getPower() {
    const text = await this.call(
      'GetCurrentPowerConsumption',
      elements({ ModuleID: MODULE.METER }),
    );
    return number(textOf(text, 'CurrentConsumption'));
  }

  /** Energy counter, in kWh. */
  async getEnergy() {
    const text = await this.call('GetPMWarningThreshold', elements({ ModuleID: MODULE.METER }));
    return number(textOf(text, 'TotalConsumption'));
  }

  /** Temperature inside the plug, in °C. */
  async getTemperature() {
    const text = await this.call(
      'GetCurrentTemperature',
      elements({ ModuleID: MODULE.THERMOMETER }),
    );
    return number(textOf(text, 'CurrentTemperature'));
  }
}
