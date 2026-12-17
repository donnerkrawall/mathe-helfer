import '@fontsource-variable/atkinson-hyperlegible-next/wght.css';
import '@fontsource-variable/stix-two-text/wght.css';
import '@fontsource-variable/stix-two-text/wght-italic.css';
import './styles.css';

import { InputError } from './lib/errors.js';
import { solveEquation } from './lib/equations.js';
import {
  calculateFractions,
  convertToDecimal,
  reduceFraction,
} from './lib/fractions.js';
import { decimalInfo, formatInteger } from './lib/format.js';
import { calculatePercent } from './lib/percent.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* --------------------------------------------------------------------------
 * Shared rendering helpers
 * ------------------------------------------------------------------------ */

function createEmptyState({ glyph, fraction = false, title, text }) {
  const wrapper = element('div', 'empty-state');
  const glyphNode = element(
    'p',
    `empty-glyph${fraction ? ' empty-glyph--fraction' : ''}`,
  );
  glyphNode.setAttribute('aria-hidden', 'true');

  if (fraction) {
    const bar = element('span', 'empty-glyph-bar');
    glyphNode.append(element('span', '', '?'), bar, element('span', '', '?'));
  } else {
    glyphNode.textContent = glyph;
  }

  wrapper.append(
    glyphNode,
    element('p', 'empty-title', title),
    element('p', 'empty-text', text),
  );
  return wrapper;
}

function renderEmptyState(container, state) {
  container.replaceChildren(createEmptyState(state));
}

function renderSteps(steps) {
  const list = element('ol', 'steps');

  steps.forEach((step, index) => {
    const item = element('li', 'step');
    const number = element('span', 'step-number', String(index + 1));
    number.setAttribute('aria-hidden', 'true');

    const body = element('div', 'step-body');
    body.append(
      element('p', 'step-title', step.title),
      element('p', 'step-math', step.math),
    );

    item.append(number, body);
    list.append(item);
  });

  return list;
}

function appendSteps(fragment, steps) {
  fragment.append(
    element('hr', 'result-divider'),
    element('h3', 'steps-heading', 'Rechenweg'),
    renderSteps(steps),
  );
}

function createFractionStack(fraction) {
  const stack = element('span', 'fraction-stack fraction-stack--big');
  stack.setAttribute('role', 'img');
  stack.setAttribute(
    'aria-label',
    `${formatInteger(fraction.n)} geteilt durch ${fraction.d}`,
  );

  const bar = element('span', 'fraction-stack__bar');
  bar.setAttribute('aria-hidden', 'true');

  stack.append(
    element('span', 'fraction-stack__num', formatInteger(fraction.n)),
    bar,
    element('span', 'fraction-stack__den', fraction.d.toString()),
  );

  return stack;
}

const mobileViewport = window.matchMedia('(max-width: 900px)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function revealResult(container) {
  if (!mobileViewport.matches) return;

  window.requestAnimationFrame(() => {
    container.scrollIntoView({
      behavior: reducedMotion.matches ? 'auto' : 'smooth',
      block: 'start',
    });
  });
}

/* --------------------------------------------------------------------------
 * Tabs
 * ------------------------------------------------------------------------ */

function initTabs() {
  const tabs = $$('[role="tab"]');

  const activate = (selectedTab, focusTab = false) => {
    tabs.forEach((tab) => {
      const selected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;

      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      if (panel) panel.hidden = !selected;
    });

    if (focusTab) selectedTab.focus();
  };

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      let nextIndex = null;

      if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;

      if (nextIndex === null) return;

      event.preventDefault();
      activate(tabs[nextIndex], true);
    });
  });

  const initial = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? tabs[0];
  activate(initial);
}

/* --------------------------------------------------------------------------
 * Equations
 * ------------------------------------------------------------------------ */

const equationForm = $('#equation-form');
const equationInput = $('#equation-input');
const equationError = $('#equation-error');
const equationResult = $('#equation-result');

const EMPTY_EQUATION = {
  glyph: 'x = ?',
  title: 'Noch keine Aufgabe.',
  text: 'Gib links eine Gleichung ein. Hier erscheint dann die Lösung mit Rechenweg.',
};

function setEquationError(message) {
  if (message) {
    equationError.textContent = message;
    equationError.hidden = false;
    equationInput.setAttribute('aria-invalid', 'true');
  } else {
    equationError.textContent = '';
    equationError.hidden = true;
    equationInput.removeAttribute('aria-invalid');
  }
}

function renderEquationResult(result) {
  const fragment = document.createDocumentFragment();
  const header = element('div', 'result-header');
  header.append(element('p', 'result-label', 'Lösung'));

  if (result.outcome === 'solutions') {
    const list = element('div', 'solution-list');
    const names = result.solutions.length === 2 ? ['x₁', 'x₂'] : ['x'];

    result.solutions.forEach((solution, index) => {
      const item = element('div', 'solution-item');
      const main = element('p', 'solution-main');
      main.append(
        element('span', 'solution-name', names[index] ?? `x${index + 1}`),
        document.createTextNode(` = ${solution.exactText}`),
      );
      item.append(main);

      if (solution.decimalText) {
        item.append(element('p', 'solution-note', solution.decimalText));
      }

      list.append(item);
    });

    header.append(list);

    if (result.doubleRoot) {
      header.append(element('p', 'result-meta', 'Doppelte Lösung'));
    }
  } else {
    const statement =
      result.outcome === 'all' ? 'Unendlich viele Lösungen' : 'Keine Lösung';
    header.append(element('p', 'result-value result-value--statement', statement));
  }

  fragment.append(header);

  if (result.note) {
    fragment.append(element('p', 'result-note', result.note));
  }

  appendSteps(fragment, result.steps);
  equationResult.replaceChildren(fragment);
}

function solveAndRenderEquation() {
  try {
    const result = solveEquation(equationInput.value);
    setEquationError('');
    renderEquationResult(result);
    revealResult(equationResult);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;

    setEquationError(error.message);
    renderEmptyState(equationResult, EMPTY_EQUATION);
    equationInput.focus();
  }
}

function initEquations() {
  renderEmptyState(equationResult, EMPTY_EQUATION);

  equationForm.addEventListener('submit', (event) => {
    event.preventDefault();
    solveAndRenderEquation();
  });

  equationInput.addEventListener('input', () => {
    if (!equationError.hidden) setEquationError('');
  });

  $$('[data-example]', equationForm).forEach((button) => {
    button.addEventListener('click', () => {
      equationInput.value = button.dataset.example;
      solveAndRenderEquation();
    });
  });
}

/* --------------------------------------------------------------------------
 * Fractions
 * ------------------------------------------------------------------------ */

const FRACTION_MODES = {
  calculate: {
    label: 'Brüche berechnen',
    title: 'Noch keine Rechnung.',
    text: 'Gib links zwei Brüche ein. Hier erscheint dann das Ergebnis mit Rechenweg.',
  },
  reduce: {
    label: 'Bruch kürzen',
    title: 'Noch kein Bruch.',
    text: 'Gib links einen Bruch ein. Er wird vollständig gekürzt und als Dezimalzahl angezeigt.',
    placeholderNumerator: '18',
    placeholderDenominator: '24',
  },
  decimal: {
    label: 'In Dezimalzahl umwandeln',
    title: 'Noch kein Bruch.',
    text: 'Gib links einen Bruch ein. Er wird in eine Dezimalzahl umgewandelt.',
    placeholderNumerator: '5',
    placeholderDenominator: '8',
  },
};

const fractionForm = $('#fraction-form');
const fractionError = $('#fraction-error');
const fractionResult = $('#fraction-result');
const fractionModeButtons = $$('[data-fraction-mode]');
const fractionCalculateFields = $('#fraction-fields-calculate');
const fractionSingleFields = $('#fraction-fields-single');
const fractionSingleExampleRows = {
  reduce: $('[data-single-example-row="reduce"]'),
  decimal: $('[data-single-example-row="decimal"]'),
};
const fractionSubmitLabel = $('#fraction-submit-label');
const fractionN1 = $('#fraction-n1');
const fractionD1 = $('#fraction-d1');
const fractionOp = $('#fraction-op');
const fractionN2 = $('#fraction-n2');
const fractionD2 = $('#fraction-d2');
const fractionSingleN = $('#fraction-single-n');
const fractionSingleD = $('#fraction-single-d');

let fractionMode = 'calculate';

function renderFractionEmpty(mode) {
  const config = FRACTION_MODES[mode];
  renderEmptyState(fractionResult, {
    fraction: true,
    title: config.title,
    text: config.text,
  });
}

function setFractionError(message) {
  fractionError.textContent = message ?? '';
  fractionError.hidden = !message;
}

function setFractionMode(mode) {
  if (!FRACTION_MODES[mode]) return;

  fractionMode = mode;
  const config = FRACTION_MODES[mode];

  fractionModeButtons.forEach((button) => {
    const active = button.dataset.fractionMode === mode;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  fractionCalculateFields.hidden = mode !== 'calculate';
  fractionSingleFields.hidden = mode === 'calculate';
  fractionSingleExampleRows.reduce.hidden = mode !== 'reduce';
  fractionSingleExampleRows.decimal.hidden = mode !== 'decimal';

  if (mode !== 'calculate') {
    fractionSingleN.placeholder = config.placeholderNumerator;
    fractionSingleD.placeholder = config.placeholderDenominator;
  }

  fractionSubmitLabel.textContent = config.label;
  setFractionError('');
  renderFractionEmpty(mode);
}

function renderFractionResult(data) {
  const fragment = document.createDocumentFragment();
  const header = element('div', 'result-header');
  const labels = {
    calculate: 'Ergebnis',
    reduce: 'Gekürzter Bruch',
    decimal: 'Dezimalzahl',
  };
  header.append(element('p', 'result-label', labels[data.mode]));

  if (data.mode === 'decimal') {
    const info = data.decimal;
    header.append(
      element('p', 'result-value', `${info.exactWithinPlaces ? '' : '≈ '}${info.text}`),
    );
  } else if (data.result.isInteger()) {
    header.append(element('p', 'result-value', formatInteger(data.result.n)));
  } else {
    const info = decimalInfo(data.result, 6);
    const main = element('div', 'result-main result-main--fraction');
    main.append(
      createFractionStack(data.result),
      element(
        'span',
        'fraction-decimal',
        `${info.exactWithinPlaces ? '=' : '≈'} ${info.text}`,
      ),
    );
    header.append(main);
  }

  fragment.append(header);

  if (data.note) {
    fragment.append(element('p', 'result-note', data.note));
  }

  appendSteps(fragment, data.steps);
  fractionResult.replaceChildren(fragment);
}

function runFractionCalculation() {
  setFractionError('');

  try {
    let data;

    if (fractionMode === 'calculate') {
      data = calculateFractions({
        n1: fractionN1.value,
        d1: fractionD1.value,
        op: fractionOp.value,
        n2: fractionN2.value,
        d2: fractionD2.value,
      });
    } else if (fractionMode === 'reduce') {
      data = reduceFraction(fractionSingleN.value, fractionSingleD.value);
    } else {
      data = convertToDecimal(fractionSingleN.value, fractionSingleD.value);
    }

    renderFractionResult(data);
    revealResult(fractionResult);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;

    setFractionError(error.message);
    renderFractionEmpty(fractionMode);
  }
}

function initFractions() {
  setFractionMode('calculate');

  fractionForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runFractionCalculation();
  });

  fractionForm.addEventListener('input', () => {
    if (!fractionError.hidden) setFractionError('');
  });

  fractionModeButtons.forEach((button) => {
    button.addEventListener('click', () => setFractionMode(button.dataset.fractionMode));
  });

  $('#fraction-example-calculate').addEventListener('click', () => {
    fractionN1.value = '1';
    fractionD1.value = '2';
    fractionOp.value = 'add';
    fractionN2.value = '1';
    fractionD2.value = '3';
    runFractionCalculation();
  });

  $$('[data-single-example]', fractionForm).forEach((button) => {
    button.addEventListener('click', () => {
      const [numerator, denominator] = button.dataset.singleExample.split('/');
      fractionSingleN.value = numerator;
      fractionSingleD.value = denominator;
      runFractionCalculation();
    });
  });
}

/* --------------------------------------------------------------------------
 * Percent
 * ------------------------------------------------------------------------ */

const PERCENT_MODES = {
  percentValue: {
    label: 'Prozentwert berechnen',
    inputs: { grundwert: '#percent-value-g', prozentsatz: '#percent-value-p' },
  },
  baseValue: {
    label: 'Grundwert berechnen',
    inputs: { prozentwert: '#percent-base-w', prozentsatz: '#percent-base-p' },
  },
  percentage: {
    label: 'Prozentsatz berechnen',
    inputs: { prozentwert: '#percent-rate-w', grundwert: '#percent-rate-g' },
  },
};

const PERCENT_EXAMPLES = {
  percentValue: { grundwert: '200', prozentsatz: '25' },
  baseValue: { prozentwert: '50', prozentsatz: '25' },
  percentage: { prozentwert: '50', grundwert: '200' },
};

const EMPTY_PERCENT = {
  glyph: '? %',
  title: 'Noch keine Aufgabe.',
  text: 'Gib links zwei Werte ein. Hier erscheint dann das Ergebnis mit Rechenweg.',
};

const percentForm = $('#percent-form');
const percentError = $('#percent-error');
const percentResult = $('#percent-result');
const percentSubmitLabel = $('#percent-submit-label');
const percentModeButtons = $$('[data-percent-mode]');
const percentFieldGroups = $$('[data-percent-fields]');

const percentInputs = Object.fromEntries(
  Object.entries(PERCENT_MODES).map(([mode, config]) => [
    mode,
    Object.fromEntries(
      Object.entries(config.inputs).map(([key, selector]) => [key, $(selector)]),
    ),
  ]),
);

let percentMode = 'percentValue';

function setPercentError(message) {
  percentError.textContent = message ?? '';
  percentError.hidden = !message;
}

function setPercentMode(mode) {
  if (!PERCENT_MODES[mode]) return;

  percentMode = mode;

  percentModeButtons.forEach((button) => {
    const active = button.dataset.percentMode === mode;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });

  percentFieldGroups.forEach((group) => {
    group.hidden = group.dataset.percentFields !== mode;
  });

  percentSubmitLabel.textContent = PERCENT_MODES[mode].label;
  setPercentError('');
  renderEmptyState(percentResult, EMPTY_PERCENT);
}

function renderPercentResult(data) {
  const fragment = document.createDocumentFragment();
  const header = element('div', 'result-header');
  header.append(element('p', 'result-label', 'Ergebnis'));

  const unit = data.unit ? '\u00A0%' : '';
  header.append(
    element(
      'p',
      'result-value',
      `${data.target} ${data.relation} ${data.decimal.text}${unit}`,
    ),
  );

  fragment.append(header);
  appendSteps(fragment, data.steps);
  percentResult.replaceChildren(fragment);
}

function runPercentCalculation() {
  setPercentError('');

  try {
    const fields = percentInputs[percentMode];
    const args = { mode: percentMode };

    Object.entries(fields).forEach(([key, input]) => {
      args[key] = input.value;
    });

    const data = calculatePercent(args);
    renderPercentResult(data);
    revealResult(percentResult);
  } catch (error) {
    if (!(error instanceof InputError)) throw error;

    setPercentError(error.message);
    renderEmptyState(percentResult, EMPTY_PERCENT);
  }
}

function initPercent() {
  setPercentMode('percentValue');

  percentForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runPercentCalculation();
  });

  percentForm.addEventListener('input', () => {
    if (!percentError.hidden) setPercentError('');
  });

  percentModeButtons.forEach((button) => {
    button.addEventListener('click', () => setPercentMode(button.dataset.percentMode));
  });

  $$('[data-percent-example]', percentForm).forEach((button) => {
    button.addEventListener('click', () => {
      const mode = button.dataset.percentExample;
      const values = PERCENT_EXAMPLES[mode];

      Object.entries(values).forEach(([key, value]) => {
        percentInputs[mode][key].value = value;
      });

      runPercentCalculation();
    });
  });
}

/* --------------------------------------------------------------------------
 * Start
 * ------------------------------------------------------------------------ */

initTabs();
initEquations();
initFractions();
initPercent();
