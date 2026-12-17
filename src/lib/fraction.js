import { InputError } from './errors.js';

export function absBigInt(value) {
  return value < 0n ? -value : value;
}

export function gcd(a, b) {
  let x = absBigInt(BigInt(a));
  let y = absBigInt(BigInt(b));

  while (y !== 0n) {
    const rest = x % y;
    x = y;
    y = rest;
  }

  return x;
}

export function lcm(a, b) {
  const x = absBigInt(BigInt(a));
  const y = absBigInt(BigInt(b));

  if (x === 0n || y === 0n) return 0n;
  return (x / gcd(x, y)) * y;
}

/**
 * Exact fraction with BigInt numerator and denominator.
 * The fraction is always reduced and the denominator is always positive.
 */
export class Fraction {
  constructor(numerator, denominator = 1n) {
    let n = BigInt(numerator);
    let d = BigInt(denominator);

    if (d === 0n) {
      throw new InputError('Der Nenner darf nicht 0 sein.');
    }

    if (n === 0n) {
      this.n = 0n;
      this.d = 1n;
      return;
    }

    if (d < 0n) {
      n = -n;
      d = -d;
    }

    const g = gcd(n, d);
    this.n = n / g;
    this.d = d / g;
  }

  static of(numerator, denominator = 1n) {
    return new Fraction(numerator, denominator);
  }

  add(other) {
    return new Fraction(this.n * other.d + other.n * this.d, this.d * other.d);
  }

  sub(other) {
    return new Fraction(this.n * other.d - other.n * this.d, this.d * other.d);
  }

  mul(other) {
    return new Fraction(this.n * other.n, this.d * other.d);
  }

  div(other) {
    if (other.n === 0n) {
      throw new InputError('Durch 0 darf man nicht teilen.');
    }
    return new Fraction(this.n * other.d, this.d * other.n);
  }

  neg() {
    return new Fraction(-this.n, this.d);
  }

  abs() {
    return new Fraction(absBigInt(this.n), this.d);
  }

  pow(exponent) {
    const e = BigInt(exponent);

    if (e === 0n) return new Fraction(1n);

    if (e < 0n) {
      if (this.n === 0n) {
        throw new InputError('Durch 0 darf man nicht teilen.');
      }
      return new Fraction(this.d, this.n).pow(-e);
    }

    return new Fraction(this.n ** e, this.d ** e);
  }

  isZero() {
    return this.n === 0n;
  }

  isOne() {
    return this.n === 1n && this.d === 1n;
  }

  isInteger() {
    return this.d === 1n;
  }

  equals(other) {
    return this.n === other.n && this.d === other.d;
  }

  compare(other) {
    const difference = this.n * other.d - other.n * this.d;
    if (difference < 0n) return -1;
    if (difference > 0n) return 1;
    return 0;
  }

  toNumber() {
    return Number(this.n) / Number(this.d);
  }

  toString() {
    return this.d === 1n ? this.n.toString() : `${this.n}/${this.d}`;
  }
}

/**
 * Reads a decimal number, with either a comma or a dot. The value is kept exact.
 */
export function parseDecimalToFraction(raw) {
  const text = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(',', '.');

  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) {
    throw new InputError('Bitte gib eine gültige Zahl ein, zum Beispiel 25 oder 12,5.');
  }

  let sign = 1n;
  let body = text;

  if (body[0] === '+' || body[0] === '-') {
    if (body[0] === '-') sign = -1n;
    body = body.slice(1);
  }

  const [integerPart = '0', decimalPart = ''] = body.split('.');
  const digits = `${integerPart || '0'}${decimalPart}`;
  const numerator = BigInt(digits) * sign;
  const denominator = 10n ** BigInt(decimalPart.length);

  return new Fraction(numerator, denominator);
}

export function parseIntegerText(raw) {
  const text = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '');

  if (!/^[+-]?\d+$/.test(text)) return null;
  return BigInt(text);
}
