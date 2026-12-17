import { describe, expect, it } from 'vitest';
import {
  Fraction,
  gcd,
  lcm,
  parseDecimalToFraction,
} from '../src/lib/fraction.js';
import {
  decimalInfo,
  formatApproxNumber,
  formatFraction,
  formatNumber,
} from '../src/lib/format.js';
import {
  calculateFractions,
  convertToDecimal,
  reduceFraction,
} from '../src/lib/fractions.js';
import { InputError } from '../src/lib/errors.js';

describe('Fraction', () => {
  it('kürzt und normalisiert Brüche', () => {
    expect(new Fraction(6n, 8n).toString()).toBe('3/4');
    expect(new Fraction(-6n, -8n).toString()).toBe('3/4');
    expect(new Fraction(6n, -8n).toString()).toBe('-3/4');
    expect(new Fraction(0n, 7n).toString()).toBe('0');
    expect(new Fraction(3n, 1n).toString()).toBe('3');
  });

  it('rechnet exakt', () => {
    const a = new Fraction(1n, 2n);
    const b = new Fraction(1n, 3n);

    expect(a.add(b).toString()).toBe('5/6');
    expect(a.sub(b).toString()).toBe('1/6');
    expect(a.mul(b).toString()).toBe('1/6');
    expect(a.div(b).toString()).toBe('3/2');
    expect(a.neg().toString()).toBe('-1/2');
    expect(a.abs().equals(a)).toBe(true);
    expect(new Fraction(2n, 3n).pow(3n).toString()).toBe('8/27');
    expect(new Fraction(2n, 3n).pow(-2n).toString()).toBe('9/4');
  });

  it('berechnet ggT und kgV', () => {
    expect(gcd(18n, 24n)).toBe(6n);
    expect(gcd(-12n, 18n)).toBe(6n);
    expect(gcd(0n, 5n)).toBe(5n);
    expect(lcm(4n, 6n)).toBe(12n);
    expect(lcm(2n, 3n)).toBe(6n);
  });

  it('lehnt Nenner 0 und Division durch 0 ab', () => {
    expect(() => new Fraction(1n, 0n)).toThrow(/Nenner darf nicht 0 sein/);
    expect(() => new Fraction(1n, 2n).div(new Fraction(0n))).toThrow(/Durch 0/);
    expect(() => new Fraction(0n).pow(-1n)).toThrow(/Durch 0/);
  });

  it('liest Dezimalzahlen mit Komma oder Punkt exakt ein', () => {
    expect(parseDecimalToFraction('12,5').toString()).toBe('25/2');
    expect(parseDecimalToFraction('0,1').toString()).toBe('1/10');
    expect(parseDecimalToFraction('-2.75').toString()).toBe('-11/4');
    expect(parseDecimalToFraction('.5').toString()).toBe('1/2');
    expect(parseDecimalToFraction('+3').toString()).toBe('3');
    expect(() => parseDecimalToFraction('12,5,3')).toThrow(InputError);
    expect(() => parseDecimalToFraction('')).toThrow(InputError);
    expect(() => parseDecimalToFraction('abc')).toThrow(InputError);
  });
});

describe('Formatierung von Brüchen und Dezimalzahlen', () => {
  it('schreibt Brüche mit Minuszeichen und Schrägstrich', () => {
    expect(formatFraction(new Fraction(3n, 4n))).toBe('3/4');
    expect(formatFraction(new Fraction(-3n, 4n))).toBe('−3/4');
    expect(formatFraction(new Fraction(4n, 1n))).toBe('4');
  });

  it('rundet Dezimalzahlen auf sechs Nachkommastellen', () => {
    expect(decimalInfo(new Fraction(5n, 8n), 6)).toEqual({
      text: '0,625',
      exactWithinPlaces: true,
    });
    expect(decimalInfo(new Fraction(2n, 3n), 6)).toEqual({
      text: '0,666667',
      exactWithinPlaces: false,
    });
    expect(decimalInfo(new Fraction(1n, 3n), 6)).toEqual({
      text: '0,333333',
      exactWithinPlaces: false,
    });
    expect(decimalInfo(new Fraction(-1n, 8n), 6)).toEqual({
      text: '−0,125',
      exactWithinPlaces: true,
    });
    expect(decimalInfo(new Fraction(1n, 7n), 6).text).toBe('0,142857');
    expect(decimalInfo(new Fraction(1n, 128n), 6)).toEqual({
      text: '0,007813',
      exactWithinPlaces: false,
    });
  });

  it('bevorzugt endliche Dezimalzahlen und fällt sonst auf Brüche zurück', () => {
    expect(formatNumber(new Fraction(3n, 4n))).toBe('0,75');
    expect(formatNumber(new Fraction(-5n, 2n))).toBe('−2,5');
    expect(formatNumber(new Fraction(1n, 3n))).toBe('1/3');
    expect(formatNumber(new Fraction(7n, 1n))).toBe('7');
    expect(formatNumber(new Fraction(0n))).toBe('0');
  });

  it('formatiert Näherungswerte mit Komma', () => {
    expect(formatApproxNumber(Math.SQRT2)).toBe('1,414214');
    expect(formatApproxNumber(-Math.SQRT2)).toBe('−1,414214');
    expect(formatApproxNumber(2)).toBe('2');
    expect(formatApproxNumber(-0.0000001)).toBe('0');
  });
});

describe('Brüche addieren und subtrahieren', () => {
  it('addiert 1/2 + 1/3 mit Hauptnenner', () => {
    const result = calculateFractions({ n1: '1', d1: '2', op: 'add', n2: '1', d2: '3' });

    expect(result.result.toString()).toBe('5/6');
    expect(result.steps.map((step) => step.math)).toEqual([
      '1/2 + 1/3 = 3/6 + 2/6',
      '(3 + 2)/6 = 5/6',
      '5/6 ≈ 0,833333',
    ]);
    expect(result.steps[0].title).toBe('Gleichnamig machen: Der Hauptnenner ist 6.');
    expect(result.steps[2].title).toBe('Als Dezimalzahl schreiben.');
    expect(result.note).toMatch(/bereits vollständig gekürzt/);
  });

  it('kürzt das Ergebnis und lässt den Dezimalschritt bei ganzen Zahlen weg', () => {
    const result = calculateFractions({ n1: '1', d1: '2', op: 'add', n2: '1', d2: '2' });

    expect(result.result.toString()).toBe('1');
    expect(result.steps.map((step) => step.math)).toEqual([
      '(1 + 1)/2 = 2/2',
      '2/2 = (2 : 2)/(2 : 2) = 1',
    ]);
    expect(result.steps[1].title).toBe('Durch den größten gemeinsamen Teiler 2 kürzen.');
    expect(result.note).toBeNull();
  });

  it('subtrahiert 3/4 - 1/6', () => {
    const result = calculateFractions({ n1: '3', d1: '4', op: 'sub', n2: '1', d2: '6' });

    expect(result.result.toString()).toBe('7/12');
    expect(result.steps.map((step) => step.math)).toEqual([
      '3/4 − 1/6 = 9/12 − 2/12',
      '(9 − 2)/12 = 7/12',
      '7/12 ≈ 0,583333',
    ]);
  });

  it('rechnet mit negativen Brüchen', () => {
    const result = calculateFractions({ n1: '-1', d1: '2', op: 'add', n2: '1', d2: '3' });

    expect(result.result.toString()).toBe('-1/6');
    expect(result.steps.map((step) => step.math)).toEqual([
      '(−1/2) + 1/3 = (−3/6) + 2/6',
      '(−3 + 2)/6 = −1/6',
      '−1/6 ≈ −0,166667',
    ]);
  });

  it('kürzt auch ein Ergebnis aus einer Addition', () => {
    const result = calculateFractions({ n1: '1', d1: '3', op: 'add', n2: '1', d2: '6' });

    expect(result.result.toString()).toBe('1/2');
    expect(result.steps.map((step) => step.math)).toEqual([
      '1/3 + 1/6 = 2/6 + 1/6',
      '(2 + 1)/6 = 3/6',
      '3/6 = (3 : 3)/(6 : 3) = 1/2',
      '1/2 = 0,5',
    ]);
    expect(result.steps[2].title).toBe('Durch den größten gemeinsamen Teiler 3 kürzen.');
    expect(result.note).toBeNull();
  });
});

describe('Brüche multiplizieren und dividieren', () => {
  it('multipliziert 2/3 · 3/4 und kürzt mit 6', () => {
    const result = calculateFractions({ n1: '2', d1: '3', op: 'mul', n2: '3', d2: '4' });

    expect(result.result.toString()).toBe('1/2');
    expect(result.steps.map((step) => step.math)).toEqual([
      '(2/3) · (3/4) = (2 · 3)/(3 · 4) = 6/12',
      '6/12 = (6 : 6)/(12 : 6) = 1/2',
      '1/2 = 0,5',
    ]);
    expect(result.steps[1].title).toBe('Durch den größten gemeinsamen Teiler 6 kürzen.');
  });

  it('dividiert 2/3 : 4/5 mit dem Kehrwert', () => {
    const result = calculateFractions({ n1: '2', d1: '3', op: 'div', n2: '4', d2: '5' });

    expect(result.result.toString()).toBe('5/6');
    expect(result.steps.map((step) => step.math)).toEqual([
      '(2/3) : (4/5) = (2/3) · (5/4) = (2 · 5)/(3 · 4) = 10/12',
      '10/12 = (10 : 2)/(12 : 2) = 5/6',
      '5/6 ≈ 0,833333',
    ]);
    expect(result.steps[0].title).toBe('Mit dem Kehrwert des zweiten Bruchs multiplizieren.');
  });

  it('dividiert durch einen negativen Bruch', () => {
    const result = calculateFractions({ n1: '1', d1: '2', op: 'div', n2: '-3', d2: '4' });

    expect(result.result.toString()).toBe('-2/3');
    expect(result.steps[0].math).toBe(
      '(1/2) : (−3/4) = (1/2) · (−4/3) = (1 · −4)/(2 · 3) = −4/6',
    );
    expect(result.steps[1].math).toBe('−4/6 = (−4 : 2)/(6 : 2) = −2/3');
  });
});

describe('Fehler bei der Bruchrechnung', () => {
  it('verlangt Zähler und Nenner', () => {
    expect(() => calculateFractions({ n1: '', d1: '2', op: 'add', n2: '1', d2: '3' })).toThrow(
      /Beim ersten Bruch: Bitte Zähler und Nenner ausfüllen/,
    );
    expect(() => calculateFractions({ n1: '1', d1: '2', op: 'add', n2: '1', d2: '' })).toThrow(
      /Beim zweiten Bruch: Bitte Zähler und Nenner ausfüllen/,
    );
  });

  it('verlangt ganze Zahlen', () => {
    expect(() => calculateFractions({ n1: '1,5', d1: '2', op: 'add', n2: '1', d2: '3' })).toThrow(
      /Zähler muss eine ganze Zahl sein/,
    );
    expect(() => calculateFractions({ n1: '1', d1: 'zwei', op: 'add', n2: '1', d2: '3' })).toThrow(
      /Nenner muss eine ganze Zahl sein/,
    );
  });

  it('lehnt Nenner 0 und Division durch 0 ab', () => {
    expect(() => calculateFractions({ n1: '1', d1: '0', op: 'add', n2: '1', d2: '3' })).toThrow(
      /Nenner darf nicht 0 sein/,
    );
    expect(() => calculateFractions({ n1: '1', d1: '2', op: 'div', n2: '0', d2: '3' })).toThrow(
      /darf man nicht teilen/,
    );
  });

  it('lehnt unbekannte Rechenarten ab', () => {
    expect(() => calculateFractions({ n1: '1', d1: '2', op: 'pow', n2: '1', d2: '3' })).toThrow(
      /Wähle eine Rechenart/,
    );
  });
});

describe('Brüche kürzen', () => {
  it('kürzt 18/24 vollständig', () => {
    const result = reduceFraction('18', '24');

    expect(result.result.toString()).toBe('3/4');
    expect(result.steps.map((step) => step.math)).toEqual([
      'ggT(18, 24) = 6',
      '18/24 = (18 : 6)/(24 : 6) = 3/4',
    ]);
    expect(result.note).toBeNull();
  });

  it('erkennt bereits gekürzte Brüche', () => {
    const result = reduceFraction('7', '10');

    expect(result.result.toString()).toBe('7/10');
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0].math).toBe('ggT(7, 10) = 1');
    expect(result.note).toMatch(/bereits vollständig gekürzt/);
  });

  it('kürzt negative Brüche und Nullen', () => {
    const negative = reduceFraction('-6', '8');
    expect(negative.result.toString()).toBe('-3/4');
    expect(negative.steps[1].math).toBe('−6/8 = (−6 : 2)/(8 : 2) = −3/4');

    const zero = reduceFraction('0', '5');
    expect(zero.result.toString()).toBe('0');
    expect(zero.steps[1].math).toBe('0/5 = (0 : 5)/(5 : 5) = 0');
  });
});

describe('Brüche in Dezimalzahlen umwandeln', () => {
  it('wandelt 5/8 exakt um', () => {
    const result = convertToDecimal('5', '8');

    expect(result.decimal).toEqual({ text: '0,625', exactWithinPlaces: true });
    expect(result.steps.map((step) => step.math)).toEqual(['5 : 8 = 0,625']);
    expect(result.note).toBeNull();
  });

  it('rundet periodische Dezimalzahlen', () => {
    const third = convertToDecimal('1', '3');
    expect(third.decimal).toEqual({ text: '0,333333', exactWithinPlaces: false });
    expect(third.steps[0].math).toBe('1 : 3 ≈ 0,333333');
    expect(third.note).toMatch(/gerundet/);

    expect(convertToDecimal('2', '3').decimal.text).toBe('0,666667');
  });

  it('kürzt vor der Division, wenn möglich', () => {
    const result = convertToDecimal('6', '8');

    expect(result.result.toString()).toBe('3/4');
    expect(result.steps.map((step) => step.math)).toEqual([
      '6/8 = 3/4',
      '3 : 4 = 0,75',
    ]);
    expect(result.steps[0].title).toBe('Zuerst kürzen.');
  });

  it('wandelt negative Brüche um', () => {
    const result = convertToDecimal('-1', '2');

    expect(result.decimal.text).toBe('−0,5');
    expect(result.steps[0].math).toBe('−1 : 2 = −0,5');
  });
});
