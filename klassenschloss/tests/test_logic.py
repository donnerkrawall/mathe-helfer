from fractions import Fraction

import pytest

import logic


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("0", Fraction(0)),
        ("12", Fraction(12)),
        ("-4", Fraction(-4)),
        ("+7", Fraction(7)),
        ("  -15  ", Fraction(-15)),
        ("2,5", Fraction(5, 2)),
        ("2.5", Fraction(5, 2)),
        ("-0,25", Fraction(-1, 4)),
        (",5", Fraction(1, 2)),
        (".5", Fraction(1, 2)),
        ("3/4", Fraction(3, 4)),
        ("-1/2", Fraction(-1, 2)),
        ("6/-8", Fraction(-3, 4)),
        ("-6/-8", Fraction(3, 4)),
        (" 3 / 4 ", Fraction(3, 4)),
        ("−3", Fraction(-3)),
    ],
)
def test_parse_number_accepts_allowed_forms(raw, expected):
    assert logic.parse_number(raw) == expected


@pytest.mark.parametrize(
    "raw",
    ["", "   ", None, "abc", "12a", "1/0", "3/4/5", "1,2/3", "12,", "1 2", "--3", "NaN", "inf", "50%"],
)
def test_parse_number_rejects_invalid_input(raw):
    with pytest.raises(logic.NumberParseError):
        logic.parse_number(raw)


def test_parse_number_zero_denominator_message():
    with pytest.raises(logic.NumberParseError) as excinfo:
        logic.parse_number("3/0")
    assert "Nenner" in str(excinfo.value)
    assert "0" in str(excinfo.value)


def test_parse_number_fraction_message():
    with pytest.raises(logic.NumberParseError) as excinfo:
        logic.parse_number("1,5/2")
    assert "3/4" in str(excinfo.value)
    assert "ganze Zahlen" in str(excinfo.value)


def test_format_and_parse_stored_value_roundtrip():
    value = Fraction(61, 4)
    stored = logic.format_value(value)
    assert stored == "61/4"
    assert logic.parse_stored_value(stored) == value


def test_testdata_sum_is_exact():
    solutions = [logic.parse_number("12"), logic.parse_number("2,5"), logic.parse_number("3/4")]
    code = logic.sum_solutions(solutions)
    assert code == Fraction(61, 4)
    assert code == Fraction(1525, 100)
    assert float(code) == 15.25


@pytest.mark.parametrize("entered", ["15,25", "15.25", "61/4", "1525/100", "15,24", "15,26", "15.24", "15.26"])
def test_code_is_correct_within_tolerance(entered):
    code = Fraction(61, 4)
    assert logic.code_is_correct(entered, code) is True


@pytest.mark.parametrize("entered", ["15,23", "15,27", "15", "16", "60/4", "15.28"])
def test_code_is_wrong_outside_tolerance(entered):
    code = Fraction(61, 4)
    assert logic.code_is_correct(entered, code) is False


def test_tolerance_is_exactly_one_hundredth_and_inclusive():
    assert logic.TOLERANCE == Fraction(1, 100)
    expected = Fraction(3, 4)
    assert logic.values_match(Fraction(76, 100), expected) is True   # +0,01
    assert logic.values_match(Fraction(74, 100), expected) is True   # -0,01
    assert logic.values_match(Fraction(77, 100), expected) is False  # +0,02
    assert logic.values_match(Fraction(73, 100), expected) is False  # -0,02


def test_code_is_correct_rejects_invalid_format():
    with pytest.raises(logic.NumberParseError):
        logic.code_is_correct("summe", Fraction(15, 1))


def test_wrong_task_labels_only_returns_labels_and_uses_tolerance():
    tasks = [
        {"id": 1, "label": "1", "solution": Fraction(12)},
        {"id": 2, "label": "2a", "solution": Fraction(5, 2)},
        {"id": 3, "label": "3", "solution": Fraction(3, 4)},
    ]
    # 0,76 liegt nur 0,01 neben 3/4 und gilt deshalb als richtig.
    assert logic.wrong_task_labels(tasks, {1: "12", 2: "2.5", 3: "0,76"}) == []

    wrong = logic.wrong_task_labels(tasks, {1: "12", 2: "2,4", 3: "0,5"})
    assert wrong == ["2a", "3"]

    # Leere und ungültige Eingaben zählen als falsch.
    assert logic.wrong_task_labels(tasks, {1: "", 2: "abc", 3: "  "}) == ["1", "2a", "3"]

    # Es werden niemals Lösungen zurückgegeben.
    assert all(label in ("1", "2a", "3") for label in wrong)
    assert "3/4" not in wrong
    assert "2,5" not in wrong


def test_wrong_task_labels_uses_exact_fraction_arithmetic():
    tasks = [{"id": 1, "label": "A", "solution": Fraction(1, 3)}]
    assert logic.wrong_task_labels(tasks, {1: "1/3"}) == []
    assert logic.wrong_task_labels(tasks, {1: "0,34"}) == []
    assert logic.wrong_task_labels(tasks, {1: "0,32"}) == ["A"]
