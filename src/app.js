// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake) and
// returns the hub, so index.js stays a few lines and the tests drive the very
// same wiring.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { PlugHub, WIDGET_KEY } from './hub.js';
import { SCENE_ACTIONS } from './scenes.js';
import { ActionFailure, INIT_FAILED, searchMessage } from './texts.js';
import { WIDGETS } from './widgets.js';

const logger = createLogger({ name: 'dlink-app' });

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams: timers, timings, now, logger, requestTimeoutMs
 */
export function registerHandlers(gladys, options = {}) {
  const hub = new PlugHub({
    gladys,
    timers: options.timers ?? true,
    timings: options.timings,
    now: options.now,
    logger: options.logger,
    requestTimeoutMs: options.requestTimeoutMs,
  });

  // Resolved once the hub has started; every handler waits for it, so a
  // command arriving during the first search is not lost.
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  let started = false;
  const whenReady =
    (fn) =>
    async (...args) => {
      await ready;
      if (!hub.config) {
        // The start failed (configuration unreadable): say it, not a TypeError.
        throw new ActionFailure(INIT_FAILED);
      }
      return fn(...args);
    };

  gladys.on('connected', async () => {
    try {
      const config = normalizeConfig(await gladys.getConfig());
      if (started) {
        // A reconnection (Gladys restarted): re-sync what Gladys may have lost.
        await hub.resync(config);
        return;
      }
      started = true;
      await hub.start(config);
    } catch (err) {
      logger.error('Initialization failed', err);
      await gladys.setConnectionStatus(false, INIT_FAILED).catch(() => {});
    } finally {
      resolveReady();
    }
  });

  gladys.onScanRequest(whenReady(() => hub.discover({ retryPins: true })));

  gladys.onSetValue(whenReady((device, feature, value) => hub.setValue(device, feature, value)));

  // The plugs are published with should_poll: false (the hub's own clock);
  // this only serves a Gladys that would poll anyway.
  gladys.onPoll(
    whenReady(async (device) => {
      const record = hub
        .createdRecords()
        .find((entry) => hub.externalIdOf(entry) === device?.external_id);
      if (record) {
        await hub.read(record);
      }
    }),
  );

  gladys.onDeviceCreated(whenReady(() => hub.onDeviceCreated()));
  gladys.onDeviceUpdated(whenReady(() => hub.onDeviceChanged()));
  gladys.onDeviceDeleted(whenReady(() => hub.onDeviceChanged()));

  gladys.onConfigUpdated(
    whenReady(async (newConfig) => {
      await hub.reconfigure(normalizeConfig(newConfig));
    }),
  );

  gladys.onAction(
    'search',
    whenReady(async () => searchMessage(await hub.discover({ retryPins: true }))),
  );

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(
      key,
      whenReady((fields) => handler(hub, { fields: fields ?? {} })),
    );
  }

  gladys.onWidgetGet(
    WIDGET_KEY,
    whenReady((request) => WIDGETS[WIDGET_KEY].get(hub, request)),
  );
  gladys.onWidgetAction(
    WIDGET_KEY,
    whenReady((actionKey, params, context) =>
      WIDGETS[WIDGET_KEY].action(hub, actionKey, params, context),
    ),
  );

  return {
    hub,
    ready,
    stop: () => hub.stop(),
  };
}
