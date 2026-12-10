// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): every D-Link plug at a
// glance, with its state and the power it draws (models with a meter), or
// "not answering", and an "All off" button (leaving home, bedtime). The
// status list shows the names given in Gladys; the button can be hidden in the
// widget settings.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from './hub.js';
import { ACTION_TEXT, ActionFailure } from './texts.js';

export const MAX_ROWS = 10;
export const ALL_OFF = 'all_off';

export const TEXT = {
  on: { en: 'On', fr: 'Allumée', de: 'An', es: 'Encendido' },
  off: { en: 'Off', fr: 'Éteinte', de: 'Aus', es: 'Apagado' },
  unknown: { en: 'Unknown', fr: 'Inconnu', de: 'Unbekannt', es: 'Desconocido' },
  offline: { en: 'Not answering', fr: 'Ne répond pas', de: 'Antwortet nicht', es: 'No responde' },
  allOff: { en: 'All off', fr: 'Tout éteindre', de: 'Alles aus', es: 'Apagar todo' },
  empty: {
    en: 'No D-Link plug added yet: add them from the Discovery tab of the integration.',
    fr: "Aucune prise D-Link ajoutée : ajoutez-les depuis l'onglet Découverte de l'intégration.",
    de: 'Noch keine D-Link-Steckdose hinzugefügt: Füge sie im Tab „Entdecken“ der Integration hinzu.',
    es: 'Ningún enchufe D-Link añadido: añádalos desde la pestaña Descubrir de la integración.',
  },
  turnedOff: {
    en: (done, total) => `${done} of ${total} plug(s) turned off.`,
    fr: (done, total) => `${done} prise(s) sur ${total} éteinte(s).`,
    de: (done, total) => `${done} von ${total} Steckdose(n) ausgeschaltet.`,
    es: (done, total) => `${done} de ${total} enchufe(s) apagado(s).`,
  },
};

const pick = (text, language) => text[language] ?? text.en;

/** The plugs a widget instance shows: the chosen ones, or every added one. */
export function selectedRecords(hub, settings = {}) {
  const records = hub.createdRecords();
  const chosen = Array.isArray(settings.devices) ? settings.devices : [];
  if (chosen.length === 0) {
    return records;
  }
  return records.filter((record) => chosen.includes(hub.externalIdOf(record)));
}

const watts = (value, language) =>
  `${new Intl.NumberFormat(language, { maximumFractionDigits: value < 10 ? 1 : 0 }).format(value)} W`;

function row(hub, record, language) {
  let value = pick(TEXT.unknown, language);
  let color = WIDGET_COLORS.NEUTRAL;
  let icon = 'power';
  if (record.online === false) {
    value = pick(TEXT.offline, language);
    color = WIDGET_COLORS.DANGER;
    icon = 'wifi-off';
  } else if (typeof record.on === 'boolean') {
    value = pick(record.on ? TEXT.on : TEXT.off, language);
    color = record.on ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL;
    if (record.on && record.caps.power && Number.isFinite(record.power)) {
      value = `${value} · ${watts(record.power, language)}`;
      icon = 'zap';
    }
  }
  return { label: hub.displayName(record).slice(0, 40), value, color, icon };
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(hub, { settings = {}, language = 'en' } = {}) {
      const records = selectedRecords(hub, settings);
      if (records.length === 0) {
        return {
          ttl_seconds: 300,
          components: [{ type: 'text', variant: 'body', text: pick(TEXT.empty, language) }],
        };
      }
      const components = [
        {
          type: 'status',
          items: records.slice(0, MAX_ROWS).map((record) => row(hub, record, language)),
        },
      ];
      if (settings.show_all_off !== false) {
        components.push({
          type: 'button',
          label: pick(TEXT.allOff, language),
          icon: 'power',
          style: 'secondary',
          action: { key: ALL_OFF, confirm: true },
        });
      }
      return { ttl_seconds: 60, components };
    },

    async action(hub, actionKey, _params, { settings = {} } = {}) {
      if (actionKey !== ALL_OFF) {
        throw new ActionFailure(ACTION_TEXT.failed);
      }
      // The plugs the widget shows, not more.
      const { done, total } = await hub.allOff(selectedRecords(hub, settings).slice(0, MAX_ROWS));
      return Object.fromEntries(
        Object.entries(TEXT.turnedOff).map(([lang, render]) => [lang, render(done, total)]),
      );
    },
  },
};
