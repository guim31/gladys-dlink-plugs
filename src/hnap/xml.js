// -----------------------------------------------------------------------------
// The little XML the HNAP protocol needs, without a dependency: the plugs
// answer flat SOAP envelopes (one level of elements under the response, a few
// lists of <string> or <SOAPActions>), and requests are built from fixed
// templates with escaped values.
// -----------------------------------------------------------------------------

export const HNAP_NS = 'http://purenetworks.com/HNAP1/';

/** Escapes a text value for an XML element. */
export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** The SOAP envelope of an HNAP action, `params` being already-built XML. */
export function envelope(action, params = '') {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:xsd="http://www.w3.org/2001/XMLSchema" ' +
    'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${action} xmlns="${HNAP_NS}">${params}</${action}></soap:Body>` +
    '</soap:Envelope>'
  );
}

/** `<Name>value</Name>` for each entry, values escaped. */
export function elements(entries) {
  return Object.entries(entries)
    .map(([name, value]) => `<${name}>${escapeXml(value)}</${name}>`)
    .join('');
}

const tag = (name) => `(?:[A-Za-z_][\\w.-]*:)?${name}`;

/**
 * Text of the first element named `name` (any namespace prefix), unescaped
 * and trimmed; `''` for an empty element, `null` when absent.
 */
export function textOf(xml, name) {
  const source = String(xml ?? '');
  const full = new RegExp(`<${tag(name)}(?:\\s[^>]*)?>([^<]*)</${tag(name)}>`).exec(source);
  if (full) {
    return unescapeXml(full[1]).trim();
  }
  return new RegExp(`<${tag(name)}(?:\\s[^>]*)?/>`).test(source) ? '' : null;
}

/** Inner XML of every element named `name` (not nested in itself). */
export function blocksOf(xml, name) {
  const pattern = new RegExp(`<${tag(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag(name)}>`, 'g');
  return [...String(xml ?? '').matchAll(pattern)].map((match) => match[1]);
}

/** Texts of every element named `name`. */
export function textsOf(xml, name) {
  const pattern = new RegExp(`<${tag(name)}(?:\\s[^>]*)?>([^<]*)</${tag(name)}>`, 'g');
  return [...String(xml ?? '').matchAll(pattern)].map((match) => unescapeXml(match[1]).trim());
}
