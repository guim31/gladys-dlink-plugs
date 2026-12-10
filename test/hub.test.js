// The integration end to end: fake plugs speaking HNAP on the loopback
// interface, the SDK's fake Gladys, the hub's clock driven by hand.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, parseHost, parsePins } from '../src/config.js';
import { HUB_TIMINGS } from '../src/hub.js';
import { TRIGGERS } from '../src/triggers.js';
import {
  addAll,
  allFakes,
  createWorld,
  deviceOf,
  fake,
  featureOf,
  PIN,
  recordingLogger,
} from './helpers/world.js';

const POLL_MS = 30 * 1000;

async function readyWorld(options = {}) {
  const plug = await fake(options.plug);
  const world = await createWorld({ devices: [plug], ...options.world });
  await addAll(world);
  return { world, plug, device: deviceOf(world, plug) };
}

test('configuration: addresses, PIN codes, interval and language', () => {
  assert.deepEqual(parseHost('http://192.168.001.20/HNAP1/'), { host: '192.168.1.20', port: 80 });
  assert.deepEqual(parseHost('plug.lan:8080'), { host: 'plug.lan', port: 8080 });
  assert.equal(parseHost('300.1.1.1'), null);
  assert.deepEqual(parsePins(' 123456,654321;123456  000111 '), ['123456', '654321', '000111']);
  const config = normalizeConfig({ hosts: '192.0.2.10, nope!, 192.0.2.10', poll_interval: '7' });
  assert.deepEqual(config, {
    hosts: [{ host: '192.0.2.10', port: 80 }],
    invalidHosts: ['nope!'],
    pins: [],
    pollSeconds: 30,
    language: 'fr',
  });
});

test('plugs announced by mDNS are opened with their own PIN and published', async (t) => {
  const devices = await allFakes();
  const world = await createWorld({ devices });
  t.after(() => world.stop());
  assert.deepEqual(world.fake.scans, [{ type: 'mdns', timeout_seconds: 5 }]);
  const [w215, w110] = devices.map((plug) => deviceOf(world, plug));
  assert.equal(w215.name, 'Living room');
  assert.equal(w215.external_id, 'ext:test-integration:dlink:00005e005301');
  assert.deepEqual(
    w215.features.map((feature) => feature.external_id.split(':').pop()),
    ['socket', 'power', 'energy', 'temperature'],
  );
  assert.equal(w215.should_poll, false);
  assert.deepEqual(
    w215.params.find((param) => param.name === 'MAC'),
    { name: 'MAC', value: '00005e005301' },
  );
  // The W110 names itself after its model: the default name is used.
  assert.equal(w110.name, 'D-Link plug DSP-W110');
  assert.deepEqual(
    w110.features.map((feature) => feature.external_id.split(':').pop()),
    ['socket'],
  );
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('a typed address works without mDNS; an address no PIN opens is reported', async (t) => {
  const good = await fake();
  const locked = await fake({ mac: '00:00:5E:00:53:09', pin: '999999' });
  const world = await createWorld({
    devices: [good, locked],
    scan: false,
    config: {
      language: 'en',
      pins: PIN,
      hosts: `127.0.0.1:${good.port}, 127.0.0.1:${locked.port}, 127.0.0.1:1`,
    },
  });
  t.after(() => world.stop());
  assert.equal(world.fake.discoveredDevices.length, 1);
  // Search right away: the locked plug refused a code less than 30 s ago.
  const early = await world.fake.action('search', {});
  assert.match(early.data.message.en, /Trying the PIN codes, one every 30 seconds per plug/);
  world.clock.now += HUB_TIMINGS.pinRetryMs;
  const ack = await world.fake.action('search', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.en, /1 plug\(s\), 1 answering: Living room\./);
  assert.match(
    ack.data.message.en,
    new RegExp(`No PIN code matches: 127\\.0\\.0\\.1:${locked.port}\\.`),
  );
  assert.match(ack.data.message.fr, /Sans réponse : 127\.0\.0\.1:1\./);
  // The automatic searches do not try the PIN codes again on the locked plug.
  const logins = locked.requests.filter((request) => request.action === 'Login').length;
  await world.hub.discover();
  assert.equal(locked.requests.filter((request) => request.action === 'Login').length, logins);
});

test('the search fails in red without PIN code or without plug', async (t) => {
  const world = await createWorld({ config: { language: 'en' } });
  t.after(() => world.stop());
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.de, /PIN-Code/);
  assert.deepEqual(world.fake.scans, []);
  const noPin = await world.fake.action('search', {});
  assert.equal(noPin.success, false);
  assert.match(noPin.error.fr, /code PIN/);

  await world.fake.configUpdated({ language: 'en', pins: PIN });
  const none = await world.fake.action('search', {});
  assert.equal(none.success, false);
  assert.match(none.error.es, /No se ha encontrado ningún enchufe D-Link/);
  assert.match(world.fake.connectionStatus.message.en, /No D-Link plug found/);
});

test('a recent DSP-W115 (other protocol) is reported as not supported', async (t) => {
  const recent = await fake({ websocketOnly: true });
  const world = await createWorld({ devices: [recent] });
  t.after(() => world.stop());
  const ack = await world.fake.action('search', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /Not supported \(recent DSP-W115\/W118 firmware/);
});

test('added plugs are read on the hub clock; only changes are published', async (t) => {
  const logger = recordingLogger();
  const { world, plug, device } = await readyWorld({ world: { logger } });
  t.after(() => world.stop());
  // onDeviceCreated read the plug at once.
  assert.equal(world.fake.lastState(featureOf(device, 'socket').external_id), 1);
  assert.equal(world.fake.lastState(featureOf(device, 'power').external_id), 3.4);
  assert.equal(world.fake.lastState(featureOf(device, 'energy').external_id), 1.306);
  assert.equal(world.fake.lastState(featureOf(device, 'temperature').external_id), 41);
  assert.ok(world.fake.widgetRefreshes.includes('plugs_overview'));

  const published = world.fake.states.length;
  world.clock.now += 5000;
  await world.hub.tick();
  assert.equal(world.fake.states.length, published, 'not due yet');
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.equal(world.fake.states.length, published, 'nothing changed');

  plug.power = 120.04;
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.equal(world.fake.lastState(featureOf(device, 'power').external_id), 120);
  assert.equal(world.fake.states.length, published + 1);
  // A normal cycle writes nothing at info level.
  const before = logger.lines.filter((line) => line.level === 'info').length;
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.equal(logger.lines.filter((line) => line.level === 'info').length, before);
});

test('Gladys switches the socket; the power is read again on the next beat', async (t) => {
  const { world, plug, device } = await readyWorld();
  t.after(() => world.stop());
  const socket = featureOf(device, 'socket');
  const ack = await world.fake.setValue(device, socket, 0);
  assert.equal(ack.success, true, ack.error);
  assert.equal(plug.on, false);
  assert.equal(world.fake.lastState(socket.external_id), 0);
  // No stale watts after turning off.
  assert.equal(world.fake.lastState(featureOf(device, 'power').external_id), 0);
  world.clock.now += 5000;
  await world.hub.tick();
  assert.equal(world.fake.lastState(featureOf(device, 'power').external_id), 0);

  await plug.stop();
  const failed = await world.fake.setValue(device, socket, 1);
  assert.equal(failed.success, false);
  assert.match(failed.error.fr, /La prise ne répond pas/);
});

test('a plug that stops answering: triggers, transports, status, then back', async (t) => {
  const logger = recordingLogger();
  const { world, plug, device } = await readyWorld({ world: { logger } });
  t.after(() => world.stop());
  const port = plug.port;
  await plug.stop();

  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.deepEqual(world.fake.sceneEvents, [], 'one missed reading is not enough');
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.deepEqual(world.fake.sceneEvents, [
    { key: TRIGGERS.OFFLINE, data: { device: device.external_id, name: 'Living room' } },
  ]);
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
  assert.match(world.fake.connectionStatus.message.en, /No D-Link plug answers/);
  assert.equal(logger.lines.filter((line) => /does not answer/.test(line.text)).length, 1);

  // Still silent: no new trigger, no new line.
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.equal(world.fake.sceneEvents.length, 1);
  assert.equal(logger.lines.filter((line) => /does not answer/.test(line.text)).length, 1);

  plug.requestedPort = port;
  await plug.start();
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.deepEqual(world.fake.sceneEvents.at(-1), {
    key: TRIGGERS.ONLINE,
    data: { device: device.external_id, name: 'Living room' },
  });
  assert.equal(world.fake.transports.at(-1).transport, 'local');
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('a plug that moved (DHCP) is found again by its MAC address', async (t) => {
  const { world, plug, device } = await readyWorld();
  t.after(() => world.stop());
  await plug.stop();
  world.clock.now += POLL_MS;
  await world.hub.tick();
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.equal(world.fake.sceneEvents.at(-1).key, TRIGGERS.OFFLINE);

  // Same plug, new port (a new address), announced again.
  plug.requestedPort = 0;
  await plug.start();
  world.fake.scanResults.mdns = [plug.mdnsRecord()];
  world.clock.now += HUB_TIMINGS.rescanMs;
  await world.hub.tick();
  const moved = deviceOf(world, plug);
  assert.equal(moved.external_id, device.external_id);
  assert.equal(moved.params.find((param) => param.name === 'PORT').value, String(plug.port));
  world.clock.now += POLL_MS;
  await world.hub.tick();
  assert.equal(world.fake.sceneEvents.at(-1).key, TRIGGERS.ONLINE);
});

test('after a restart, an added plug that does not answer stays published as it was', async (t) => {
  const { world, plug, device } = await readyWorld();
  await plug.stop();
  await world.stop();
  const restarted = await createWorld({ devices: [], scan: false });
  t.after(() => restarted.stop());
  await restarted.fake.deviceCreated(structuredClone(device));
  await restarted.hub.discover();
  const again = restarted.fake.discoveredDevices[0];
  assert.equal(again.external_id, device.external_id);
  assert.deepEqual(
    again.features.map((feature) => feature.external_id),
    device.features.map((feature) => feature.external_id),
  );
});

test('onPoll reads the plug, should Gladys poll it anyway', async (t) => {
  const { world, plug, device } = await readyWorld();
  t.after(() => world.stop());
  plug.on = false;
  const ack = await world.fake.poll(device);
  assert.equal(ack.success, true);
  assert.equal(world.fake.lastState(featureOf(device, 'socket').external_id), 0);
});

test('a plug down when the integration starts is opened as soon as it answers', async (t) => {
  const { world, plug, device } = await readyWorld();
  const port = plug.port;
  await world.stop();
  const restarted = await createWorld({ devices: [], scan: false });
  t.after(async () => {
    await restarted.stop();
    await plug.stop();
  });
  await restarted.fake.deviceCreated(structuredClone(device));
  plug.requestedPort = port;
  await plug.start();
  plug.on = false;
  restarted.clock.now += POLL_MS;
  await restarted.hub.tick();
  assert.equal(restarted.fake.lastState(featureOf(device, 'socket').external_id), 0);
  const ack = await restarted.fake.setValue(device, featureOf(device, 'socket'), 1);
  assert.equal(ack.success, true, ack.error);
  assert.equal(plug.on, true);
});

test('new PIN codes saved during a search are not lost', async (t) => {
  const plug = await fake({ pin: '999999' });
  const world = await createWorld({
    devices: [plug],
    config: { language: 'en', pins: '111111' },
  });
  t.after(() => world.stop());
  assert.equal(world.fake.discoveredDevices.length, 0);
  const running = world.hub.discover({ retryPins: true });
  await world.fake.configUpdated({ language: 'en', pins: '999999' });
  await running;
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.equal(world.hub.noPin.size, 0);
});

test('one PIN code per plug and per search, with a delay after a refusal', async (t) => {
  const first = await fake({ mac: '00:00:5E:00:53:01', pin: '111111' });
  const second = await fake({ mac: '00:00:5E:00:53:02', pin: '333333', name: 'Hall' });
  const world = await createWorld({
    devices: [first, second],
    config: { language: 'en', pins: '111111, 222222, 333333' },
  });
  t.after(() => world.stop());
  const refusals = (plug) =>
    plug.requests.filter((request) => request.action === 'Login').length / 2 -
    (deviceOf(world, plug) ? 1 : 0);
  // First search: the first plug opens with the first code, the second
  // refuses it and is left alone.
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.equal(refusals(second), 1);
  // Before the delay: nothing more is tried.
  world.clock.now += 5000;
  await world.hub.tick();
  assert.equal(refusals(second), 1);
  // After it: one more code (refused), then the right one.
  world.clock.now += HUB_TIMINGS.pinRetryMs;
  await world.hub.tick();
  assert.equal(refusals(second), 2);
  assert.equal(world.fake.discoveredDevices.length, 1);
  world.clock.now += HUB_TIMINGS.pinRetryMs;
  await world.hub.tick();
  assert.equal(world.fake.discoveredDevices.length, 2);
  assert.equal(refusals(second), 2);
  // The code that opened it is remembered: a new search uses it at once.
  const logins = second.requests.length;
  await world.hub.discover({ retryPins: true });
  assert.equal(second.requests.filter((r, i) => i >= logins && r.action === 'Login').length, 0);
});

test('a plug that took the address of another one is not driven in its place', async (t) => {
  const lamp = await fake({ mac: '00:00:5E:00:53:01', name: 'Lamp' });
  const world = await createWorld({ devices: [lamp] });
  t.after(() => world.stop());
  await addAll(world);
  const device = deviceOf(world, lamp);
  const port = lamp.port;
  await lamp.stop();
  // Another plug, same PIN, now answers at the lamp's address.
  const heater = await fake({ mac: '00:00:5E:00:53:07', name: 'Heater', on: false, port });
  t.after(() => heater.stop());
  // The first try may fall on the dead connection of the lamp; the second
  // reaches the heater, which logs in with the same PIN but is not the lamp.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const ack = await world.fake.setValue(device, featureOf(device, 'socket'), 1);
    assert.equal(ack.success, false);
    assert.match(ack.error.en, /does not answer/);
  }
  assert.ok(heater.requests.some((request) => request.action === 'GetDeviceSettings'));
  assert.equal(heater.on, false);
  assert.equal(world.hub.rescanWanted, true);
});

test('two plugs that swapped their addresses are each found again', async (t) => {
  const [lamp, heater] = await allFakes();
  const world = await createWorld({ devices: [lamp, heater] });
  t.after(() => world.stop());
  await addAll(world);
  const lampDevice = deviceOf(world, lamp);
  const [lampPort, heaterPort] = [lamp.port, heater.port];
  await Promise.all([lamp.stop(), heater.stop()]);
  // After a power cut, DHCP gives each plug the address of the other.
  lamp.requestedPort = heaterPort;
  heater.requestedPort = lampPort;
  await lamp.start();
  await heater.start();
  world.fake.scanResults.mdns = [lamp.mdnsRecord(), heater.mdnsRecord()];
  for (let beat = 0; beat < 4; beat += 1) {
    world.clock.now += HUB_TIMINGS.retrySearchMs;
    await world.hub.tick();
  }
  const port = (plug) => deviceOf(world, plug).params.find((param) => param.name === 'PORT').value;
  assert.equal(port(lamp), String(heaterPort));
  assert.equal(port(heater), String(lampPort));
  lamp.on = true;
  heater.on = true;
  const ack = await world.fake.setValue(lampDevice, featureOf(lampDevice, 'socket'), 0);
  assert.equal(ack.success, true);
  assert.equal(lamp.on, false);
  assert.equal(heater.on, true);
});

test('a plug gone for good never lends its address to another one', async (t) => {
  const [lamp, heater] = await allFakes();
  const world = await createWorld({ devices: [lamp, heater] });
  t.after(() => world.stop());
  await addAll(world);
  const lampDevice = deviceOf(world, lamp);
  const lampPort = lamp.port;
  await Promise.all([lamp.stop(), heater.stop()]);
  // The lamp is unplugged; the heater gets its address.
  heater.requestedPort = lampPort;
  await heater.start();
  world.fake.scanResults.mdns = [heater.mdnsRecord()];
  // The first search may fall on the dead connection of the lamp.
  await world.hub.discover({ retryPins: true });
  await world.hub.discover({ retryPins: true });
  const heaterDevice = deviceOf(world, heater);
  assert.equal(heaterDevice.params.find((param) => param.name === 'PORT').value, String(lampPort));
  heater.on = false;
  for (let beat = 0; beat < 3; beat += 1) {
    world.clock.now += POLL_MS;
    await world.hub.tick();
    const ack = await world.fake.setValue(lampDevice, featureOf(lampDevice, 'socket'), 1);
    assert.equal(ack.success, false);
    assert.equal(heater.on, false);
  }
  // The heater itself is still driven.
  const ack = await world.fake.setValue(heaterDevice, featureOf(heaterDevice, 'socket'), 1);
  assert.equal(ack.success, true);
  assert.equal(heater.on, true);
});

test('a plug that refused a code then went away does not make the hub search in a loop', async (t) => {
  const plug = await fake({ mac: '00:00:5E:00:53:02', pin: '333333' });
  const world = await createWorld({
    devices: [plug],
    config: { language: 'en', pins: '111111, 333333' },
  });
  t.after(() => world.stop());
  await plug.stop();
  world.fake.scanResults.mdns = [];
  let scans = 0;
  const scan = world.gladys.scanNetwork.bind(world.gladys);
  world.gladys.scanNetwork = (...args) => {
    scans += 1;
    return scan(...args);
  };
  for (let beat = 0; beat < 20; beat += 1) {
    world.clock.now += HUB_TIMINGS.tickMs + HUB_TIMINGS.pinRetryMs;
    await world.hub.tick();
  }
  assert.ok(scans <= 2, `${scans} searches`);
});
