// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake D-Link plugs (real HTTP
// servers on the loopback interface speaking HNAP, tools/fake-hnap.mjs)
// announced through the fake core's mDNS results, with the integration wired
// on top through registerHandlers. The hub's clock does not run: tests call
// `world.hub.tick()` and move `world.clock.now`.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { FakeHnapPlug } from '../../tools/fake-hnap.mjs';

// The integration logs its lifecycle; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const PIN = '123456';

/** A started fake plug. */
export function fake(options) {
  return new FakeHnapPlug({ pin: PIN, ...options }).start();
}

/** One fake per model: a DSP-W215 (meter, thermometer) and a DSP-W110. */
export async function allFakes() {
  return [
    await fake({ model: 'DSP-W215', mac: '00:00:5E:00:53:01', name: 'Living room' }),
    await fake({ model: 'DSP-W110', mac: '00:00:5E:00:53:02', name: 'DSP-W110', pin: '654321' }),
  ];
}

/** A logger that records what it is given. */
export function recordingLogger() {
  const lines = [];
  const at =
    (level) =>
    (...args) =>
      lines.push({ level, text: args.map(String).join(' ') });
  return {
    lines,
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    child: () => recordingLogger(),
  };
}

/**
 * @param {object} [options]
 * @param {FakeHnapPlug[]} [options.devices] started fake plugs
 * @param {boolean} [options.scan] whether the core's mDNS browse finds them
 * @param {object} [options.config] raw integration config
 */
export async function createWorld({
  devices = [],
  scan = true,
  config = { language: 'en', pins: `${PIN}, 654321` },
  connect = true,
  timings = {},
  logger,
} = {}) {
  const gladys = createFakeGladys({
    config,
    scanResults: { mdns: scan ? devices.map((device) => device.mdnsRecord()) : [] },
  });
  const clock = { now: 1_700_000_000_000 };
  const app = registerHandlers(gladys, {
    timers: false,
    timings,
    now: () => clock.now,
    logger,
    requestTimeoutMs: 500,
  });
  const world = {
    gladys,
    fake: gladys.fake,
    app,
    hub: app.hub,
    clock,
    devices,
    async stop() {
      await app.stop();
      await gladys.disconnect().catch(() => {});
      await Promise.all(devices.map((device) => device.stop()));
    },
  };
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

/** The user adds every discovered plug in Gladys. */
export async function addAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(structuredClone(device));
  }
}

/** The device of Gladys for a fake plug (by MAC). */
export function deviceOf(world, plug) {
  const id = plug.mac.toLowerCase().replace(/:/g, '');
  return world.fake.discoveredDevices.find((device) => device.external_id.endsWith(`:dlink:${id}`));
}

export function featureOf(device, key) {
  return device.features.find((feature) => feature.external_id.endsWith(`:${key}`));
}
