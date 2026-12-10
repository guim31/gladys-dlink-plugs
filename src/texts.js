// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, the report of the Search action, the errors of the
// commands and actions. Four languages, the four of the Gladys interface;
// German says "du", Spanish "usted". test/i18n.test.js checks every table.
//
// Gladys shows in green what a handler returns and in red what it throws:
// every failure throws an ActionFailure carrying the four languages.
// -----------------------------------------------------------------------------

export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Shown by Gladys under the integration name when it is not connected.
export const CONNECTION_TEXT = {
  noPin: {
    en: 'Enter the PIN code printed under each D-Link plug in the configuration.',
    fr: 'Saisissez dans la configuration le code PIN imprimé sous chaque prise D-Link.',
    de: 'Gib in der Konfiguration den PIN-Code ein, der unter jeder D-Link-Steckdose steht.',
    es: 'Introduzca en la configuración el código PIN impreso debajo de cada enchufe D-Link.',
  },
  noDevice: {
    en: 'No D-Link plug found. Check that it is on the same network as Gladys, or enter its IP address.',
    fr: "Aucune prise D-Link trouvée. Vérifiez qu'elle est sur le même réseau que Gladys, ou saisissez son adresse IP.",
    de: 'Keine D-Link-Steckdose gefunden. Prüfe, ob sie im selben Netzwerk wie Gladys ist, oder gib ihre IP-Adresse ein.',
    es: 'No se ha encontrado ningún enchufe D-Link. Compruebe que está en la misma red que Gladys o introduzca su dirección IP.',
  },
  noAnswer: {
    en: 'No D-Link plug answers.',
    fr: 'Aucune prise D-Link ne répond.',
    de: 'Keine D-Link-Steckdose antwortet.',
    es: 'Ningún enchufe D-Link responde.',
  },
};

// Errors of the commands, scene actions and widget buttons.
export const ACTION_TEXT = {
  unknownDevice: {
    en: 'Unknown D-Link plug: run a search, then add it in Gladys.',
    fr: 'Prise D-Link inconnue : lancez une recherche, puis ajoutez-la dans Gladys.',
    de: 'Unbekannte D-Link-Steckdose: Starte eine Suche und füge sie dann in Gladys hinzu.',
    es: 'Enchufe D-Link desconocido: inicie una búsqueda y luego añádalo en Gladys.',
  },
  unreachable: {
    en: 'The plug does not answer: check that it is plugged in and on the Wi-Fi.',
    fr: "La prise ne répond pas : vérifiez qu'elle est branchée et connectée au Wi-Fi.",
    de: 'Die Steckdose antwortet nicht: Prüfe, ob sie eingesteckt und mit dem WLAN verbunden ist.',
    es: 'El enchufe no responde: compruebe que está enchufado y conectado al Wi-Fi.',
  },
  auth: {
    en: 'The plug refuses the PIN code: check the PIN codes in the configuration.',
    fr: 'La prise refuse le code PIN : vérifiez les codes PIN de la configuration.',
    de: 'Die Steckdose lehnt den PIN-Code ab: Prüfe die PIN-Codes in der Konfiguration.',
    es: 'El enchufe rechaza el código PIN: compruebe los códigos PIN de la configuración.',
  },
  failed: {
    en: 'The plug did not accept the command.',
    fr: "La prise n'a pas accepté la commande.",
    de: 'Die Steckdose hat den Befehl nicht angenommen.',
    es: 'El enchufe no ha aceptado la orden.',
  },
  noDevice: {
    en: 'No D-Link plug added in Gladys.',
    fr: 'Aucune prise D-Link ajoutée dans Gladys.',
    de: 'Keine D-Link-Steckdose in Gladys hinzugefügt.',
    es: 'Ningún enchufe D-Link añadido en Gladys.',
  },
  noneOff: {
    en: 'No plug could be switched off.',
    fr: "Aucune prise n'a pu être éteinte.",
    de: 'Keine Steckdose konnte ausgeschaltet werden.',
    es: 'No se ha podido apagar ningún enchufe.',
  },
  noPin: CONNECTION_TEXT.noPin,
  noneFound: {
    en: 'No D-Link plug found: check the IP addresses and the PIN codes.',
    fr: 'Aucune prise D-Link trouvée : vérifiez les adresses IP et les codes PIN.',
    de: 'Keine D-Link-Steckdose gefunden: Prüfe die IP-Adressen und die PIN-Codes.',
    es: 'No se ha encontrado ningún enchufe D-Link: compruebe las direcciones IP y los códigos PIN.',
  },
};

/** The error an HnapError becomes for the user. */
export function failureOf(err) {
  if (err instanceof ActionFailure) {
    return err;
  }
  if (err?.code === 'unreachable' || err?.code === 'moved') {
    return new ActionFailure(ACTION_TEXT.unreachable);
  }
  if (err?.code === 'auth') {
    return new ActionFailure(ACTION_TEXT.auth);
  }
  return new ActionFailure(ACTION_TEXT.failed);
}

const MAX_LISTED = 8;

// The pieces of the Search report, one table per language.
export const SEARCH_TEXT = {
  en: {
    pending: (list) => `Trying the PIN codes, one every 30 seconds per plug: ${list}.`,
    count: (total, reachable) => `${total} plug(s), ${reachable} answering:`,
    unreachable: 'not answering',
    noPin: (list) => `No PIN code matches: ${list}.`,
    unsupported: (list) =>
      `Not supported (recent DSP-W115/W118 firmware, other protocol): ${list}.`,
    unidentified: (list) => `Not answering: ${list}.`,
    unavailable: 'Automatic discovery through Gladys is unavailable: enter the IP addresses.',
    busy: 'A search has just run: automatic discovery is available again in 10 seconds.',
    ignored: (list) => `Ignored addresses: ${list}.`,
  },
  fr: {
    pending: (list) => `Essai des codes PIN, un toutes les 30 secondes par prise : ${list}.`,
    count: (total, reachable) => `${total} prise(s), ${reachable} répond(ent) :`,
    unreachable: 'ne répond pas',
    noPin: (list) => `Aucun code PIN ne correspond : ${list}.`,
    unsupported: (list) =>
      `Non prises en charge (DSP-W115/W118 à micrologiciel récent, autre protocole) : ${list}.`,
    unidentified: (list) => `Sans réponse : ${list}.`,
    unavailable:
      'La découverte automatique par Gladys est indisponible : saisissez les adresses IP.',
    busy: 'Une recherche vient de tourner : la découverte automatique est de nouveau possible dans 10 secondes.',
    ignored: (list) => `Adresses ignorées : ${list}.`,
  },
  de: {
    pending: (list) => `PIN-Codes werden getestet, einer alle 30 Sekunden pro Steckdose: ${list}.`,
    count: (total, reachable) => `${total} Steckdose(n), ${reachable} antworten:`,
    unreachable: 'antwortet nicht',
    noPin: (list) => `Kein PIN-Code passt: ${list}.`,
    unsupported: (list) =>
      `Nicht unterstützt (DSP-W115/W118 mit neuer Firmware, anderes Protokoll): ${list}.`,
    unidentified: (list) => `Keine Antwort: ${list}.`,
    unavailable:
      'Die automatische Erkennung über Gladys ist nicht verfügbar: Gib die IP-Adressen ein.',
    busy: 'Gerade lief eine Suche: Die automatische Erkennung ist in 10 Sekunden wieder möglich.',
    ignored: (list) => `Ignorierte Adressen: ${list}.`,
  },
  es: {
    pending: (list) => `Probando los códigos PIN, uno cada 30 segundos por enchufe: ${list}.`,
    count: (total, reachable) => `${total} enchufe(s), ${reachable} responde(n):`,
    unreachable: 'no responde',
    noPin: (list) => `Ningún código PIN coincide: ${list}.`,
    unsupported: (list) =>
      `No compatibles (DSP-W115/W118 con firmware reciente, otro protocolo): ${list}.`,
    unidentified: (list) => `Sin respuesta: ${list}.`,
    unavailable:
      'El descubrimiento automático a través de Gladys no está disponible: introduzca las direcciones IP.',
    busy: 'Acaba de realizarse una búsqueda: el descubrimiento automático vuelve a estar disponible en 10 segundos.',
    ignored: (list) => `Direcciones ignoradas: ${list}.`,
  },
};

const list = (items) =>
  items.length > MAX_LISTED ? `${items.slice(0, MAX_LISTED).join(', ')}, …` : items.join(', ');

/**
 * The Search report, in the four languages. Throws when nothing usable was
 * found (red in Gladys), resolves the report otherwise (green).
 * @param {{ devices: Array<{ name, address, reachable }>, noPin: string[], pinPending: string[],
 *   unsupported: string[], unidentified: string[], scan: 'ok'|'unavailable'|'busy',
 *   invalidHosts: string[], pins: number }} summary
 */
export function searchMessage(summary) {
  if (summary.pins === 0) {
    throw new ActionFailure(ACTION_TEXT.noPin);
  }
  const message = {};
  for (const [lang, text] of Object.entries(SEARCH_TEXT)) {
    const parts = [];
    if (summary.devices.length === 0) {
      parts.push(ACTION_TEXT.noneFound[lang]);
    } else {
      const reachable = summary.devices.filter((device) => device.reachable).length;
      const lines = summary.devices
        .slice(0, MAX_LISTED)
        .map((device) => `${device.name}${device.reachable ? '' : ` (${text.unreachable})`}`);
      parts.push(`${text.count(summary.devices.length, reachable)} ${lines.join(', ')}.`);
    }
    if (summary.noPin.length > 0) {
      parts.push(text.noPin(list(summary.noPin)));
    }
    if (summary.pinPending?.length > 0) {
      parts.push(text.pending(list(summary.pinPending)));
    }
    if (summary.unsupported.length > 0) {
      parts.push(text.unsupported(list(summary.unsupported)));
    }
    if (summary.unidentified.length > 0) {
      parts.push(text.unidentified(list(summary.unidentified)));
    }
    if (summary.scan === 'unavailable') {
      parts.push(text.unavailable);
    } else if (summary.scan === 'busy') {
      parts.push(text.busy);
    }
    if (summary.invalidHosts.length > 0) {
      parts.push(text.ignored(list(summary.invalidHosts)));
    }
    message[lang] = parts.join(' ');
  }
  if (summary.devices.length === 0 && !(summary.pinPending?.length > 0)) {
    throw new ActionFailure(message);
  }
  return message;
}
