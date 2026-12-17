import { describe, expect, it } from 'vitest';
import { calculatePercent } from '../src/lib/percent.js';
import { InputError } from '../src/lib/errors.js';

describe('Prozentwert berechnen', () => {
  it('berechnet 25 % von 200', () => {
    const result = calculatePercent({ mode: 'percentValue', grundwert: '200', prozentsatz: '25' });

    expect(result.target).toBe('W');
    expect(result.targetName).toBe('Prozentwert');
    expect(result.value.toString()).toBe('50');
    expect(result.decimal).toEqual({ text: '50', exactWithinPlaces: true });
    expect(result.relation).toBe('=');
    expect(result.unit).toBe('');
    expect(result.steps.map((step) => step.math)).toEqual([
      'W = G · p / 100',
      'W = 200 · 25 / 100',
      'W = 50',
    ]);
  });

  it('rechnet mit Dezimalzahlen und Komma', () => {
    const result = calculatePercent({ mode: 'percentValue', grundwert: '12,5', prozentsatz: '8' });

    expect(result.value.toString()).toBe('1');
    expect(result.steps[1].math).toBe('W = 12,5 · 8 / 100');
  });

  it('rundet periodische Ergebnisse', () => {
    const result = calculatePercent({ mode: 'percentValue', grundwert: '10', prozentsatz: '33' });

    expect(result.value.toString()).toBe('33/10');
    expect(result.decimal).toEqual({ text: '3,3', exactWithinPlaces: true });

    const periodic = calculatePercent({ mode: 'percentValue', grundwert: '1', prozentsatz: '1' });
    expect(periodic.decimal).toEqual({ text: '0,01', exactWithinPlaces: true });
  });
});

describe('Grundwert berechnen', () => {
  it('berechnet den Grundwert aus 50 und 25 %', () => {
    const result = calculatePercent({ mode: 'baseValue', prozentwert: '50', prozentsatz: '25' });

    expect(result.target).toBe('G');
    expect(result.value.toString()).toBe('200');
    expect(result.relation).toBe('=');
    expect(result.steps.map((step) => step.math)).toEqual([
      'G = W · 100 / p',
      'G = 50 · 100 / 25',
      'G = 200',
    ]);
    expect(result.steps[0].title).toBe('Formel nach dem Grundwert umstellen.');
  });

  it('akzeptiert ein Prozentzeichen beim Prozentsatz', () => {
    const result = calculatePercent({ mode: 'baseValue', prozentwert: '12', prozentsatz: '25 %' });

    expect(result.value.toString()).toBe('48');
  });

  it('rundet periodische Grundwerte', () => {
    const result = calculatePercent({ mode: 'baseValue', prozentwert: '1', prozentsatz: '3' });

    expect(result.value.toString()).toBe('100/3');
    expect(result.decimal).toEqual({ text: '33,333333', exactWithinPlaces: false });
    expect(result.relation).toBe('≈');
    expect(result.steps[2].math).toBe('G ≈ 33,333333');
  });
});

describe('Prozentsatz berechnen', () => {
  it('berechnet 50 von 200 als 25 %', () => {
    const result = calculatePercent({ mode: 'percentage', prozentwert: '50', grundwert: '200' });

    expect(result.target).toBe('p');
    expect(result.value.toString()).toBe('25');
    expect(result.relation).toBe('=');
    expect(result.unit).toBe('%');
    expect(result.steps.map((step) => step.math)).toEqual([
      'p = W / G · 100',
      'p = 50 / 200 · 100',
      'p = 25 %',
    ]);
  });

  it('rundet periodische Prozentsätze', () => {
    const result = calculatePercent({ mode: 'percentage', prozentwert: '1', grundwert: '3' });

    expect(result.value.toString()).toBe('100/3');
    expect(result.decimal).toEqual({ text: '33,333333', exactWithinPlaces: false });
    expect(result.relation).toBe('≈');
    expect(result.steps[2].math).toBe('p ≈ 33,333333 %');
  });

  it('erlaubt Prozentsätze über 100 %', () => {
    const result = calculatePercent({ mode: 'percentage', prozentwert: '150', grundwert: '100' });

    expect(result.decimal.text).toBe('150');
  });
});

describe('Fehler bei der Prozentrechnung', () => {
  it('verlangt beide Eingaben', () => {
    expect(() => calculatePercent({ mode: 'percentValue', grundwert: '', prozentsatz: '25' })).toThrow(
      /Gib den Grundwert G ein/,
    );
    expect(() => calculatePercent({ mode: 'percentage', prozentwert: '50', grundwert: '' })).toThrow(
      /Gib den Grundwert G ein/,
    );
    expect(() => calculatePercent({ mode: 'baseValue', prozentwert: '50', prozentsatz: '' })).toThrow(
      /Gib den Prozentsatz p ein/,
    );
  });

  it('verlangt gültige Zahlen', () => {
    expect(() => calculatePercent({ mode: 'percentValue', grundwert: 'abc', prozentsatz: '25' })).toThrow(
      /Grundwert G muss eine Zahl sein/,
    );
    expect(() => calculatePercent({ mode: 'percentage', prozentwert: '50', grundwert: '20 %' })).toThrow(
      /Grundwert G muss eine Zahl sein/,
    );
  });

  it('verbietet die Division durch 0', () => {
    expect(() => calculatePercent({ mode: 'baseValue', prozentwert: '50', prozentsatz: '0' })).toThrow(
      /Prozentsatz darf nicht 0 sein/,
    );
    expect(() => calculatePercent({ mode: 'percentage', prozentwert: '50', grundwert: '0' })).toThrow(
      /Grundwert darf nicht 0 sein/,
    );
  });

  it('lehnt unbekannte Modi ab', () => {
    expect(() => calculatePercent({ mode: 'rabatt', grundwert: '100', prozentsatz: '10' })).toThrow(
      InputError,
    );
  });
});
