import { InputError } from './errors.js';
import { Fraction, parseDecimalToFraction } from './fraction.js';
import { decimalInfo, formatNumber } from './format.js';

const HUNDRED = new Fraction(100n);

function parseValue(raw, label, allowPercentSign = false) {
  let text = String(raw ?? '').trim();

  if (allowPercentSign) {
    text = text.replace(/\s*%\s*$/, '');
  }

  if (!text) {
    throw new InputError(`Gib ${label} ein.`);
  }

  try {
    return parseDecimalToFraction(text);
  } catch {
    throw new InputError(`${label} muss eine Zahl sein, zum Beispiel 25 oder 12,5.`);
  }
}

/**
 * modes:
 *  - 'percentValue': W = G · p / 100  (fields: grundwert, prozentsatz)
 *  - 'baseValue':    G = W · 100 / p  (fields: prozentwert, prozentsatz)
 *  - 'percentage':   p = W / G · 100  (fields: prozentwert, grundwert)
 */
export function calculatePercent({ mode, grundwert, prozentwert, prozentsatz }) {
  const steps = [];

  if (mode === 'percentValue') {
    const base = parseValue(grundwert, 'den Grundwert G');
    const rate = parseValue(prozentsatz, 'den Prozentsatz p', true);
    const value = base.mul(rate).div(HUNDRED);
    const info = decimalInfo(value, 6);
    const relation = info.exactWithinPlaces ? '=' : '≈';

    steps.push({
      title: 'Formel für den Prozentwert aufschreiben.',
      math: 'W = G · p / 100',
    });
    steps.push({
      title: 'Gegebene Werte einsetzen.',
      math: `W = ${formatNumber(base)} · ${formatNumber(rate)} / 100`,
    });
    steps.push({
      title: 'Ausrechnen.',
      math: `W ${relation} ${info.text}`,
    });

    return {
      mode,
      target: 'W',
      targetName: 'Prozentwert',
      value,
      decimal: info,
      relation,
      unit: '',
      steps,
    };
  }

  if (mode === 'baseValue') {
    const value = parseValue(prozentwert, 'den Prozentwert W');
    const rate = parseValue(prozentsatz, 'den Prozentsatz p', true);

    if (rate.isZero()) {
      throw new InputError('Der Prozentsatz darf nicht 0 sein. Durch 0 kann man nicht teilen.');
    }

    const base = value.mul(HUNDRED).div(rate);
    const info = decimalInfo(base, 6);
    const relation = info.exactWithinPlaces ? '=' : '≈';

    steps.push({
      title: 'Formel nach dem Grundwert umstellen.',
      math: 'G = W · 100 / p',
    });
    steps.push({
      title: 'Gegebene Werte einsetzen.',
      math: `G = ${formatNumber(value)} · 100 / ${formatNumber(rate)}`,
    });
    steps.push({
      title: 'Ausrechnen.',
      math: `G ${relation} ${info.text}`,
    });

    return {
      mode,
      target: 'G',
      targetName: 'Grundwert',
      value: base,
      decimal: info,
      relation,
      unit: '',
      steps,
    };
  }

  if (mode === 'percentage') {
    const value = parseValue(prozentwert, 'den Prozentwert W');
    const base = parseValue(grundwert, 'den Grundwert G');

    if (base.isZero()) {
      throw new InputError('Der Grundwert darf nicht 0 sein. Durch 0 kann man nicht teilen.');
    }

    const rate = value.div(base).mul(HUNDRED);
    const info = decimalInfo(rate, 6);
    const relation = info.exactWithinPlaces ? '=' : '≈';

    steps.push({
      title: 'Formel nach dem Prozentsatz umstellen.',
      math: 'p = W / G · 100',
    });
    steps.push({
      title: 'Gegebene Werte einsetzen.',
      math: `p = ${formatNumber(value)} / ${formatNumber(base)} · 100`,
    });
    steps.push({
      title: 'Ausrechnen.',
      math: `p ${relation} ${info.text} %`,
    });

    return {
      mode,
      target: 'p',
      targetName: 'Prozentsatz',
      value: rate,
      decimal: info,
      relation,
      unit: '%',
      steps,
    };
  }

  throw new InputError('Wähle aus, was du berechnen möchtest: Prozentwert, Grundwert oder Prozentsatz.');
}
