/**
 * A buyer's phone number in the one shape a courier label wants: digits only, Indonesian
 * numbers as 08... - "+62 822-7000-7777", "6282270007777" and "82270007777" are all
 * 082270007777. A foreign number keeps its country code as +<digits>.
 *
 * Only digits are read, so whatever a paste carries between them - spaces, dots, the
 * non-breaking hyphens WhatsApp copies (17 Oct, DP-261017-00006WH) - cannot reach a label.
 * Self-contained: the order form runs this same function in the browser.
 *
 * Returns '' for nothing typed, null for something that is not a phone number.
 */
export function phoneForCourier(value) {
  var raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  var digits = raw.replace(/[^0-9]/g, '');
  var foreign = raw.charAt(0) === '+' && digits.indexOf('62') !== 0;
  if (foreign) return digits.length >= 8 && digits.length <= 15 ? '+' + digits : null;
  if (digits.indexOf('62') === 0) digits = '0' + digits.slice(2);
  else if (digits.charAt(0) === '8') digits = '0' + digits;
  return /^0[1-9][0-9]{7,11}$/.test(digits) ? digits : null;
}

/**
 * The one shape a phone is kept and shown in: international digits for the link, and a
 * spaced form for people - 0821-4690-8910, "62 821-4690-8910" and "8214690 8910" are all
 * 6282146908910, shown as +62 821-4690-8910 and opened as https://wa.me/6282146908910.
 *
 * Returns '' for nothing typed, null for something that is not a phone number.
 */
export function phoneForWa(value) {
  const courier = phoneForCourier(value);
  if (courier === null || courier === '') return courier;
  return courier.charAt(0) === '+' ? courier.slice(1) : `62${courier.slice(1)}`;
}

/** +62 821-4690-8910 for 6282146908910; a foreign number as +<digits>. */
export function phoneDisplay(intl) {
  const digits = String(intl ?? '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (!digits.startsWith('62')) return `+${digits}`;
  const rest = digits.slice(2);
  const groups = [rest.slice(0, 3)];
  for (let i = 3; i < rest.length; i += 4) groups.push(rest.slice(i, i + 4));
  // A lone last digit joins the group before it: 882-1444-67283, not 882-1444-6728-3.
  if (groups.length > 2 && groups.at(-1).length === 1) groups.splice(-2, 2, groups.at(-2) + groups.at(-1));
  return `+62 ${groups.filter(Boolean).join('-')}`;
}

/** The chat link for a number kept by phoneForWa, or '' when there is none. */
export const waLink = (intl) => (/^[0-9]{8,15}$/.test(String(intl ?? '')) ? `https://wa.me/${intl}` : '');
