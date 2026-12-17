"""Rechenlogik für Klassenschloss: Zahlen lesen und exakt vergleichen."""

from fractions import Fraction
import re

# Zwei Werte gelten als gleich, wenn sie höchstens 0,01 auseinanderliegen.
TOLERANCE = Fraction(1, 100)


class NumberParseError(ValueError):
    """Wird ausgelöst, wenn eine Eingabe keine erlaubte Zahl ist."""


_INTEGER_RE = re.compile(r"^[+-]?\d+$")
_DECIMAL_RE = re.compile(r"^[+-]?(?:\d+[.,]\d+|[.,]\d+)$")
_FRACTION_RE = re.compile(r"^([+-]?\d+)\s*/\s*([+-]?\d+)$")


def parse_number(raw):
    """Liest eine ganze Zahl, Dezimalzahl oder einen Bruch als exakten Bruch.

    Erlaubt sind:
    - ganze Zahlen, auch negativ: 12, -4, +7
    - Dezimalzahlen mit Komma oder Punkt: 2,5, 2.5, -0,25
    - Brüche aus ganzen Zahlen: 3/4, -1/2, 6/-8

    Der Rückgabewert ist immer ein fractions.Fraction, also exakt.
    """
    if raw is None:
        raise NumberParseError("Bitte gib eine Zahl oder einen Bruch ein.")

    text = str(raw).strip().replace("−", "-")
    if not text:
        raise NumberParseError("Bitte gib eine Zahl oder einen Bruch ein.")

    if _INTEGER_RE.match(text):
        return Fraction(int(text), 1)

    if _DECIMAL_RE.match(text):
        return Fraction(text.replace(",", "."))

    fraction_match = _FRACTION_RE.match(text)
    if fraction_match:
        numerator = int(fraction_match.group(1))
        denominator = int(fraction_match.group(2))
        if denominator == 0:
            raise NumberParseError("Der Nenner darf nicht 0 sein.")
        return Fraction(numerator, denominator)

    if "/" in text:
        raise NumberParseError(
            "Bitte schreibe Brüche wie 3/4, also oben und unten ganze Zahlen."
        )

    raise NumberParseError(
        "Bitte gib eine ganze Zahl, eine Dezimalzahl (z. B. 2,5) oder einen Bruch (z. B. 3/4) ein."
    )


def format_value(value):
    """Schreibt einen exakten Bruch für die Speicherung, zum Beispiel 61/4."""
    return f"{value.numerator}/{value.denominator}"


def parse_stored_value(text):
    """Liest einen gespeicherten exakten Bruch wieder ein."""
    return Fraction(str(text))


def sum_solutions(values):
    """Addiert exakte Brüche und gibt die Summe als Fraction zurück."""
    total = Fraction(0, 1)
    for value in values:
        total += value
    return total


def values_match(value, expected, tolerance=TOLERANCE):
    """Prüft zwei Brüche mit Toleranz (Standard: 0,01, einschließlich Rand)."""
    return abs(value - expected) <= tolerance


def code_is_correct(code_raw, expected_code, tolerance=TOLERANCE):
    """Prüft einen eingegebenen Code gegen die erwartete Summe.

    Löst NumberParseError aus, wenn der Code keine erlaubte Zahl ist.
    """
    entered = parse_number(code_raw)
    return values_match(entered, expected_code, tolerance)


def wrong_task_labels(tasks, answers):
    """Nennt die Aufgabennummern, deren Schülereingaben nicht zur Lösung passen.

    tasks: Liste von Wörterbüchern mit id, label und solution (Fraction).
    answers: Wörterbuch task_id -> eingegebener Text.

    Leere oder ungültige Eingaben zählen als falsch. Lösungen werden nie
    zurückgegeben, nur die Aufgabennummern.
    """
    wrong = []
    for task in tasks:
        raw = answers.get(task["id"], "")
        try:
            entered = parse_number(raw)
        except NumberParseError:
            wrong.append(task["label"])
            continue
        if not values_match(entered, task["solution"]):
            wrong.append(task["label"])
    return wrong
