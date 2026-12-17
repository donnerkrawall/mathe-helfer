import { InputError } from './errors.js';
import { Fraction, parseDecimalToFraction } from './fraction.js';
import {
  decimalInfo,
  formatApproxNumber,
  formatFraction,
  formatInteger,
  formatNumber,
} from './format.js';

const ZERO = new Fraction(0n);
const ONE = new Fraction(1n);
const FOUR = new Fraction(4n);

const DEGREE_MESSAGE =
  'Der Term hat einen Grad größer als 2. Dieser Helfer löst lineare und quadratische Gleichungen.';
const INCOMPLETE_MESSAGE =
  'Die Gleichung ist unvollständig oder enthält ein Rechenzeichen zu viel.';

/* --------------------------------------------------------------------------
 * Polynomials up to degree 2: [constant, x coefficient, x² coefficient]
 * ------------------------------------------------------------------------ */

function poly(constant = ZERO, linear = ZERO, quadratic = ZERO) {
  return [constant, linear, quadratic];
}

function polyAdd(a, b) {
  return [a[0].add(b[0]), a[1].add(b[1]), a[2].add(b[2])];
}

function polySub(a, b) {
  return [a[0].sub(b[0]), a[1].sub(b[1]), a[2].sub(b[2])];
}

function polyNeg(a) {
  return [a[0].neg(), a[1].neg(), a[2].neg()];
}

function polyMul(a, b) {
  const result = [ZERO, ZERO, ZERO];

  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      if (a[i].isZero() || b[j].isZero()) continue;

      const degree = i + j;
      if (degree > 2) {
        throw new InputError(DEGREE_MESSAGE);
      }

      result[degree] = result[degree].add(a[i].mul(b[j]));
    }
  }

  return result;
}

function polyDivide(numerator, denominator) {
  if (!denominator[1].isZero() || !denominator[2].isZero()) {
    throw new InputError(
      'Teilen durch Terme mit x wird in dieser Version nicht unterstützt. Schreibe den Bruch stattdessen als Faktor, zum Beispiel x/2 statt 1/x.',
    );
  }

  if (denominator[0].isZero()) {
    throw new InputError('Durch 0 darf man nicht teilen.');
  }

  const factor = ONE.div(denominator[0]);
  return [numerator[0].mul(factor), numerator[1].mul(factor), numerator[2].mul(factor)];
}

function polyPower(base, exponentPoly) {
  if (!exponentPoly[1].isZero() || !exponentPoly[2].isZero()) {
    throw new InputError('Der Exponent darf kein x enthalten.');
  }

  if (!exponentPoly[0].isInteger()) {
    throw new InputError('Der Exponent muss eine ganze Zahl sein.');
  }

  const exponent = exponentPoly[0].n;
  const baseHasVariable = !base[1].isZero() || !base[2].isZero();

  if (!baseHasVariable) {
    if (exponent > 20n || exponent < -20n) {
      throw new InputError('Der Exponent ist zu groß. Erlaubt sind ganze Zahlen von −20 bis 20.');
    }
    return poly(base[0].pow(exponent));
  }

  if (exponent < 0n) {
    throw new InputError('Negative Exponenten sind bei Termen mit x nicht erlaubt.');
  }

  if (exponent === 0n) return poly(ONE);
  if (exponent > 2n) throw new InputError(DEGREE_MESSAGE);

  let result = poly(ONE);
  for (let i = 0n; i < exponent; i += 1n) {
    result = polyMul(result, base);
  }
  return result;
}

/* --------------------------------------------------------------------------
 * Input normalization, tokenizer and parser
 * ------------------------------------------------------------------------ */

function normalizeEquation(raw) {
  return String(raw ?? '')
    .replace(/[−–]/g, '-')
    .replace(/[·×⋅∙]/g, '*')
    .replace(/[:÷]/g, '/')
    .replace(/¹/g, '^1')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');
}

function tokenize(text) {
  const tokens = [];
  let index = 0;

  while (index < text.length) {
    const character = text[index];

    if (/[0-9.]/.test(character)) {
      const match = text.slice(index).match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
      if (!match) {
        throw new InputError('Eine Zahl ist nicht vollständig, zum Beispiel 2,5.');
      }

      const value = match[0];
      index += value.length;

      if (text[index] === '.') {
        throw new InputError('Eine Zahl darf nur ein Komma haben, zum Beispiel 2,5.');
      }

      tokens.push({ type: 'number', value });
      continue;
    }

    if (character === 'x' || character === 'X') {
      tokens.push({ type: 'x' });
      index += 1;
      continue;
    }

    if ('+-*/^'.includes(character)) {
      tokens.push({ type: 'op', value: character });
      index += 1;
      continue;
    }

    if (character === '(' || character === ')') {
      tokens.push({ type: character === '(' ? 'lparen' : 'rparen' });
      index += 1;
      continue;
    }

    if (/[a-zA-Z]/.test(character)) {
      throw new InputError('Nutze als Variable nur x. Andere Buchstaben werden nicht unterstützt.');
    }

    throw new InputError(
      `Das Zeichen „${character}“ wird nicht unterstützt. Erlaubt sind Zahlen, x, Klammern und + − · : ^.`,
    );
  }

  return tokens;
}

function parsePolynomial(tokens) {
  let position = 0;

  const peek = () => tokens[position];
  const consume = () => tokens[position++];

  function parseExpression() {
    let value = parseTerm();

    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const operator = consume().value;
      const right = parseTerm();
      value = operator === '+' ? polyAdd(value, right) : polySub(value, right);
    }

    return value;
  }

  function parseTerm() {
    let value = parseUnary();

    while (true) {
      const token = peek();
      if (!token) break;

      if (token.type === 'op' && (token.value === '*' || token.value === '/')) {
        consume();
        const right = parseUnary();
        value = token.value === '*' ? polyMul(value, right) : polyDivide(value, right);
        continue;
      }

      // Implicit multiplication: 2x, 3(x + 1), (x + 1)(x - 1), x(x + 2)
      if (token.type === 'number' || token.type === 'x' || token.type === 'lparen') {
        const right = parseUnary();
        value = polyMul(value, right);
        continue;
      }

      break;
    }

    return value;
  }

  function parseUnary() {
    const token = peek();

    if (token?.type === 'op' && token.value === '+') {
      consume();
      return parseUnary();
    }

    if (token?.type === 'op' && token.value === '-') {
      consume();
      return polyNeg(parseUnary());
    }

    return parsePower();
  }

  function parsePower() {
    let base = parsePrimary();

    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      if (!peek()) {
        throw new InputError('Nach dem Zeichen ^ fehlt der Exponent.');
      }
      const exponent = parseUnary();
      base = polyPower(base, exponent);
    }

    return base;
  }

  function parsePrimary() {
    const token = peek();

    if (!token) {
      throw new InputError(INCOMPLETE_MESSAGE);
    }

    if (token.type === 'number') {
      consume();
      return poly(parseDecimalToFraction(token.value));
    }

    if (token.type === 'x') {
      consume();
      return poly(ZERO, ONE, ZERO);
    }

    if (token.type === 'lparen') {
      consume();
      if (peek()?.type === 'rparen') {
        throw new InputError('In der Klammer fehlt ein Term.');
      }

      const inner = parseExpression();
      const closing = peek();

      if (!closing) {
        throw new InputError('Eine Klammer ist nicht geschlossen.');
      }
      if (closing.type !== 'rparen') {
        throw new InputError('Eine Klammer ist nicht geschlossen.');
      }

      consume();
      return inner;
    }

    if (token.type === 'rparen') {
      throw new InputError('Eine Klammer ist zu viel oder steht an der falschen Stelle.');
    }

    throw new InputError(INCOMPLETE_MESSAGE);
  }

  const result = parseExpression();

  if (position < tokens.length) {
    if (tokens[position].type === 'rparen') {
      throw new InputError('Eine Klammer ist zu viel.');
    }
    throw new InputError(INCOMPLETE_MESSAGE);
  }

  return result;
}

/* --------------------------------------------------------------------------
 * Display helpers
 * ------------------------------------------------------------------------ */

function parenthesizeFraction(text) {
  return text.includes('/') ? `(${text})` : text;
}

function termBody(fraction, degree) {
  const value = fraction.abs();

  if (degree === 0) return formatNumber(value);

  const variable = degree === 2 ? 'x²' : 'x';
  if (value.isOne()) return variable;

  return `${parenthesizeFraction(formatNumber(value))}${variable}`;
}

export function formatPolynomial(polynomial) {
  const parts = [];

  for (const degree of [2, 1, 0]) {
    if (!polynomial[degree].isZero()) {
      parts.push({ coefficient: polynomial[degree], degree });
    }
  }

  if (parts.length === 0) return '0';

  let text = '';
  parts.forEach(({ coefficient, degree }, index) => {
    const negative = coefficient.n < 0n;
    if (index === 0) {
      text += `${negative ? '−' : ''}${termBody(coefficient, degree)}`;
    } else {
      text += ` ${negative ? '−' : '+'} ${termBody(coefficient, degree)}`;
    }
  });

  return text;
}

function formatDivisor(fraction) {
  const text = formatNumber(fraction);
  return text.includes('/') ? `(${text})` : text;
}

function formatRadicand(fraction) {
  const text = formatNumber(fraction);
  return text.includes('/') ? `(${text})` : text;
}

function factorText(fraction) {
  const text = formatNumber(fraction);
  return fraction.n < 0n || text.includes('/') ? `(${text})` : text;
}

function squareText(fraction) {
  const text = formatNumber(fraction);
  return fraction.n < 0n || text.includes('/') ? `(${text})²` : `${text}²`;
}

function radicalRootText(sign, negB, radicand, denominator) {
  const sqrtTerm = `√${radicand}`;
  const divisor = formatDivisor(denominator);

  if (negB.isZero()) {
    const prefix = sign === '+' ? '' : '−';
    return denominator.isOne() ? `${prefix}${sqrtTerm}` : `${prefix}${sqrtTerm} / ${divisor}`;
  }

  const numerator = `${formatNumber(negB)} ${sign} ${sqrtTerm}`;
  return denominator.isOne() ? numerator : `(${numerator}) / ${divisor}`;
}

function formulaExpression(numerator, denominator) {
  return denominator.isOne() ? numerator : `(${numerator}) / ${formatDivisor(denominator)}`;
}

/* --------------------------------------------------------------------------
 * Results and number helpers
 * ------------------------------------------------------------------------ */

function solutionFromFraction(fraction) {
  if (fraction.d === 1n) {
    return {
      exactText: formatInteger(fraction.n),
      decimalText: null,
      approximate: false,
    };
  }

  const info = decimalInfo(fraction, 6);
  return {
    exactText: formatFraction(fraction),
    decimalText: `${info.exactWithinPlaces ? '=' : '≈'} ${info.text}`,
    approximate: !info.exactWithinPlaces,
  };
}

function solutionFromRadical(exactText, approximateValue) {
  return {
    exactText,
    decimalText: `≈ ${formatApproxNumber(approximateValue)}`,
    approximate: true,
  };
}

function integerSqrt(value) {
  if (value < 0n) throw new RangeError('Keine Wurzel aus einer negativen Zahl.');
  if (value < 2n) return value;

  let x = value;
  let y = (x + 1n) / 2n;

  while (y < x) {
    x = y;
    y = (x + value / x) / 2n;
  }

  return x;
}

function sqrtFraction(fraction) {
  if (fraction.n < 0n) return null;

  const numeratorRoot = integerSqrt(fraction.n);
  const denominatorRoot = integerSqrt(fraction.d);

  if (numeratorRoot * numeratorRoot !== fraction.n) return null;
  if (denominatorRoot * denominatorRoot !== fraction.d) return null;

  return new Fraction(numeratorRoot, denominatorRoot);
}

/* --------------------------------------------------------------------------
 * Linear equations
 * ------------------------------------------------------------------------ */

function concludeLinear(left, right, steps) {
  const leftConstant = left[0];
  const rightConstant = right[0];

  if (leftConstant.equals(rightConstant)) {
    return {
      type: 'linear',
      outcome: 'all',
      steps,
      solutions: [],
      note: 'Die Gleichung führt zu einer wahren Aussage, die immer gilt. Es gibt unendlich viele Lösungen.',
      doubleRoot: false,
    };
  }

  return {
    type: 'linear',
    outcome: 'none',
    steps,
    solutions: [],
    note: 'Die Gleichung führt zu einer falschen Aussage. Es gibt keine Lösung.',
    doubleRoot: false,
  };
}

function solveLinear(leftInput, rightInput) {
  const steps = [];
  let left = [leftInput[0], leftInput[1], ZERO];
  let right = [rightInput[0], rightInput[1], ZERO];

  steps.push({
    title: 'Beide Seiten vereinfachen.',
    math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
  });

  if (left[1].isZero() && right[1].isZero()) {
    return concludeLinear(left, right, steps);
  }

  if (left[1].isZero() && !right[1].isZero()) {
    [left, right] = [right, left];
    steps.push({
      title: 'Die Seiten tauschen, damit x links steht.',
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    });
  }

  if (!right[1].isZero()) {
    const rightX = right[1];
    left = [left[0], left[1].sub(rightX), ZERO];
    right = [right[0], ZERO, ZERO];

    steps.push({
      title: `Auf beiden Seiten ${termBody(rightX, 1)} ${rightX.n > 0n ? 'abziehen' : 'addieren'}.`,
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    });

    if (left[1].isZero()) {
      return concludeLinear(left, right, steps);
    }
  }

  const coefficient = left[1];

  if (!left[0].isZero()) {
    const constant = left[0];
    right = [right[0].sub(constant), ZERO, ZERO];
    left = [ZERO, coefficient, ZERO];

    steps.push({
      title: `Auf beiden Seiten ${formatNumber(constant.abs())} ${constant.n > 0n ? 'abziehen' : 'addieren'}.`,
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    });
  }

  const solution = right[0].div(coefficient);

  if (!coefficient.isOne()) {
    steps.push({
      title: `Auf beiden Seiten durch ${formatNumber(coefficient)} teilen.`,
      math: `x = ${formatNumber(solution)}`,
    });
  }

  return {
    type: 'linear',
    outcome: 'solutions',
    steps,
    solutions: [solutionFromFraction(solution)],
    note: null,
    doubleRoot: false,
  };
}

/* --------------------------------------------------------------------------
 * Pure quadratic equations (no x term after simplifying)
 * ------------------------------------------------------------------------ */

function solvePureQuadratic(leftInput, rightInput) {
  const steps = [
    {
      title: 'Beide Seiten vereinfachen.',
      math: `${formatPolynomial(leftInput)} = ${formatPolynomial(rightInput)}`,
    },
  ];

  let left = [...leftInput];
  let right = [...rightInput];

  // Equal x terms on both sides cancel out.
  if (!left[1].isZero() && !right[1].isZero()) {
    const xTerm = left[1];
    left = [left[0], ZERO, left[2]];
    right = [right[0], ZERO, right[2]];

    steps.push({
      title: `Auf beiden Seiten ${termBody(xTerm, 1)} ${xTerm.n > 0n ? 'abziehen' : 'addieren'}.`,
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    });
  }

  if (left[2].isZero()) {
    [left, right] = [right, left];
    steps.push({
      title: 'Die Seiten tauschen, damit x² links steht.',
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    });
  }

  if (!right[2].isZero()) {
    const rightSquare = right[2];
    left = [left[0], ZERO, left[2].sub(rightSquare)];
    right = [right[0], ZERO, ZERO];

    steps.push({
      title: `Auf beiden Seiten ${termBody(rightSquare, 2)} ${rightSquare.n > 0n ? 'abziehen' : 'addieren'}.`,
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    });
  }

  const coefficient = left[2];

  if (!left[0].isZero()) {
    const constant = left[0];
    left = [ZERO, ZERO, coefficient];
    right = [right[0].sub(constant), ZERO, ZERO];

    steps.push({
      title: `Auf beiden Seiten ${formatNumber(constant.abs())} ${constant.n > 0n ? 'abziehen' : 'addieren'}.`,
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    });
  }

  const value = right[0].div(coefficient);

  if (!coefficient.isOne()) {
    steps.push({
      title: `Auf beiden Seiten durch ${formatNumber(coefficient)} teilen.`,
      math: `x² = ${formatNumber(value)}`,
    });
  }

  if (value.isZero()) {
    steps.push({
      title: 'Auf beiden Seiten die Wurzel ziehen.',
      math: 'x = 0',
    });

    return {
      type: 'quadratic',
      outcome: 'solutions',
      steps,
      solutions: [solutionFromFraction(ZERO)],
      note: null,
      doubleRoot: true,
    };
  }

  if (value.n < 0n) {
    return {
      type: 'quadratic',
      outcome: 'none',
      steps,
      solutions: [],
      note: 'Eine Quadratzahl ist nie negativ. Deshalb gibt es keine Lösung in den reellen Zahlen.',
      doubleRoot: false,
    };
  }

  const root = sqrtFraction(value);
  const radicand = formatRadicand(value);

  if (root) {
    steps.push({
      title: 'Auf beiden Seiten die Wurzel ziehen. Beachte: Es gibt eine positive und eine negative Lösung.',
      math: `x = ±√${radicand} = ±${formatNumber(root)}`,
    });

    return {
      type: 'quadratic',
      outcome: 'solutions',
      steps,
      solutions: [solutionFromFraction(root), solutionFromFraction(root.neg())],
      note: null,
      doubleRoot: false,
    };
  }

  steps.push({
    title: 'Auf beiden Seiten die Wurzel ziehen. Beachte: Es gibt eine positive und eine negative Lösung.',
    math: `x = ±√${radicand}`,
  });

  const rootNumber = Math.sqrt(value.toNumber());

  return {
    type: 'quadratic',
    outcome: 'solutions',
    steps,
    solutions: [
      solutionFromRadical(`√${radicand}`, rootNumber),
      solutionFromRadical(`−√${radicand}`, -rootNumber),
    ],
    note: 'Die Wurzeln sind nicht rational. Die Dezimalwerte sind auf 6 Nachkommastellen gerundet.',
    doubleRoot: false,
  };
}

/* --------------------------------------------------------------------------
 * General quadratic equations (with an x term)
 * ------------------------------------------------------------------------ */

function solveGeneralQuadratic(left, right, allTermsLeft) {
  const steps = [
    {
      title: 'Beide Seiten vereinfachen.',
      math: `${formatPolynomial(left)} = ${formatPolynomial(right)}`,
    },
  ];

  const rightIsZero = right[0].isZero() && right[1].isZero() && right[2].isZero();

  if (!rightIsZero) {
    steps.push({
      title: 'Alle Terme auf die linke Seite bringen.',
      math: `${formatPolynomial(allTermsLeft)} = 0`,
    });
  }

  let [c, b, a] = allTermsLeft;

  if (a.n < 0n) {
    a = a.neg();
    b = b.neg();
    c = c.neg();

    steps.push({
      title: 'Mit −1 multiplizieren, damit vor x² kein Minus steht.',
      math: `${formatPolynomial([c, b, a])} = 0`,
    });
  }

  steps.push({
    title: 'Koeffizienten ablesen.',
    math: `a = ${formatNumber(a)}, b = ${formatNumber(b)}, c = ${formatNumber(c)}`,
  });

  const denominator = new Fraction(2n).mul(a);
  const negativeB = b.neg();
  const bSquared = b.mul(b);
  const fourAC = FOUR.mul(a).mul(c);
  const discriminant = bSquared.sub(fourAC);
  const subtraction =
    fourAC.n < 0n ? `− (${formatNumber(fourAC)})` : `− ${formatNumber(fourAC)}`;

  steps.push({
    title: 'Diskriminante berechnen: D = b² − 4ac.',
    math: `D = ${squareText(b)} − 4 · ${factorText(a)} · ${factorText(c)} = ${formatNumber(bSquared)} ${subtraction} = ${formatNumber(discriminant)}`,
  });

  if (discriminant.n < 0n) {
    steps.push({
      title: 'Schlussfolgerung: Die Diskriminante ist negativ.',
      math: `D = ${formatNumber(discriminant)} < 0`,
    });

    return {
      type: 'quadratic',
      outcome: 'none',
      steps,
      solutions: [],
      note: 'Die Diskriminante D ist negativ. Eine Quadratwurzel aus einer negativen Zahl ist in den reellen Zahlen nicht definiert. Deshalb gibt es keine Lösung.',
      doubleRoot: false,
    };
  }

  const rootOfDiscriminant = sqrtFraction(discriminant);

  if (discriminant.isZero()) {
    const solution = negativeB.div(denominator);

    steps.push({
      title: 'Lösungsformel einsetzen. Weil D = 0 ist, gibt es nur eine Lösung.',
      math: `x = ${formulaExpression(`${formatNumber(negativeB)} ± 0`, denominator)} = ${formatNumber(solution)}`,
    });

    return {
      type: 'quadratic',
      outcome: 'solutions',
      steps,
      solutions: [solutionFromFraction(solution)],
      note: null,
      doubleRoot: true,
    };
  }

  if (rootOfDiscriminant) {
    const rootText = formatNumber(rootOfDiscriminant);
    const first = negativeB.add(rootOfDiscriminant).div(denominator);
    const second = negativeB.sub(rootOfDiscriminant).div(denominator);

    steps.push({
      title: 'Lösungsformel (Mitternachtsformel) einsetzen.',
      math: `x = ${formulaExpression(`${formatNumber(negativeB)} ± ${rootText}`, denominator)}`,
    });

    steps.push({
      title: 'Fall mit Plus.',
      math: `x₁ = ${formulaExpression(`${formatNumber(negativeB)} + ${rootText}`, denominator)} = ${formatNumber(first)}`,
    });

    steps.push({
      title: 'Fall mit Minus.',
      math: `x₂ = ${formulaExpression(`${formatNumber(negativeB)} − ${rootText}`, denominator)} = ${formatNumber(second)}`,
    });

    return {
      type: 'quadratic',
      outcome: 'solutions',
      steps,
      solutions: [solutionFromFraction(first), solutionFromFraction(second)],
      note: null,
      doubleRoot: false,
    };
  }

  const radicand = formatRadicand(discriminant);
  const sqrtTerm = `√${radicand}`;

  steps.push({
    title: 'Lösungsformel (Mitternachtsformel) einsetzen.',
    math: `x = ${formulaExpression(`${formatNumber(negativeB)} ± ${sqrtTerm}`, denominator)}`,
  });

  const denominatorNumber = denominator.toNumber();
  const negativeBNumber = negativeB.toNumber();
  const firstNumber = (negativeBNumber + Math.sqrt(discriminant.toNumber())) / denominatorNumber;
  const secondNumber = (negativeBNumber - Math.sqrt(discriminant.toNumber())) / denominatorNumber;

  steps.push({
    title: 'Fall mit Plus.',
    math: `x₁ = ${formulaExpression(`${formatNumber(negativeB)} + ${sqrtTerm}`, denominator)} ≈ ${formatApproxNumber(firstNumber)}`,
  });

  steps.push({
    title: 'Fall mit Minus.',
    math: `x₂ = ${formulaExpression(`${formatNumber(negativeB)} − ${sqrtTerm}`, denominator)} ≈ ${formatApproxNumber(secondNumber)}`,
  });

  return {
    type: 'quadratic',
    outcome: 'solutions',
    steps,
    solutions: [
      solutionFromRadical(radicalRootText('+', negativeB, radicand, denominator), firstNumber),
      solutionFromRadical(radicalRootText('−', negativeB, radicand, denominator), secondNumber),
    ],
    note: 'Die Lösungen enthalten eine Quadratwurzel und sind nicht rational. Die Dezimalwerte sind auf 6 Nachkommastellen gerundet.',
    doubleRoot: false,
  };
}

/* --------------------------------------------------------------------------
 * Public entry point
 * ------------------------------------------------------------------------ */

export function solveEquation(raw) {
  const normalized = normalizeEquation(raw);

  if (!normalized) {
    throw new InputError('Gib eine Gleichung ein, zum Beispiel 2x + 5 = 13.');
  }

  const equalsCount = [...normalized].filter((character) => character === '=').length;

  if (equalsCount === 0) {
    throw new InputError('Schreibe eine Gleichung mit Gleichheitszeichen, zum Beispiel 2x + 5 = 13.');
  }

  if (equalsCount > 1) {
    throw new InputError('Eine Gleichung darf nur ein Gleichheitszeichen enthalten.');
  }

  const [leftText, rightText] = normalized.split('=');

  if (!leftText || !rightText) {
    throw new InputError(
      'Auf beiden Seiten des Gleichheitszeichens muss ein Term stehen, zum Beispiel 2x + 5 = 13.',
    );
  }

  const left = parsePolynomial(tokenize(leftText));
  const right = parsePolynomial(tokenize(rightText));
  const allTermsLeft = polySub(left, right);

  if (allTermsLeft[2].isZero()) {
    return solveLinear(left, right);
  }

  if (allTermsLeft[1].isZero()) {
    return solvePureQuadratic(left, right);
  }

  return solveGeneralQuadratic(left, right, allTermsLeft);
}
