import { InputError } from './errors.js';
import {
  Fraction,
  absBigInt,
  gcd,
  lcm,
  parseIntegerText,
} from './fraction.js';
import { decimalInfo, formatFraction, formatInteger } from './format.js';

export const OPERATIONS = {
  add: { symbol: '+', name: 'addieren' },
  sub: { symbol: '−', name: 'subtrahieren' },
  mul: { symbol: '·', name: 'multiplizieren' },
  div: { symbol: ':', name: 'dividieren' },
};

export function parseFraction(numeratorRaw, denominatorRaw, name = 'Der Bruch') {
  const numeratorText = String(numeratorRaw ?? '').trim();
  const denominatorText = String(denominatorRaw ?? '').trim();

  if (!numeratorText || !denominatorText) {
    throw new InputError(`${name}: Bitte Zähler und Nenner ausfüllen.`);
  }

  const numerator = parseIntegerText(numeratorText);
  if (numerator === null) {
    throw new InputError(`${name}: Der Zähler muss eine ganze Zahl sein, zum Beispiel 3.`);
  }

  const denominator = parseIntegerText(denominatorText);
  if (denominator === null) {
    throw new InputError(`${name}: Der Nenner muss eine ganze Zahl sein, zum Beispiel 4.`);
  }

  if (denominator === 0n) {
    throw new InputError(`${name}: Der Nenner darf nicht 0 sein.`);
  }

  return new Fraction(numerator, denominator);
}

function inlineFraction(fraction, forceParentheses = false) {
  const needsParentheses = forceParentheses || fraction.n < 0n;
  const text = formatFraction(fraction);
  return needsParentheses ? `(${text})` : text;
}

/**
 * Formats a fraction that is not reduced yet. A negative denominator is moved
 * to the numerator, as in school notation.
 */
function rawFractionText(numerator, denominator) {
  let n = numerator;
  let d = denominator;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  return d === 1n ? formatInteger(n) : `${formatInteger(n)}/${d}`;
}

function shortenRawFraction(numerator, denominator) {
  let n = numerator;
  let d = denominator;
  if (d < 0n) {
    n = -n;
    d = -d;
  }

  const divisor = gcd(absBigInt(n), d);
  const reduced = new Fraction(n / divisor, d / divisor);
  return { divisor, reduced, text: rawFractionText(n, d) };
}

function decimalStep(fraction) {
  const info = decimalInfo(fraction, 6);
  return {
    title: 'Als Dezimalzahl schreiben.',
    math: `${formatFraction(fraction)} ${info.exactWithinPlaces ? '=' : '≈'} ${info.text}`,
  };
}

/**
 * Adds, subtracts, multiplies or divides two fractions and returns the steps.
 */
export function calculateFractions({ n1, d1, op, n2, d2 }) {
  const first = parseFraction(n1, d1, 'Beim ersten Bruch');
  const second = parseFraction(n2, d2, 'Beim zweiten Bruch');

  if (!OPERATIONS[op]) {
    throw new InputError('Wähle eine Rechenart aus: plus, minus, mal oder geteilt.');
  }

  const steps = [];
  let rawNumerator;
  let rawDenominator;

  if (op === 'add' || op === 'sub') {
    const commonDenominator = lcm(first.d, second.d);
    const firstFactor = commonDenominator / first.d;
    const secondFactor = commonDenominator / second.d;
    const firstNumerator = first.n * firstFactor;
    const secondNumerator = second.n * secondFactor;
    const isAddition = op === 'add';
    const operator = isAddition ? '+' : '−';

    rawNumerator = isAddition
      ? firstNumerator + secondNumerator
      : firstNumerator - secondNumerator;
    rawDenominator = commonDenominator;

    if (firstFactor !== 1n || secondFactor !== 1n) {
      const firstConverted = rawFractionText(firstNumerator, commonDenominator);
      const secondConverted = rawFractionText(secondNumerator, commonDenominator);
      const firstTerm = firstNumerator < 0n ? `(${firstConverted})` : firstConverted;
      const secondTerm = secondNumerator < 0n ? `(${secondConverted})` : secondConverted;

      steps.push({
        title: `Gleichnamig machen: Der Hauptnenner ist ${commonDenominator}.`,
        math: `${inlineFraction(first)} ${operator} ${inlineFraction(second)} = ${firstTerm} ${operator} ${secondTerm}`,
      });
    }

    steps.push({
      title: `Die Zähler ${isAddition ? 'addieren' : 'subtrahieren'} und den Nenner beibehalten.`,
      math: `(${formatInteger(firstNumerator)} ${operator} ${formatInteger(secondNumerator)})/${commonDenominator} = ${rawFractionText(rawNumerator, rawDenominator)}`,
    });
  } else if (op === 'mul') {
    rawNumerator = first.n * second.n;
    rawDenominator = first.d * second.d;

    steps.push({
      title: 'Zähler mal Zähler und Nenner mal Nenner.',
      math: `${inlineFraction(first, true)} · ${inlineFraction(second, true)} = (${formatInteger(first.n)} · ${formatInteger(second.n)})/(${first.d} · ${second.d}) = ${rawFractionText(rawNumerator, rawDenominator)}`,
    });
  } else {
    if (second.isZero()) {
      throw new InputError('Durch einen Bruch mit dem Wert 0 darf man nicht teilen.');
    }

    const reciprocal = new Fraction(second.d, second.n);
    rawNumerator = first.n * reciprocal.n;
    rawDenominator = first.d * reciprocal.d;

    steps.push({
      title: 'Mit dem Kehrwert des zweiten Bruchs multiplizieren.',
      math: `${inlineFraction(first, true)} : ${inlineFraction(second, true)} = ${inlineFraction(first, true)} · ${inlineFraction(reciprocal, true)} = (${formatInteger(first.n)} · ${formatInteger(reciprocal.n)})/(${first.d} · ${reciprocal.d}) = ${rawFractionText(rawNumerator, rawDenominator)}`,
    });
  }

  const result = new Fraction(rawNumerator, rawDenominator);
  const { divisor } = shortenRawFraction(rawNumerator, rawDenominator);
  let shortened = false;

  if (divisor > 1n) {
    steps.push({
      title: `Durch den größten gemeinsamen Teiler ${divisor} kürzen.`,
      math: `${rawFractionText(rawNumerator, rawDenominator)} = (${formatInteger(rawNumerator)} : ${divisor})/(${rawDenominator} : ${divisor}) = ${formatFraction(result)}`,
    });
    shortened = true;
  }

  if (!result.isInteger()) {
    steps.push(decimalStep(result));
  }

  return {
    mode: 'calculate',
    result,
    steps,
    note: shortened ? null : 'Der Bruch ist bereits vollständig gekürzt.',
  };
}

/**
 * Shortens one fraction as far as possible.
 */
export function reduceFraction(numeratorRaw, denominatorRaw) {
  parseFraction(numeratorRaw, denominatorRaw);

  const typedNumerator = parseIntegerText(numeratorRaw);
  const typedDenominator = parseIntegerText(denominatorRaw);
  const { divisor, reduced, text } = shortenRawFraction(typedNumerator, typedDenominator);

  const steps = [
    {
      title: 'Größten gemeinsamen Teiler (ggT) von Zähler und Nenner bestimmen.',
      math: `ggT(${formatInteger(absBigInt(typedNumerator))}, ${formatInteger(absBigInt(typedDenominator))}) = ${divisor}`,
    },
  ];

  let note = null;

  if (divisor === 1n) {
    note = 'Der Bruch ist bereits vollständig gekürzt. Zähler und Nenner haben keinen gemeinsamen Teiler außer 1.';
  } else {
    steps.push({
      title: 'Zähler und Nenner durch den ggT teilen.',
      math: `${text} = (${formatInteger(typedNumerator)} : ${divisor})/(${formatInteger(typedDenominator)} : ${divisor}) = ${formatFraction(reduced)}`,
    });
  }

  return {
    mode: 'reduce',
    result: reduced,
    steps,
    note,
  };
}

/**
 * Converts one fraction to a decimal and shows the division.
 */
export function convertToDecimal(numeratorRaw, denominatorRaw) {
  const fraction = parseFraction(numeratorRaw, denominatorRaw);
  const typedNumerator = parseIntegerText(numeratorRaw);
  const typedDenominator = parseIntegerText(denominatorRaw);
  const { divisor, text } = shortenRawFraction(typedNumerator, typedDenominator);
  const steps = [];

  if (divisor > 1n) {
    steps.push({
      title: 'Zuerst kürzen.',
      math: `${text} = ${formatFraction(fraction)}`,
    });
  }

  const info = decimalInfo(fraction, 6);

  steps.push({
    title: 'Zähler durch Nenner teilen.',
    math: `${formatInteger(fraction.n)} : ${fraction.d} ${info.exactWithinPlaces ? '=' : '≈'} ${info.text}`,
  });

  const note = info.exactWithinPlaces
    ? null
    : 'Die Division endet nicht. Die Dezimalzahl ist auf 6 Nachkommastellen gerundet.';

  return {
    mode: 'decimal',
    result: fraction,
    decimal: info,
    steps,
    note,
  };
}
