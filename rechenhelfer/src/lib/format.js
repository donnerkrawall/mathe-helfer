export function formatInteger(value) {
  const number = BigInt(value);
  return number < 0n ? `−${(-number).toString()}` : number.toString();
}

export function formatFraction(fraction) {
  if (fraction.d === 1n) return formatInteger(fraction.n);
  return `${formatInteger(fraction.n)}/${fraction.d.toString()}`;
}

/**
 * Returns the rounded decimal text and whether the division ends within
 * maxPlaces digits. Exact values stay exact because all math uses BigInt.
 */
export function decimalInfo(fraction, maxPlaces = 6) {
  const negative = fraction.n < 0n;
  const absNumerator = negative ? -fraction.n : fraction.n;
  const scale = 10n ** BigInt(maxPlaces);
  const scaled = absNumerator * scale;

  let quotient = scaled / fraction.d;
  const remainder = scaled % fraction.d;
  const exactWithinPlaces = remainder === 0n;

  if (remainder * 2n >= fraction.d) {
    quotient += 1n;
  }

  const digits = quotient.toString().padStart(maxPlaces + 1, '0');
  const integerPart = digits.slice(0, digits.length - maxPlaces);
  const decimalPart = digits
    .slice(digits.length - maxPlaces)
    .replace(/0+$/, '');

  let text = decimalPart ? `${integerPart},${decimalPart}` : integerPart;
  if (negative && quotient !== 0n) {
    text = `−${text}`;
  }

  return { text, exactWithinPlaces };
}

/**
 * Prefers a clean terminating decimal and falls back to an exact fraction.
 * Used for coefficients and intermediate values inside a solution.
 */
export function formatNumber(fraction, maxPlaces = 6) {
  if (fraction.d === 1n) return formatInteger(fraction.n);

  const info = decimalInfo(fraction, maxPlaces);
  if (info.exactWithinPlaces) return info.text;
  return formatFraction(fraction);
}

export function formatDecimalRelation(fraction, maxPlaces = 6) {
  const info = decimalInfo(fraction, maxPlaces);
  return `${info.exactWithinPlaces ? '=' : '≈'} ${info.text}`;
}

/**
 * Formats an approximate floating-point value with a German decimal comma.
 */
export function formatApproxNumber(value, maxPlaces = 6) {
  if (!Number.isFinite(value)) return '–';

  const factor = 10 ** maxPlaces;
  const rounded = Math.round((Math.abs(value) + Number.EPSILON) * factor) / factor;
  const [integerPart, rawDecimalPart = ''] = rounded.toFixed(maxPlaces).split('.');
  const decimalPart = rawDecimalPart.replace(/0+$/, '');
  const body = decimalPart ? `${integerPart},${decimalPart}` : integerPart;

  return value < 0 && rounded !== 0 ? `−${body}` : body;
}
