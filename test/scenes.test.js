// Scene actions: success in green (resolved outputs), failure in red (an
// error in the four languages).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addAll, createWorld, deviceOf, fake } from './helpers/world.js';

test('toggle: off when on, on when off, read from the plug first', async (t) => {
  const plug = await fake({ on: true });
  const world = await createWorld({ devices: [plug] });
  t.after(() => world.stop());
  await addAll(world);
  const device = deviceOf(world, plug).external_id;
  assert.deepEqual(await world.fake.sceneAction('toggle', { device }), {
    success: true,
    data: { outputs: { on: false } },
  });
  assert.equal(plug.on, false);
  // Switched from its button meanwhile: toggle reads it, it does not guess.
  plug.on = true;
  assert.deepEqual((await world.fake.sceneAction('toggle', { device })).data.outputs, {
    on: false,
  });
  assert.deepEqual((await world.fake.sceneAction('toggle', { device })).data.outputs, { on: true });
});

test('toggle: an unknown or silent plug fails with a translated error', async (t) => {
  const plug = await fake();
  const world = await createWorld({ devices: [plug] });
  t.after(() => world.stop());
  await addAll(world);
  const unknown = await world.fake.sceneAction('toggle', {
    device: 'ext:test-integration:dlink:none',
  });
  assert.equal(unknown.success, false);
  assert.match(unknown.error.fr, /inconnue/);
  await plug.stop();
  const silent = await world.fake.sceneAction('toggle', {
    device: deviceOf(world, plug).external_id,
  });
  assert.equal(silent.success, false);
  assert.match(silent.error.es, /no responde/);
});
