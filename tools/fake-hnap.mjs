// -----------------------------------------------------------------------------
// A fake D-Link HNAP plug: the `/HNAP1/` SOAP endpoint on a real HTTP server,
// with the two-step login and the HMAC-MD5 checks of a real plug (wrong PIN:
// LoginResult "failed"; bad HNAP_AUTH, unknown cookie or dropped session:
// HTTP 403), answering with the published responses of a DSP-W215
// (test/fixtures/hnap). Used by the tests on the loopback interface, and
// runnable on its own for a test in Docker:
//
//   node tools/fake-hnap.mjs --model DSP-W215 --pin 123456 --port 8080
// -----------------------------------------------------------------------------

import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const NS = 'http://purenetworks.com/HNAP1/';
const fixture = (name) =>
  readFileSync(new URL(`../test/fixtures/hnap/${name}.xml`, import.meta.url), 'utf8');

const hmac = (key, message) => createHmac('md5', key).update(message).digest('hex').toUpperCase();

const text = (xml, name) => {
  const match = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${name}>`).exec(xml);
  return match ? match[1].trim() : null;
};

const token = (length) =>
  randomBytes(length)
    .toString('base64')
    .replace(/[^A-Za-z0-9]/g, 'x')
    .slice(0, length);

const response = (action, inner) =>
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n' +
  `<soap:Body>\n<${action}Response xmlns="${NS}">\n${inner}\n</${action}Response>\n</soap:Body>\n</soap:Envelope>\n`;

export const MODELS = {
  'DSP-W215': {
    settings: 'w215-device-settings',
    modules: 'w215-module-soap-actions',
    meter: true,
  },
  'DSP-W110': {
    settings: 'w110-device-settings',
    modules: 'w110-module-soap-actions',
    meter: false,
  },
};

export class FakeHnapPlug {
  /**
   * @param {object} [options]
   * @param {'DSP-W215'|'DSP-W110'} [options.model]
   * @param {string} [options.pin] the PIN printed under the plug
   * @param {string} [options.mac] DeviceMacId
   * @param {string} [options.name] DeviceName
   * @param {boolean} [options.on]
   * @param {number} [options.power] W drawn while on
   * @param {number} [options.energy] kWh counter
   * @param {number} [options.temperature] °C
   * @param {boolean} [options.websocketOnly] a DSP-W115 with a recent firmware
   * @param {number} [options.port] 0: a free one
   * @param {string} [options.bind]
   */
  constructor({
    model = 'DSP-W215',
    pin = '123456',
    mac = '00:00:5E:00:53:01',
    name = 'Living room',
    on = true,
    power = 3.43,
    energy = 1.305929,
    temperature = 41,
    websocketOnly = false,
    port = 0,
    bind = '127.0.0.1',
  } = {}) {
    Object.assign(this, { model, pin, mac, name, on, power, energy, temperature, websocketOnly });
    this.requestedPort = port;
    this.bind = bind;
    // Every request: { action, status }.
    this.requests = [];
    // Accept the TCP connections but never answer (a hung plug).
    this.mute = false;
    this.pending = null;
    this.session = null;
    this.server = null;
  }

  get definition() {
    return MODELS[this.model];
  }

  get address() {
    return { host: this.bind, port: this.port };
  }

  /** What the core relays from an mDNS browse of `_dhnap._tcp`. */
  mdnsRecord() {
    return {
      name: `${this.model}-${this.mac.slice(-5).replace(':', '')}._dhnap._tcp.local`,
      host: `${this.model.toLowerCase()}.local`,
      addresses: [this.bind],
      port: this.port,
      txt: [`mac=${this.mac}`, `model_number=${this.model}`, 'mydlink=true'],
    };
  }

  /** The plug forgets its session (idle for a few minutes). */
  dropSession() {
    this.session = null;
  }

  async start() {
    this.server = createServer((req, res) => this.#handle(req, res));
    await new Promise((resolve) => this.server.listen(this.requestedPort, this.bind, resolve));
    this.port = this.server.address().port;
    return this;
  }

  async stop() {
    if (!this.server) {
      return;
    }
    this.server.closeAllConnections?.();
    await new Promise((resolve) => this.server.close(() => resolve()));
    this.server = null;
  }

  #send(res, action, status, body) {
    this.requests.push({ action, status });
    res.writeHead(status, { 'Content-Type': 'text/xml' });
    res.end(body);
  }

  #handle(req, res) {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      if (this.mute) {
        return;
      }
      const soapAction = String(req.headers.soapaction ?? '');
      const action = soapAction
        .replace(/^"?http:\/\/purenetworks\.com\/HNAP1\//, '')
        .replace(/"$/, '');
      if (req.method !== 'POST' || !/^\/HNAP1\/?$/.test(req.url)) {
        this.#send(res, action, 404, 'Not found');
        return;
      }
      if (this.websocketOnly) {
        this.#send(res, action, 500, fixture('w115-login-fault'));
        return;
      }
      if (action === 'Login') {
        this.#login(req, res, body);
        return;
      }
      if (!this.#authorized(req, soapAction)) {
        this.#send(res, action, 403, '');
        return;
      }
      this.#action(res, action, body);
    });
  }

  #login(req, res, body) {
    const step = text(body, 'Action');
    if (step === 'request') {
      this.pending = { challenge: token(20), cookie: token(10), publicKey: token(20) };
      this.#send(
        res,
        'Login',
        200,
        response(
          'Login',
          `<LoginResult>OK</LoginResult><Challenge>${this.pending.challenge}</Challenge>` +
            `<Cookie>${this.pending.cookie}</Cookie><PublicKey>${this.pending.publicKey}</PublicKey>`,
        ),
      );
      return;
    }
    const pending = this.pending;
    const cookie = /uid=([^;\s]+)/.exec(String(req.headers.cookie ?? ''))?.[1];
    if (step !== 'login' || !pending || cookie !== pending.cookie) {
      this.#send(res, 'Login', 200, response('Login', '<LoginResult>failed</LoginResult>'));
      return;
    }
    const privateKey = hmac(pending.publicKey + this.pin, pending.challenge);
    const expected = hmac(privateKey, pending.challenge);
    const valid =
      text(body, 'Username') === 'admin' &&
      text(body, 'LoginPassword') === expected &&
      this.#signatureOk(req, privateKey, String(req.headers.soapaction ?? ''));
    this.pending = null;
    if (!valid) {
      this.#send(res, 'Login', 200, response('Login', '<LoginResult>failed</LoginResult>'));
      return;
    }
    this.session = { cookie: pending.cookie, privateKey };
    this.#send(res, 'Login', 200, response('Login', '<LoginResult>success</LoginResult>'));
  }

  #signatureOk(req, privateKey, soapAction) {
    const [signature, timestamp] = String(req.headers.hnap_auth ?? '').split(' ');
    return Boolean(timestamp) && signature === hmac(privateKey, `${timestamp}${soapAction}`);
  }

  #authorized(req, soapAction) {
    const cookie = /uid=([^;\s]+)/.exec(String(req.headers.cookie ?? ''))?.[1];
    return (
      Boolean(this.session) &&
      cookie === this.session.cookie &&
      this.#signatureOk(req, this.session.privateKey, soapAction)
    );
  }

  #action(res, action, body) {
    const ok = (inner = '') =>
      this.#send(
        res,
        action,
        200,
        response(action, `<${action}Result>OK</${action}Result>${inner}`),
      );
    const module = text(body, 'ModuleID');
    const meter = this.definition.meter;
    switch (action) {
      case 'GetDeviceSettings':
        this.#send(
          res,
          action,
          200,
          fixture(this.definition.settings)
            .replace(/<DeviceMacId>[^<]*</, `<DeviceMacId>${this.mac}<`)
            .replace(/<DeviceName>[^<]*</, `<DeviceName>${this.name}<`),
        );
        return;
      case 'GetModuleSOAPActions':
        this.#send(res, action, 200, fixture(this.definition.modules));
        return;
      case 'GetSocketSettings':
        this.#send(
          res,
          action,
          200,
          fixture('w215-socket-settings').replace(
            /<OPStatus>[^<]*</,
            `<OPStatus>${this.on ? 'true' : 'false'}<`,
          ),
        );
        return;
      case 'SetSocketSettings': {
        const status = text(body, 'OPStatus');
        if (module !== '1' || !/^(true|false)$/.test(status ?? '')) {
          this.#send(
            res,
            action,
            200,
            response(action, `<${action}Result>ERROR</${action}Result>`),
          );
          return;
        }
        this.on = status === 'true';
        ok();
        return;
      }
      case 'GetCurrentPowerConsumption':
        if (!meter || module !== '2') {
          break;
        }
        this.#send(
          res,
          action,
          200,
          fixture('w215-power').replace(
            /<CurrentConsumption>[^<]*</,
            `<CurrentConsumption>${this.on ? this.power : 0}<`,
          ),
        );
        return;
      case 'GetPMWarningThreshold':
        if (!meter || module !== '2') {
          break;
        }
        this.#send(
          res,
          action,
          200,
          fixture('w215-total-consumption').replace(
            /<TotalConsumption>[^<]*</,
            `<TotalConsumption>${this.energy}<`,
          ),
        );
        return;
      case 'GetCurrentTemperature':
        if (!meter || module !== '3') {
          break;
        }
        this.#send(
          res,
          action,
          200,
          fixture('w215-temperature').replace(
            /<CurrentTemperature>[^<]*</,
            `<CurrentTemperature>${this.temperature}<`,
          ),
        );
        return;
      default:
        break;
    }
    // What an HNAP server answers to a method it does not implement.
    this.#send(res, action, 500, fixture('w115-login-fault').replace("'Login'", `'${action}'`));
  }
}

// Run on its own: node tools/fake-hnap.mjs --model DSP-W215 --pin 123456 --port 8080
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = Object.fromEntries(
    process.argv
      .slice(2)
      .join(' ')
      .split('--')
      .filter(Boolean)
      .map((pair) => pair.trim().split(/\s+/)),
  );
  const plug = await new FakeHnapPlug({
    model: args.model ?? 'DSP-W215',
    pin: args.pin ?? '123456',
    port: Number(args.port ?? 8080),
    bind: args.bind ?? '0.0.0.0',
  }).start();
  console.log(`Fake ${plug.model} listening on ${plug.bind}:${plug.port}`);
}
