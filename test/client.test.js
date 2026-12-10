// The HNAP client against a fake plug that checks the HMAC signatures like a
// real one, and the login algorithm against values computed independently
// (Python's hmac module, the pyW215 formulas) from a published challenge.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { HnapClient, hnapAuth, loginKeys } from '../src/hnap/client.js';
import { blocksOf, envelope, escapeXml, textOf, textsOf } from '../src/hnap/xml.js';
import { fake, PIN } from './helpers/world.js';

const fixture = (name) => readFile(new URL(`./fixtures/hnap/${name}.xml`, import.meta.url), 'utf8');

const clientOf = (plug, pin = PIN, options = {}) =>
  new HnapClient({ host: plug.bind, port: plug.port, pin, timeoutMs: 500, ...options });

test('the login keys and HNAP_AUTH match the reference implementation', async () => {
  const challenge = await fixture('login-challenge');
  const keys = loginKeys({
    challenge: textOf(challenge, 'Challenge'),
    publicKey: textOf(challenge, 'PublicKey'),
    pin: '123456',
  });
  // python3: hmac.new((PublicKey + pin).encode(), Challenge.encode(), hashlib.md5)
  assert.deepEqual(keys, {
    privateKey: '710B6955A6A784CCBA5FE9387D14E90E',
    loginPassword: '95C9CD51D41FDFDF58FD4EF4C20D90F5',
  });
  assert.equal(
    hnapAuth(keys.privateKey, 'GetSocketSettings', 1700000000),
    '8255C72AA77C495721D027CF0772F637 1700000000',
  );
});

test('the XML helpers read the published responses', async () => {
  const settings = await fixture('w215-device-settings');
  assert.equal(textOf(settings, 'ModelName'), 'DSP-W215');
  assert.equal(textOf(settings, 'SubDeviceURLs'), '');
  assert.equal(textOf(settings, 'Missing'), null);
  assert.deepEqual(textsOf(settings, 'string').slice(0, 2), ['Smart Plug', 'Electrical Sensor']);
  const modules = await fixture('w215-module-soap-actions');
  assert.equal(blocksOf(modules, 'SOAPActions').length, 3);
  assert.equal(textOf('<a:Name>x &amp; y</a:Name>', 'Name'), 'x & y');
  assert.equal(escapeXml(`<"&'>`), '&lt;&quot;&amp;&apos;&gt;');
  assert.match(
    envelope('Login', '<A>1</A>'),
    /<Login xmlns="http:\/\/purenetworks\.com\/HNAP1\/"><A>1<\/A><\/Login>/,
  );
});

test('a DSP-W215: identity, capabilities, state, power, energy, temperature', async (t) => {
  const plug = await fake({ power: 23.5, energy: 12.25, temperature: 38 });
  t.after(() => plug.stop());
  const client = clientOf(plug);
  assert.deepEqual(await client.getInfo(), {
    mac: '00:00:5E:00:53:01',
    model: 'DSP-W215',
    name: 'Living room',
    firmware: '2.24',
    socket: true,
    power: true,
    energy: true,
    temperature: true,
  });
  assert.equal(await client.getState(), true);
  assert.equal(await client.getPower(), 23.5);
  assert.equal(await client.getEnergy(), 12.25);
  assert.equal(await client.getTemperature(), 38);
  await client.setState(false);
  assert.equal(plug.on, false);
  assert.equal(await client.getState(), false);
  assert.equal(await client.getPower(), 0);
  // One login for the whole exchange: the session is kept.
  assert.equal(plug.requests.filter((request) => request.action === 'Login').length, 2);
});

test('a DSP-W110: a socket without meter nor thermometer', async (t) => {
  const plug = await fake({ model: 'DSP-W110', mac: '00:00:5E:00:53:02' });
  t.after(() => plug.stop());
  const info = await clientOf(plug).getInfo();
  assert.deepEqual(
    [info.model, info.socket, info.power, info.energy, info.temperature],
    ['DSP-W110', true, false, false, false],
  );
  await assert.rejects(clientOf(plug).getPower(), { code: 'failed' });
});

test('a session dropped by the plug: one new login, then the answer', async (t) => {
  const plug = await fake();
  t.after(() => plug.stop());
  const client = clientOf(plug);
  await client.getState();
  plug.dropSession();
  plug.on = false;
  assert.equal(await client.getState(), false);
  assert.deepEqual(
    plug.requests.slice(-4).map((request) => `${request.action}:${request.status}`),
    ['GetSocketSettings:403', 'Login:200', 'Login:200', 'GetSocketSettings:200'],
  );
});

test('a wrong PIN is refused', async (t) => {
  const plug = await fake();
  t.after(() => plug.stop());
  await assert.rejects(clientOf(plug, '000000').login(), { code: 'auth' });
  await assert.rejects(clientOf(plug, '000000').getState(), { code: 'auth' });
});

test('requests to one plug are sent one at a time', async (t) => {
  const plug = await fake();
  t.after(() => plug.stop());
  const client = clientOf(plug);
  const results = await Promise.all([client.getState(), client.getPower(), client.setState(false)]);
  assert.deepEqual(results, [true, 3.43, undefined]);
  // A single login: the second request waited for the session of the first.
  assert.equal(plug.requests.filter((request) => request.action === 'Login').length, 2);
});

test('no plug, a hung plug, another protocol', async (t) => {
  const plug = await fake();
  const port = plug.port;
  await plug.stop();
  await assert.rejects(
    new HnapClient({ host: '127.0.0.1', port, pin: PIN, timeoutMs: 500 }).login(),
    {
      code: 'unreachable',
    },
  );

  const hung = await fake();
  hung.mute = true;
  t.after(() => hung.stop());
  await assert.rejects(clientOf(hung, PIN, { timeoutMs: 200 }).getState(), { code: 'unreachable' });

  const recent = await fake({ model: 'DSP-W215', websocketOnly: true });
  t.after(() => recent.stop());
  await assert.rejects(clientOf(recent).login(), { code: 'unsupported' });
});
