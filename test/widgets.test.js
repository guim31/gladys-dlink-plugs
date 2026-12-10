// The dashboard widget: content within the core vocabulary and budget, names
// given in Gladys, power of the plugs with a meter, the All off button and
// its errors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { addAll, allFakes, createWorld, deviceOf } from './helpers/world.js';
import { WIDGET_KEY } from '../src/hub.js';

async function readyWorld() {
  const devices = await allFakes();
  const world = await createWorld({ devices });
  await addAll(world);
  return world;
}

test('the widget lists every plug with its state and power, in the user language', async (t) => {
  const world = await readyWorld();
  t.after(() => world.stop());
  const [w215, w110] = world.devices;
  // The name given in Gladys, not the plug's.
  await world.fake.deviceUpdated({ ...deviceOf(world, w215), name: 'Lave-linge' });
  w110.on = false;
  world.clock.now += 60 * 1000;
  await world.hub.tick();

  const { content } = (await world.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'fr' }))
    .data;
  assert.deepEqual(validateWidgetContent(content), []);
  const [status, button] = content.components;
  assert.deepEqual(status.items, [
    { label: 'Lave-linge', value: 'Allumée · 3,4 W', color: 'success', icon: 'zap' },
    { label: 'D-Link plug DSP-W110', value: 'Éteinte', color: 'neutral', icon: 'power' },
  ]);
  assert.equal(button.label, 'Tout éteindre');
  assert.equal(button.action.confirm, true);
});

test('the widget shows a chosen subset, hides the button on request, flags silent plugs', async (t) => {
  const world = await readyWorld();
  t.after(() => world.stop());
  const [w215, w110] = world.devices;
  await w215.stop();
  for (let beat = 0; beat < 2; beat += 1) {
    world.clock.now += 60 * 1000;
    await world.hub.tick();
  }
  const settings = { devices: [deviceOf(world, w215).external_id], show_all_off: false };
  const { content } = (await world.fake.widgetGet(WIDGET_KEY, { settings, language: 'en' })).data;
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components.length, 1);
  assert.deepEqual(content.components[0].items, [
    { label: 'Living room', value: 'Not answering', color: 'danger', icon: 'wifi-off' },
  ]);
  assert.equal(w110.on, true);
});

test('All off turns off every shown plug and says how many', async (t) => {
  const world = await readyWorld();
  t.after(() => world.stop());
  const ack = await world.fake.widgetAction(WIDGET_KEY, 'all_off', {}, { settings: {} });
  assert.equal(ack.success, true, ack.error);
  assert.equal(ack.data.message.en, '2 of 2 plug(s) turned off.');
  assert.ok(world.devices.every((plug) => plug.on === false));

  await world.devices[1].stop();
  world.devices[0].on = true;
  const partial = await world.fake.widgetAction(WIDGET_KEY, 'all_off', {}, { settings: {} });
  assert.equal(partial.data.message.de, '1 von 2 Steckdose(n) ausgeschaltet.');
});

test('All off with no plug, or none answering, fails in red', async (t) => {
  const empty = await createWorld();
  t.after(() => empty.stop());
  const content = (await empty.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'es' })).data
    .content;
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text, /Ningún enchufe D-Link añadido/);
  const none = await empty.fake.widgetAction(WIDGET_KEY, 'all_off', {}, { settings: {} });
  assert.equal(none.success, false);
  assert.match(none.error.fr, /Aucune prise D-Link ajoutée/);

  const world = await readyWorld();
  t.after(() => world.stop());
  await Promise.all(world.devices.map((plug) => plug.stop()));
  const ack = await world.fake.widgetAction(WIDGET_KEY, 'all_off', {}, { settings: {} });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /No plug could be switched off/);
});
