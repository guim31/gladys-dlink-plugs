// -----------------------------------------------------------------------------
// The Gladys device of a D-Link plug:
//   - every model: the socket (switch/binary);
//   - models with a meter (DSP-W215): power drawn (switch/power, W) and
//     energy counter (switch/energy, kWh);
//   - models with a thermometer (DSP-W215): temperature inside the plug
//     (device-temperature-sensor/decimal, °C) — not the room's.
// The capabilities come from the plug's own module list (GetModuleSOAPActions).
//
// The plugs are read by the hub's own clock (src/hub.js): published with
// should_poll: false.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CAT,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'dlink';

export const FEATURES = {
  SOCKET: 'socket',
  POWER: 'power',
  ENERGY: 'energy',
  TEMPERATURE: 'temperature',
};

// Feature names, frozen at creation in Gladys: one table per language.
export const NAMES = {
  en: {
    [FEATURES.SOCKET]: 'On/off',
    [FEATURES.POWER]: 'Power',
    [FEATURES.ENERGY]: 'Energy',
    [FEATURES.TEMPERATURE]: 'Plug temperature',
  },
  fr: {
    [FEATURES.SOCKET]: 'Marche/arrêt',
    [FEATURES.POWER]: 'Puissance',
    [FEATURES.ENERGY]: 'Énergie',
    [FEATURES.TEMPERATURE]: 'Température de la prise',
  },
  de: {
    [FEATURES.SOCKET]: 'Ein/Aus',
    [FEATURES.POWER]: 'Leistung',
    [FEATURES.ENERGY]: 'Energie',
    [FEATURES.TEMPERATURE]: 'Temperatur der Steckdose',
  },
  es: {
    [FEATURES.SOCKET]: 'Encendido/apagado',
    [FEATURES.POWER]: 'Potencia',
    [FEATURES.ENERGY]: 'Energía',
    [FEATURES.TEMPERATURE]: 'Temperatura del enchufe',
  },
};

// Default device name, when the plug has no name of its own (the model follows).
export const PLUG_NAME = {
  en: 'D-Link plug',
  fr: 'Prise D-Link',
  de: 'D-Link-Steckdose',
  es: 'Enchufe D-Link',
};

// Display bounds (Gladys never enforces them on writing): a 16 A socket at
// 230 V, a counter that grows for years, the plug's working range.
export const RANGES = {
  [FEATURES.POWER]: { min: 0, max: 3680 },
  [FEATURES.ENERGY]: { min: 0, max: 1000000 },
  [FEATURES.TEMPERATURE]: { min: -20, max: 100 },
};

function feature(ids, key, language, definition) {
  return {
    name: NAMES[language][key],
    external_id: ids.feature(key),
    read_only: true,
    has_feedback: true,
    keep_history: true,
    ...RANGES[key],
    ...definition,
  };
}

/** The name the plug gives itself, unless it is only its model. */
export function plugName(record, language) {
  const own = typeof record.name === 'string' ? record.name.trim() : '';
  if (own && own.toUpperCase() !== String(record.model ?? '').toUpperCase()) {
    return own.slice(0, 60);
  }
  return `${PLUG_NAME[language]} ${record.model ?? ''}`.trim();
}

/**
 * @param {object} gladys GladysIntegration (for externalIds)
 * @param {{ id, model, name, firmware, mac, host, port, caps }} record
 * @param {string} language feature names
 */
export function buildDevice(gladys, record, language) {
  const ids = gladys.externalIds(DEVICE_TYPE, record.id);
  const features = [
    feature(ids, FEATURES.SOCKET, language, {
      category: CAT.SWITCH,
      type: TYPE.SWITCH.BINARY,
      read_only: false,
      min: 0,
      max: 1,
    }),
  ];
  if (record.caps?.power) {
    features.push(
      feature(ids, FEATURES.POWER, language, {
        category: CAT.SWITCH,
        type: TYPE.SWITCH.POWER,
        unit: UNIT.WATT,
      }),
    );
  }
  if (record.caps?.energy) {
    features.push(
      feature(ids, FEATURES.ENERGY, language, {
        category: CAT.SWITCH,
        type: TYPE.SWITCH.ENERGY,
        unit: UNIT.KILOWATT_HOUR,
      }),
    );
  }
  if (record.caps?.temperature) {
    features.push(
      feature(ids, FEATURES.TEMPERATURE, language, {
        category: CAT.DEVICE_TEMPERATURE_SENSOR,
        // The core has no type table for this category: its devices use
        // the generic `decimal` sensor type.
        type: TYPE.SENSOR.DECIMAL,
        unit: UNIT.CELSIUS,
      }),
    );
  }
  const params = [
    { name: 'IP_ADDRESS', value: record.host },
    { name: 'PORT', value: String(record.port) },
  ];
  if (record.model) {
    params.push({ name: 'MODEL', value: record.model });
  }
  if (record.mac) {
    params.push({ name: 'MAC', value: record.mac });
  }
  if (record.firmware) {
    params.push({ name: 'FIRMWARE', value: record.firmware });
  }
  return {
    name: plugName(record, language),
    external_id: ids.device,
    model: record.model ?? undefined,
    should_poll: false,
    params,
    features,
  };
}

const clamp = (key, value) => Math.min(RANGES[key].max, Math.max(RANGES[key].min, value));

/**
 * The feature states of a plug, from what the hub knows of it.
 * @param {object} gladys
 * @param {{ id, caps, on: boolean|null, power: number|null, energy: number|null,
 *   temperature: number|null }} record
 */
export function statesOf(gladys, record) {
  const ids = gladys.externalIds(DEVICE_TYPE, record.id);
  const states = [];
  if (typeof record.on === 'boolean') {
    states.push({
      device_feature_external_id: ids.feature(FEATURES.SOCKET),
      state: record.on ? 1 : 0,
    });
  }
  const readings = [
    [FEATURES.POWER, record.caps?.power, record.power, 1],
    [FEATURES.ENERGY, record.caps?.energy, record.energy, 3],
    [FEATURES.TEMPERATURE, record.caps?.temperature, record.temperature, 1],
  ];
  for (const [key, offered, value, decimals] of readings) {
    if (offered && Number.isFinite(value)) {
      states.push({
        device_feature_external_id: ids.feature(key),
        state: Number(clamp(key, value).toFixed(decimals)),
      });
    }
  }
  return states;
}

/** The feature key of a feature external id (`…:socket` -> `socket`). */
export function featureKeyOf(externalId) {
  const key = String(externalId ?? '')
    .split(':')
    .pop();
  return Object.values(FEATURES).includes(key) ? key : null;
}
