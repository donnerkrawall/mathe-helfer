import { describe, expect, it } from 'vitest';
import { formatPolynomial, solveEquation } from '../src/lib/equations.js';
import { InputError } from '../src/lib/errors.js';
import { Fraction } from '../src/lib/fraction.js';

const allText = (result) => result.steps.map((step) => `${step.title} ${step.math}`).join('\n');

describe('formatPolynomial', () => {
  it('schreibt Polynome in der üblichen Reihenfolge', () => {
    expect(formatPolynomial([new Fraction(5n), new Fraction(2n), new Fraction(0n)])).toBe('2x + 5');
    expect(
      formatPolynomial([new Fraction(6n), new Fraction(-5n), new Fraction(1n)]),
    ).toBe('x² − 5x + 6');
    expect(
      formatPolynomial([new Fraction(4n), new Fraction(0n), new Fraction(-1n)]),
    ).toBe('−x² + 4');
    expect(formatPolynomial([new Fraction(0n), new Fraction(0n), new Fraction(0n)])).toBe('0');
  });

  it('klammert Bruchkoeffizienten', () => {
    expect(
      formatPolynomial([new Fraction(0n), new Fraction(1n), new Fraction(1n, 3n)]),
    ).toBe('(1/3)x² + x');
  });
});

describe('lineare Gleichungen', () => {
  it('löst 2x + 5 = 13 Schritt für Schritt', () => {
    const result = solveEquation('2x + 5 = 13');

    expect(result.type).toBe('linear');
    expect(result.outcome).toBe('solutions');
    expect(result.solutions).toEqual([
      { exactText: '4', decimalText: null, approximate: false },
    ]);
    expect(result.steps.map((step) => step.title)).toEqual([
      'Beide Seiten vereinfachen.',
      'Auf beiden Seiten 5 abziehen.',
      'Auf beiden Seiten durch 2 teilen.',
    ]);
    expect(result.steps.map((step) => step.math)).toEqual(['2x + 5 = 13', '2x = 8', 'x = 4']);
  });

  it('löst 3(x - 2) = 9 mit Klammer', () => {
    const result = solveEquation('3(x - 2) = 9');

    expect(result.solutions[0].exactText).toBe('5');
    expect(result.steps[0].math).toBe('3x − 6 = 9');
    expect(result.steps[1].math).toBe('3x = 15');
    expect(result.steps.at(-1).math).toBe('x = 5');
  });

  it('löst Gleichungen mit x auf beiden Seiten', () => {
    const result = solveEquation('3(x - 1) = 2x + 4');

    expect(result.solutions[0].exactText).toBe('7');
    expect(result.steps.map((step) => step.math)).toEqual([
      '3x − 3 = 2x + 4',
      'x − 3 = 4',
      'x = 7',
    ]);
  });

  it('löst Gleichungen mit negativem x-Koeffizienten', () => {
    const result = solveEquation('5 - 2x = 11');

    expect(result.solutions[0].exactText).toBe('−3');
    expect(result.steps.map((step) => step.math)).toEqual(['−2x + 5 = 11', '−2x = 6', 'x = −3']);
  });

  it('dreht die Seiten, wenn x rechts steht', () => {
    const result = solveEquation('13 = 2x + 5');

    expect(result.steps[1].title).toBe('Die Seiten tauschen, damit x links steht.');
    expect(result.steps[1].math).toBe('2x + 5 = 13');
    expect(result.solutions[0].exactText).toBe('4');
  });

  it('rechnet mit Brüchen und Dezimalzahlen', () => {
    expect(solveEquation('x/2 + 4 = 10').solutions[0].exactText).toBe('12');
    expect(solveEquation('0,5x + 2 = 4').solutions[0].exactText).toBe('4');
    expect(solveEquation('x : 2 = 5').solutions[0].exactText).toBe('10');
    expect(solveEquation('(x + 1)/2 = 3').solutions[0].exactText).toBe('5');

    const fractionResult = solveEquation('4x = 3');
    expect(fractionResult.solutions[0]).toEqual({
      exactText: '3/4',
      decimalText: '= 0,75',
      approximate: false,
    });

    const periodicResult = solveEquation('7x = 1');
    expect(periodicResult.solutions[0]).toEqual({
      exactText: '1/7',
      decimalText: '≈ 0,142857',
      approximate: true,
    });
  });

  it('erkennt Gleichungen ohne Lösung', () => {
    const result = solveEquation('2(x + 1) = 2x + 3');

    expect(result.outcome).toBe('none');
    expect(result.solutions).toEqual([]);
    expect(result.steps.at(-1).math).toBe('2 = 3');
    expect(result.note).toMatch(/keine Lösung/);
  });

  it('erkennt Gleichungen mit unendlich vielen Lösungen', () => {
    const all = solveEquation('2(x + 1) = 2x + 2');
    expect(all.outcome).toBe('all');
    expect(all.solutions).toEqual([]);
    expect(all.steps.at(-1).math).toBe('2 = 2');
    expect(all.note).toMatch(/unendlich viele Lösungen/);

    expect(solveEquation('2 + 3 = 5').outcome).toBe('all');
    expect(solveEquation('2 + 3 = 6').outcome).toBe('none');
  });

  it('löst Gleichungen mit x² auf beiden Seiten', () => {
    const result = solveEquation('x^2 + 2x = x^2 + 5');

    expect(result.type).toBe('linear');
    expect(result.solutions[0]).toEqual({
      exactText: '5/2',
      decimalText: '= 2,5',
      approximate: false,
    });
    expect(allText(result)).toContain('2x = 5');
  });
});

describe('quadratische Gleichungen', () => {
  it('löst x^2 - 5x + 6 = 0 mit Mitternachtsformel', () => {
    const result = solveEquation('x^2 - 5x + 6 = 0');

    expect(result.type).toBe('quadratic');
    expect(result.outcome).toBe('solutions');
    expect(result.solutions.map((solution) => solution.exactText)).toEqual(['3', '2']);
    expect(result.steps.map((step) => step.title)).toEqual([
      'Beide Seiten vereinfachen.',
      'Koeffizienten ablesen.',
      'Diskriminante berechnen: D = b² − 4ac.',
      'Lösungsformel (Mitternachtsformel) einsetzen.',
      'Fall mit Plus.',
      'Fall mit Minus.',
    ]);
    expect(result.steps[1].math).toBe('a = 1, b = −5, c = 6');
    expect(result.steps[2].math).toBe('D = (−5)² − 4 · 1 · 6 = 25 − 24 = 1');
    expect(result.steps[3].math).toBe('x = (5 ± 1) / 2');
    expect(result.steps[4].math).toBe('x₁ = (5 + 1) / 2 = 3');
    expect(result.steps[5].math).toBe('x₂ = (5 − 1) / 2 = 2');
    expect(result.doubleRoot).toBe(false);
    expect(result.note).toBeNull();
  });

  it('akzeptiert x² mit Hochzeichen und Klammern', () => {
    expect(solveEquation('x² - 5x + 6 = 0').solutions.map((solution) => solution.exactText)).toEqual([
      '3',
      '2',
    ]);

    const squared = solveEquation('(x - 2)^2 = 9');
    expect(squared.solutions.map((solution) => solution.exactText)).toEqual(['5', '−1']);
    expect(allText(squared)).toContain('x² − 4x − 5 = 0');
  });

  it('löst 2x^2 + 3x - 5 = 0 mit negativer Diskriminanten-Ausgangslage', () => {
    const result = solveEquation('2x^2 + 3x - 5 = 0');

    expect(result.solutions).toEqual([
      { exactText: '1', decimalText: null, approximate: false },
      { exactText: '−5/2', decimalText: '= −2,5', approximate: false },
    ]);
    expect(result.steps[2].math).toBe('D = 3² − 4 · 2 · (−5) = 9 − (−40) = 49');
  });

  it('bringt Terme zuerst auf eine Seite', () => {
    const result = solveEquation('x^2 + x = 6');

    expect(result.steps[1].title).toBe('Alle Terme auf die linke Seite bringen.');
    expect(result.steps[1].math).toBe('x² + x − 6 = 0');
    expect(result.solutions.map((solution) => solution.exactText)).toEqual(['2', '−3']);
  });

  it('multipliziert bei negativem a mit -1', () => {
    const result = solveEquation('-x^2 + 5x - 6 = 0');

    expect(result.steps.map((step) => step.title)).toContain(
      'Mit −1 multiplizieren, damit vor x² kein Minus steht.',
    );
    expect(allText(result)).toContain('x² − 5x + 6 = 0');
    expect(result.solutions.map((solution) => solution.exactText)).toEqual(['3', '2']);
  });

  it('löst reine quadratische Gleichungen mit der Wurzel', () => {
    const fromSquare = solveEquation('x^2 = 16');

    expect(fromSquare.steps.map((step) => step.title)).toEqual([
      'Beide Seiten vereinfachen.',
      'Auf beiden Seiten die Wurzel ziehen. Beachte: Es gibt eine positive und eine negative Lösung.',
    ]);
    expect(fromSquare.steps[1].math).toBe('x = ±√16 = ±4');
    expect(fromSquare.solutions.map((solution) => solution.exactText)).toEqual(['4', '−4']);

    const moved = solveEquation('x^2 - 16 = 0');
    expect(moved.steps.map((step) => step.math)).toEqual([
      'x² − 16 = 0',
      'x² = 16',
      'x = ±√16 = ±4',
    ]);

    const scaled = solveEquation('2x^2 = 8');
    expect(scaled.steps.map((step) => step.math)).toEqual([
      '2x² = 8',
      'x² = 4',
      'x = ±√4 = ±2',
    ]);
    expect(scaled.solutions.map((solution) => solution.exactText)).toEqual(['2', '−2']);
  });

  it('löst reine quadratische Gleichungen mit negativem a', () => {
    const result = solveEquation('-x^2 + 4 = 0');

    expect(result.steps.map((step) => step.math)).toEqual([
      '−x² + 4 = 0',
      '−x² = −4',
      'x² = 4',
      'x = ±√4 = ±2',
    ]);
    expect(result.solutions.map((solution) => solution.exactText)).toEqual(['2', '−2']);
  });

  it('löst reine quadratische Gleichungen mit x auf beiden Seiten', () => {
    const result = solveEquation('x^2 + 2x = 4 + 2x');

    expect(result.steps.map((step) => step.math)).toEqual([
      'x² + 2x = 2x + 4',
      'x² = 4',
      'x = ±√4 = ±2',
    ]);

    const swapped = solveEquation('2x^2 = x^2 + 9');
    expect(swapped.steps[1].math).toBe('x² = 9');
    expect(swapped.solutions.map((solution) => solution.exactText)).toEqual(['3', '−3']);
  });

  it('löst reine quadratische Gleichungen mit irrationalen Wurzeln', () => {
    const result = solveEquation('x^2 - 2 = 0');

    expect(result.solutions).toEqual([
      { exactText: '√2', decimalText: '≈ 1,414214', approximate: true },
      { exactText: '−√2', decimalText: '≈ −1,414214', approximate: true },
    ]);
    expect(result.note).toMatch(/nicht rational/);
    expect(result.steps.at(-1).math).toBe('x = ±√2');
  });

  it('meldet keine reelle Lösung bei negativer Diskriminante', () => {
    const result = solveEquation('x^2 + 2x + 5 = 0');

    expect(result.type).toBe('quadratic');
    expect(result.outcome).toBe('none');
    expect(result.solutions).toEqual([]);
    expect(result.steps[2].math).toBe('D = 2² − 4 · 1 · 5 = 4 − 20 = −16');
    expect(result.steps.at(-1)).toEqual({
      title: 'Schlussfolgerung: Die Diskriminante ist negativ.',
      math: 'D = −16 < 0',
    });
    expect(result.note).toMatch(/negativ/);
  });

  it('meldet keine reelle Lösung bei x² + 4 = 0', () => {
    const result = solveEquation('x^2 + 4 = 0');

    expect(result.outcome).toBe('none');
    expect(result.steps.map((step) => step.math)).toEqual(['x² + 4 = 0', 'x² = −4']);
    expect(result.note).toMatch(/Quadratzahl/);
  });

  it('erkennt eine doppelte Lösung', () => {
    const result = solveEquation('x^2 - 6x + 9 = 0');

    expect(result.solutions).toEqual([
      { exactText: '3', decimalText: null, approximate: false },
    ]);
    expect(result.doubleRoot).toBe(true);
    expect(result.steps.at(-1)).toEqual({
      title: 'Lösungsformel einsetzen. Weil D = 0 ist, gibt es nur eine Lösung.',
      math: 'x = (6 ± 0) / 2 = 3',
    });
  });

  it('löst quadratische Gleichungen mit Dezimal- und Bruchkoeffizienten', () => {
    const result = solveEquation('0,5x^2 + x - 1 = 0');

    expect(result.solutions.map((solution) => solution.exactText)).toEqual([
      '−1 + √3',
      '−1 − √3',
    ]);
    expect(result.solutions.map((solution) => solution.decimalText)).toEqual([
      '≈ 0,732051',
      '≈ −2,732051',
    ]);
    expect(allText(result)).toContain('x = −1 ± √3');
  });

  it('löst quadratische Gleichungen mit irrationalen Lösungen und Nenner', () => {
    const result = solveEquation('x^2 - 3x + 1 = 0');

    expect(result.solutions.map((solution) => solution.exactText)).toEqual([
      '(3 + √5) / 2',
      '(3 − √5) / 2',
    ]);
    expect(result.solutions.map((solution) => solution.decimalText)).toEqual([
      '≈ 2,618034',
      '≈ 0,381966',
    ]);
    expect(result.steps.at(-1).math).toBe('x₂ = (3 − √5) / 2 ≈ 0,381966');
  });
});

describe('ungültige Eingaben bei Gleichungen', () => {
  it.each([
    ['', /Gib eine Gleichung ein/],
    ['   ', /Gib eine Gleichung ein/],
    ['2x + 5', /Gleichheitszeichen/],
    ['2x = 3 = 4', /nur ein Gleichheitszeichen/],
    ['= 5', /Auf beiden Seiten/],
    ['2x =', /Auf beiden Seiten/],
    ['2x + y = 5', /nur x/],
    ['2x + = 5', /unvollständig/],
    ['2x + * 3 = 5', /unvollständig/],
    ['2x + 3) = 5', /Klammer ist zu viel/],
    ['(2x + 3 = 5', /Klammer ist nicht geschlossen/],
    ['() = 5', /Klammer fehlt ein Term/],
    ['x/0 = 1', /Durch 0/],
    ['1/(x - 1) = 2', /Teilen durch Terme mit x/],
    ['x^3 = 8', /Grad größer als 2/],
    ['x^2 * x = 1', /Grad größer als 2/],
    ['(x + 1)^3 = 0', /Grad größer als 2/],
    ['x^2,5 = 4', /Exponent muss eine ganze Zahl sein/],
    ['x^-1 = 2', /Negative Exponenten/],
    ['2x = 4?', /Zeichen „\?“ wird nicht unterstützt/],
    ['x^ = 2', /Nach dem Zeichen \^ fehlt der Exponent/],
    ['2,5,3x = 1', /nur ein Komma/],
  ])('weist „%s“ mit einer klaren Meldung zurück', (input, message) => {
    expect(() => solveEquation(input)).toThrow(InputError);
    expect(() => solveEquation(input)).toThrow(message);
  });

  it('weist einen Bruch im Exponenten zurück', () => {
    expect(() => solveEquation('x^(1/2) = 3')).toThrow(/Exponent muss eine ganze Zahl sein/);
  });

  it('weist einen zu großen Exponenten bei Zahlen zurück', () => {
    expect(() => solveEquation('x + 2^30 = 1')).toThrow(/Exponent ist zu groß/);
  });
});
