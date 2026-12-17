"""Tests für Konten, Gruppen, Arbeitsblätter, Schloss-Regeln und Datenschutz."""

import math
import re
from fractions import Fraction

from werkzeug.security import check_password_hash

from conftest import (
    TEST_CODE,
    TEST_INVITE,
    TEST_PASSWORD,
    TEST_PIN,
    TEST_ROWS,
    create_group,
    create_worksheet,
    csrf_post,
    fetch_all,
    fetch_one,
    get_progress,
    get_student,
    get_tasks,
    join_student,
    logout,
    new_student_client,
    register_teacher,
    setup_classroom,
    submit_worksheet,
    visible_text,
)


# ---------------------------------------------------------------------------
# Grundlagen, Sitzung, CSRF
# ---------------------------------------------------------------------------


def test_session_cookie_flags_and_home_page(app, client):
    assert app.config["SESSION_COOKIE_HTTPONLY"] is True
    assert app.config["SESSION_COOKIE_SAMESITE"] == "Lax"

    response = client.get("/")
    assert response.status_code == 200
    cookie = response.headers.get("Set-Cookie", "")
    assert "HttpOnly" in cookie
    assert "SameSite=Lax" in cookie

    page = response.get_data(as_text=True)
    assert "Arbeitsblätter als Schloss" in visible_text(page)
    assert "Mathe-Schulprojekt" in visible_text(page)


def test_csrf_is_required_for_forms_and_fetch(app, client):
    # Anmeldung ohne CSRF-Token wird abgelehnt.
    response = client.post(
        "/lehrer/anmelden",
        data={"username": "frau-mueller", "password": TEST_PASSWORD},
    )
    assert response.status_code == 400
    assert "Sicherheitsprüfung" in visible_text(response.get_data(as_text=True))

    # Auch eingeloggte Lehrkräfte brauchen das Token für POST-Formulare.
    register_teacher(client)
    response = client.post("/lehrer/gruppen", data={"name": "Ohne Token"})
    assert response.status_code == 400
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM groups")["n"] == 0

    response = client.post("/lehrer/abmelden")
    assert response.status_code == 400
    assert client.get("/lehrer").status_code == 200

    # Mit Token funktioniert das Anlegen.
    created = csrf_post(client, "/lehrer/gruppen", {"name": "Mit Token"}, follow_redirects=True)
    assert created.status_code == 200
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM groups")["n"] == 1


# ---------------------------------------------------------------------------
# Registrierung, Anmeldung, Login-Begrenzung
# ---------------------------------------------------------------------------


def test_registration_requires_invite_code_and_hashes_password(app, client):
    response = register_teacher(client, invite="FALSCH", follow_redirects=True)
    assert response.status_code == 200
    assert "Einladungscode stimmt nicht" in visible_text(response.get_data(as_text=True))
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM teachers")["n"] == 0

    response = register_teacher(client, follow_redirects=False)
    assert response.status_code == 302
    assert response.headers["Location"].endswith("/lehrer")

    teacher = fetch_one(app, "SELECT * FROM teachers WHERE username = ?", ("frau-mueller",))
    assert teacher is not None
    assert teacher["password_hash"] != TEST_PASSWORD
    assert TEST_PASSWORD not in teacher["password_hash"]
    assert check_password_hash(teacher["password_hash"], TEST_PASSWORD) is True

    # Doppelter Benutzername wird abgelehnt (auch in anderer Schreibweise).
    other = app.test_client()
    response = register_teacher(other, username="FRAU-MUELLER", follow_redirects=True)
    assert response.status_code == 200
    assert "schon vergeben" in visible_text(response.get_data(as_text=True))
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM teachers")["n"] == 1


def test_registration_shows_helpful_message_without_configured_code(app, client):
    app.config["LEHRER_EINLADUNGSCODE"] = ""
    response = register_teacher(client, invite="irgendwas", follow_redirects=True)

    text = visible_text(response.get_data(as_text=True))
    assert "noch nicht eingerichtet" in text
    assert ".env" in text
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM teachers")["n"] == 0


def test_teacher_login_logout_and_sql_injection_attempt(app, client):
    register_teacher(client)
    logout(client, role="lehrer")

    response = client.get("/lehrer")
    assert response.status_code == 302
    assert "/lehrer/anmelden" in response.headers["Location"]

    response = csrf_post(
        client,
        "/lehrer/anmelden",
        {"username": "frau-mueller", "password": "falsch"},
        follow_redirects=True,
    )
    assert "Benutzername oder Passwort stimmt nicht" in visible_text(
        response.get_data(as_text=True)
    )

    # Ein klassischer SQL-Injection-Versuch darf nicht anmelden.
    response = csrf_post(
        client,
        "/lehrer/anmelden",
        {"username": "' OR 1=1 --", "password": "egal"},
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert client.get("/lehrer").status_code == 302

    response = csrf_post(
        client,
        "/lehrer/anmelden",
        {"username": "frau-mueller", "password": TEST_PASSWORD},
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert "Angemeldet als frau-mueller" in visible_text(response.get_data(as_text=True))

    logout(client, role="lehrer")
    assert client.get("/lehrer").status_code == 302


def test_teacher_login_is_limited_after_five_failures(client, fake_time):
    register_teacher(client)
    logout(client, role="lehrer")

    for _ in range(4):
        response = csrf_post(
            client,
            "/lehrer/anmelden",
            {"username": "frau-mueller", "password": "falsch"},
            follow_redirects=True,
        )
        assert "Benutzername oder Passwort stimmt nicht" in visible_text(
            response.get_data(as_text=True)
        )

    # Fünfter Fehlversuch setzt die Sperre.
    response = csrf_post(
        client,
        "/lehrer/anmelden",
        {"username": "frau-mueller", "password": "falsch"},
        follow_redirects=True,
    )
    assert "Zu viele Fehlversuche" in visible_text(response.get_data(as_text=True))

    # Auch das richtige Passwort wird während der Sperre abgelehnt.
    response = csrf_post(
        client,
        "/lehrer/anmelden",
        {"username": "frau-mueller", "password": TEST_PASSWORD},
        follow_redirects=True,
    )
    text = visible_text(response.get_data(as_text=True))
    assert "Zu viele Fehlversuche" in text
    assert "Angemeldet als" not in text
    assert client.get("/lehrer").status_code == 302

    fake_time["advance"](16 * 60)
    response = csrf_post(
        client,
        "/lehrer/anmelden",
        {"username": "frau-mueller", "password": TEST_PASSWORD},
        follow_redirects=True,
    )
    assert "Angemeldet als frau-mueller" in visible_text(response.get_data(as_text=True))


def test_student_pin_login_is_limited_after_five_failures(app, client, fake_time):
    group, _worksheet, student_client = setup_classroom(app, client)
    logout(student_client, role="schueler")

    for attempt in range(5):
        response = join_student(
            student_client, group["join_code"], nickname="Mika", pin="9999", follow_redirects=True
        )
        text = visible_text(response.get_data(as_text=True))
        if attempt < 4:
            assert "Spitzname oder PIN stimmt nicht" in text
        else:
            assert "Zu viele Fehlversuche" in text

    response = join_student(
        student_client, group["join_code"], nickname="Mika", pin=TEST_PIN, follow_redirects=True
    )
    text = visible_text(response.get_data(as_text=True))
    assert "Zu viele Fehlversuche" in text
    assert student_client.get("/schueler/arbeitsblaetter").status_code == 302

    fake_time["advance"](16 * 60)
    join_student(
        student_client, group["join_code"], nickname="Mika", pin=TEST_PIN, follow_redirects=True
    )
    assert student_client.get("/schueler/arbeitsblaetter").status_code == 200
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM students")["n"] == 1


# ---------------------------------------------------------------------------
# Lehrkraft: Gruppen und Arbeitsblätter
# ---------------------------------------------------------------------------


def test_teacher_creates_group_with_six_digit_code(app, client):
    register_teacher(client)
    group = create_group(app, client, name="Klasse 7b")

    assert re.fullmatch(r"\d{6}", group["join_code"])
    assert group["teacher_id"] == fetch_one(app, "SELECT id FROM teachers")["id"]

    page = client.get("/lehrer").get_data(as_text=True)
    text = visible_text(page)
    assert "Klasse 7b" in text
    assert f"{group['join_code'][:3]} {group['join_code'][3:]}" in text

    second = create_group(app, client, name="Klasse 7c")
    assert second["join_code"] != group["join_code"]

    response = csrf_post(client, "/lehrer/gruppen", {"name": "   "}, follow_redirects=True)
    assert "Gruppennamen" in visible_text(response.get_data(as_text=True))
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM groups")["n"] == 2


def test_worksheet_has_only_title_number_and_solution(app, client):
    register_teacher(client)
    response = client.get("/lehrer/arbeitsblaetter/neu")
    page = response.get_data(as_text=True)
    text = visible_text(page)
    assert "Aufgabennummer" in text
    assert "Lösung" in text
    assert "Zeile hinzufügen" in text
    # Keine Bilder, keine Aufgabentexte, kein Datei-Upload.
    assert 'type="file"' not in page
    assert "textarea" not in page.lower()
    assert "task_text" not in page
    assert "multipart/form-data" not in page

    worksheet = create_worksheet(app, client, "Test-Arbeitsblatt", TEST_ROWS)
    assert worksheet["title"] == "Test-Arbeitsblatt"
    tasks = get_tasks(app, worksheet["id"])

    assert [task["label"] for task in tasks] == ["1", "2", "3"]
    assert [task["solution_raw"] for task in tasks] == ["12", "2,5", "3/4"]
    assert [task["solution_value"] for task in tasks] == ["12/1", "5/2", "3/4"]

    # Die Lehrkraft darf die echte Lösung im Bearbeiten-Formular sehen.
    edit_page = client.get(f"/lehrer/arbeitsblaetter/{worksheet['id']}/bearbeiten").get_data(
        as_text=True
    )
    assert "Test-Arbeitsblatt" in edit_page
    assert 'value="12"' in edit_page
    assert 'value="2,5"' in edit_page
    assert 'value="3/4"' in edit_page
    assert "Zeile hinzufügen" in edit_page


def test_worksheet_validation_rejects_bad_rows(app, client):
    register_teacher(client)
    cases = [
        (
            {"title": "", "task_label": ["1"], "task_solution": ["12"]},
            "Bitte gib einen Titel",
        ),
        (
            {"title": "Doppelt", "task_label": ["1", "1"], "task_solution": ["12", "13"]},
            "Aufgabennummer gibt es schon",
        ),
        (
            {"title": "Kaputt", "task_label": ["1"], "task_solution": ["abc"]},
            "ganze Zahl",
        ),
        (
            {"title": "Null", "task_label": ["1"], "task_solution": ["3/0"]},
            "Nenner",
        ),
        (
            {"title": "Leer", "task_label": [""], "task_solution": [""]},
            "mindestens eine Aufgabe",
        ),
    ]

    for payload, expected in cases:
        response = csrf_post(client, "/lehrer/arbeitsblaetter", payload, follow_redirects=True)
        assert response.status_code == 200
        assert expected in visible_text(response.get_data(as_text=True))
        assert fetch_one(app, "SELECT COUNT(*) AS n FROM worksheets")["n"] == 0
        assert fetch_one(app, "SELECT COUNT(*) AS n FROM tasks")["n"] == 0


def test_worksheet_edit_keeps_task_ids_and_delete_cascades(app, client):
    register_teacher(client)
    group = create_group(app, client)
    worksheet = create_worksheet(app, client, "Alt", TEST_ROWS)
    tasks = get_tasks(app, worksheet["id"])
    student_client = new_student_client(app, group["join_code"], "Mika")
    student = get_student(app, group["id"], "Mika")

    # Schüler speichert Antworten, damit wir prüfen können, was beim Bearbeiten bleibt.
    submit_worksheet(
        student_client,
        worksheet["id"],
        tasks,
        {"1": "12", "2": "2,5", "3": "0,75"},
        action="save",
    )
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM answers WHERE student_id = ?", (student["id"],))["n"] == 3

    # Aufgabe 1 bleibt erhalten, Aufgabe 2 und 3 fallen weg, Aufgabe 4 kommt neu dazu.
    response = csrf_post(
        client,
        f"/lehrer/arbeitsblaetter/{worksheet['id']}",
        {
            "title": "Neu",
            "task_id": [str(tasks[0]["id"]), "", ""],
            "task_label": ["1", "", "4"],
            "task_solution": ["20", "", "1/2"],
        },
        follow_redirects=True,
    )
    assert response.status_code == 200
    assert "Neu" in visible_text(response.get_data(as_text=True))

    updated = fetch_one(app, "SELECT * FROM worksheets WHERE id = ?", (worksheet["id"],))
    assert updated["title"] == "Neu"
    new_tasks = get_tasks(app, worksheet["id"])
    assert [task["label"] for task in new_tasks] == ["1", "4"]
    assert new_tasks[0]["id"] == tasks[0]["id"]
    assert new_tasks[0]["solution_raw"] == "20"
    assert new_tasks[0]["solution_value"] == "20/1"
    assert new_tasks[1]["solution_value"] == "1/2"

    # Antwort auf Aufgabe 1 bleibt erhalten, Antworten gelöschter Aufgaben verschwinden.
    answers = fetch_all(app, "SELECT * FROM answers WHERE student_id = ?", (student["id"],))
    assert len(answers) == 1
    assert answers[0]["task_id"] == tasks[0]["id"]
    assert answers[0]["value_raw"] == "12"

    # Löschen des Arbeitsblatts entfernt auch Aufgaben, Antworten und Fortschritt.
    submit_worksheet(
        student_client,
        worksheet["id"],
        new_tasks,
        {"1": "20", "4": "0.5"},
        code="20,5",
        action="unlock",
    )
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM lock_progress")["n"] == 1

    response = csrf_post(
        client, f"/lehrer/arbeitsblaetter/{worksheet['id']}/loeschen", follow_redirects=True
    )
    assert response.status_code == 200
    assert "gelöscht" in visible_text(response.get_data(as_text=True))
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM worksheets")["n"] == 0
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM tasks")["n"] == 0
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM answers")["n"] == 0
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM lock_progress")["n"] == 0


def test_group_delete_removes_students_and_all_student_data(app, client):
    group, worksheet, student_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])
    student = get_student(app, group["id"], "Mika")

    submit_worksheet(
        student_client,
        worksheet["id"],
        tasks,
        {"1": "12", "2": "2,5", "3": "0,5"},
        code="10",
    )
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM answers")["n"] == 3
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM lock_progress")["n"] == 1

    response = csrf_post(
        client, f"/lehrer/gruppen/{group['id']}/loeschen", follow_redirects=True
    )
    assert response.status_code == 200
    assert "Schülerdaten wurden gelöscht" in visible_text(response.get_data(as_text=True))

    assert fetch_one(app, "SELECT COUNT(*) AS n FROM groups")["n"] == 0
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM students")["n"] == 0
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM answers")["n"] == 0
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM lock_progress")["n"] == 0
    # Das Arbeitsblatt der Lehrkraft bleibt bestehen, nur die Gruppe ist weg.
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM worksheets")["n"] == 1
    assert client.get(f"/lehrer/gruppen/{group['id']}").status_code == 404
    # Das gelöschte Schulkind verliert seine Sitzung.
    assert student_client.get("/schueler/arbeitsblaetter").status_code == 302


def test_teacher_cannot_access_foreign_groups_or_worksheets(app, client):
    group_a, worksheet_a, student_a = setup_classroom(
        app, client, username="lehrer-a", group_name="A-Gruppe", worksheet_title="A-Blatt"
    )
    other = app.test_client()
    register_teacher(other, username="lehrer-b")
    group_b = create_group(app, other, "lehrer-b", "B-Gruppe")
    worksheet_b = create_worksheet(app, other, "B-Blatt", TEST_ROWS)

    assert other.get(f"/lehrer/gruppen/{group_a['id']}").status_code == 404
    assert (
        other.post(
            f"/lehrer/gruppen/{group_a['id']}/loeschen",
            data={"name": "x"},
        ).status_code
        in (400, 404)
    )
    assert csrf_post(other, f"/lehrer/gruppen/{group_a['id']}/loeschen").status_code == 404
    assert other.get(
        f"/lehrer/arbeitsblaetter/{worksheet_a['id']}/bearbeiten"
    ).status_code == 404
    assert csrf_post(
        other, f"/lehrer/arbeitsblaetter/{worksheet_a['id']}/loeschen"
    ).status_code == 404

    # Nichts von A wurde verändert.
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM groups WHERE teacher_id = ?", (
        fetch_one(app, "SELECT id FROM teachers WHERE username = 'lehrer-a'")["id"],
    ))["n"] == 1
    assert fetch_one(app, "SELECT id FROM worksheets WHERE id = ?", (worksheet_a["id"],))[
        "id"
    ] == worksheet_a["id"]
    assert fetch_one(app, "SELECT id FROM worksheets WHERE id = ?", (worksheet_b["id"],))[
        "id"
    ] == worksheet_b["id"]
    # Schulkind A bleibt von Bs Daten getrennt.
    assert student_a.get(f"/schueler/arbeitsblatt/{worksheet_b['id']}").status_code == 404


# ---------------------------------------------------------------------------
# Schüler: Beitritt, Datenschutz, Antworten
# ---------------------------------------------------------------------------


def test_student_join_hashes_pin_and_existing_student_can_login(app, client):
    register_teacher(client)
    group = create_group(app, client)
    second_group = create_group(app, client, name="Klasse 7c")
    code_with_space = f"{group['join_code'][:3]} {group['join_code'][3:]}"

    student_client = app.test_client()
    response = join_student(student_client, "000000", follow_redirects=True)
    assert "Gruppencode gibt es nicht" in visible_text(response.get_data(as_text=True))

    response = join_student(student_client, group["join_code"], pin="123", follow_redirects=True)
    assert "genau 4 Ziffern" in visible_text(response.get_data(as_text=True))

    response = join_student(
        student_client,
        code_with_space,
        nickname="Mika",
        pin=TEST_PIN,
        follow_redirects=False,
    )
    assert response.status_code == 302
    assert response.headers["Location"].endswith("/schueler/arbeitsblaetter")

    student = get_student(app, group["id"], "Mika")
    assert student is not None
    assert student["pin_hash"] != TEST_PIN
    assert TEST_PIN not in student["pin_hash"]
    assert check_password_hash(student["pin_hash"], TEST_PIN) is True

    logout(student_client)
    response = join_student(
        student_client, group["join_code"], nickname="Mika", pin="9999", follow_redirects=True
    )
    assert "Spitzname oder PIN stimmt nicht" in visible_text(response.get_data(as_text=True))
    assert student_client.get("/schueler/arbeitsblaetter").status_code == 302

    # Anmeldung mit anderer Schreibweise trifft dasselbe Konto.
    response = join_student(
        student_client, group["join_code"], nickname="mika", pin=TEST_PIN, follow_redirects=False
    )
    assert response.status_code == 302
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM students")["n"] == 1
    with student_client.session_transaction() as sess:
        assert sess["student_id"] == student["id"]

    # Derselbe Spitzname darf in einer anderen Gruppe neu angelegt werden.
    logout(student_client)
    response = join_student(
        student_client,
        second_group["join_code"],
        nickname="Mika",
        pin="5678",
        follow_redirects=False,
    )
    assert response.status_code == 302
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM students")["n"] == 2


def test_student_sees_only_own_group_and_other_teacher_is_blocked(app, client):
    group_a1, worksheet_a, student_client = setup_classroom(
        app,
        client,
        username="lehrer-a",
        group_name="Klasse 7a",
        worksheet_title="Blatt A",
    )
    create_group(app, client, "lehrer-a", "Klasse 7b")

    other_teacher = app.test_client()
    register_teacher(other_teacher, username="lehrer-b")
    group_b = create_group(app, other_teacher, "lehrer-b", "Klasse 8a")
    worksheet_b = create_worksheet(app, other_teacher, "Blatt B", TEST_ROWS)

    page = student_client.get("/schueler/arbeitsblaetter").get_data(as_text=True)
    text = visible_text(page)
    assert "Klasse 7a" in text
    assert "Mika" in text
    assert "Blatt A" in text
    assert "Blatt B" not in text
    assert "Klasse 7b" not in text
    assert "Klasse 8a" not in text

    assert student_client.get(f"/schueler/arbeitsblatt/{worksheet_a['id']}").status_code == 200
    assert student_client.get(f"/schueler/arbeitsblatt/{worksheet_b['id']}").status_code == 404

    # Antwort auf ein fremdes Arbeitsblatt wird nicht gespeichert.
    tasks_b = get_tasks(app, worksheet_b["id"])
    response = submit_worksheet(
        student_client, worksheet_b["id"], tasks_b, {"1": "12"}, action="save"
    )
    assert response.status_code == 404
    assert fetch_one(app, "SELECT COUNT(*) AS n FROM answers")["n"] == 0

    # Schüler kommen nicht in den Lehrkraftbereich; die Sitzung bleibt erhalten.
    response = student_client.get("/lehrer")
    assert response.status_code == 302
    assert "/lehrer/anmelden" in response.headers["Location"]
    assert student_client.get(f"/lehrer/gruppen/{group_b['id']}").status_code == 302
    assert student_client.get("/lehrer/gruppen").status_code == 405
    assert student_client.get("/schueler/arbeitsblaetter").status_code == 200


def test_answers_are_saved_never_show_the_code_or_solutions(app, client):
    group, worksheet, student_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])
    student = get_student(app, group["id"], "Mika")

    page = student_client.get(f"/schueler/arbeitsblatt/{worksheet['id']}").get_data(as_text=True)
    text = visible_text(page)
    assert "Aufgabe 1" in text
    assert "Aufgabe 2" in text
    assert "Aufgabe 3" in text
    # Lösungen und die gesuchte Summe dürfen nicht in der Schülerseite stehen.
    assert "15,25" not in page
    assert "15.25" not in page
    assert "61/4" not in page
    assert "2,5" not in page
    assert "3/4" not in page
    assert "12" not in text

    response = submit_worksheet(
        student_client,
        worksheet["id"],
        tasks,
        {"1": "12", "2": "2.5", "3": "0,76"},
        action="save",
    )
    assert response.status_code == 200
    saved_page = response.get_data(as_text=True)
    assert "gespeichert" in visible_text(saved_page)
    assert "15,25" not in saved_page
    assert "61/4" not in saved_page

    saved = fetch_all(
        app,
        "SELECT task_id, value_raw FROM answers WHERE student_id = ? ORDER BY task_id",
        (student["id"],),
    )
    assert [row["value_raw"] for row in saved] == ["12", "2.5", "0,76"]

    page_again = student_client.get(
        f"/schueler/arbeitsblatt/{worksheet['id']}"
    ).get_data(as_text=True)
    assert 'value="12"' in page_again
    assert 'value="2.5"' in page_again
    assert 'value="0,76"' in page_again
    assert "15,25" not in page_again


# ---------------------------------------------------------------------------
# Schloss-Regeln
# ---------------------------------------------------------------------------


def test_unlock_wrong_hints_pause_and_success(app, client, fake_time):
    group, worksheet, student_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])
    student = get_student(app, group["id"], "Mika")
    wrong_answers = {"1": "12", "2": "2,5", "3": "0,5"}
    correct_answers = {"1": "12", "2": "2.5", "3": "0,75"}

    # 1. falscher Versuch: noch keine Aufgabennummern als Hinweis.
    response = submit_worksheet(
        student_client, worksheet["id"], tasks, wrong_answers, code="14"
    )
    page = response.get_data(as_text=True)
    text = visible_text(page)
    assert response.status_code == 200
    assert "Der Code stimmt noch nicht" in text
    assert "Schau dir diese Aufgaben noch einmal an" not in text
    assert "Schloss geöffnet!" not in text
    assert "3/4" not in page
    assert "15,25" not in page
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["attempts"] == 1
    assert progress["wrong_attempts"] == 1
    assert progress["unlocked_at"] is None
    assert progress["paused_until"] is None

    # 2. falscher Versuch: genaue falsche Aufgabennummer, aber keine Lösung.
    response = submit_worksheet(
        student_client, worksheet["id"], tasks, wrong_answers, code="14"
    )
    page = response.get_data(as_text=True)
    text = visible_text(page)
    hint_match = re.search(r"Schau dir diese Aufgaben noch einmal an: ([^.]+)\.", text)
    assert hint_match is not None
    assert hint_match.group(1).strip() == "Aufgabe 3"
    assert "0,75" not in page
    assert "3/4" not in page
    assert "15,25" not in page
    assert "61/4" not in page
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["attempts"] == 2
    assert progress["wrong_attempts"] == 2
    assert progress["paused_until"] is None

    # 3. und 4. falscher Versuch: weiterhin Hinweis, noch keine Pause.
    for expected_attempts in (3, 4):
        response = submit_worksheet(
            student_client, worksheet["id"], tasks, wrong_answers, code="14"
        )
        text = visible_text(response.get_data(as_text=True))
        assert "Schau dir diese Aufgaben noch einmal an: Aufgabe 3." in text
        progress = get_progress(app, student["id"], worksheet["id"])
        assert progress["attempts"] == expected_attempts
        assert progress["paused_until"] is None

    # 5. falscher Versuch: 60 Sekunden Pause.
    response = submit_worksheet(
        student_client, worksheet["id"], tasks, wrong_answers, code="14"
    )
    page = response.get_data(as_text=True)
    text = visible_text(page)
    assert "60 Sekunden gesperrt" in text
    assert "Schau dir diese Aufgaben noch einmal an: Aufgabe 3." in text
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["attempts"] == 5
    assert progress["wrong_attempts"] == 5
    assert math.isclose(progress["paused_until"], fake_time["now"] + 60)
    assert 'data-pause-seconds="60"' in page
    assert re.search(r"<input[^>]*data-code-input[^>]*disabled", page, re.S)

    # Während der Pause wird auch der richtige Code abgelehnt und zählt nicht.
    fake_time["advance"](30)
    response = submit_worksheet(
        student_client, worksheet["id"], tasks, correct_answers, code=TEST_CODE
    )
    page = response.get_data(as_text=True)
    text = visible_text(page)
    assert "noch 30 Sekunden gesperrt" in text
    assert "Schloss geöffnet!" not in text
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["attempts"] == 5
    assert progress["unlocked_at"] is None
    assert 'data-pause-seconds="30"' in page

    # Nach 60 Sekunden öffnet der richtige Code das Schloss.
    fake_time["advance"](31)
    response = submit_worksheet(
        student_client, worksheet["id"], tasks, correct_answers, code=TEST_CODE
    )
    page = response.get_data(as_text=True)
    text = visible_text(page)
    assert response.status_code == 200
    assert "Schloss geöffnet!" in text
    assert "lock-figure--open" in page
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["attempts"] == 6
    assert progress["wrong_attempts"] == 5
    assert progress["unlocked_at"] is not None
    assert progress["paused_until"] is None

    # Übersicht der Lehrkraft: wer hat welches Schloss mit wie vielen Versuchen geöffnet?
    overview = client.get(f"/lehrer/gruppen/{group['id']}").get_data(as_text=True)
    overview_text = visible_text(overview)
    assert "Mika" in overview_text
    assert "Geöffnet" in overview_text
    assert "6 Versuche" in overview_text
    # Die Übersicht verrät keine Lösungen.
    assert "3/4" not in overview
    assert "61/4" not in overview

    # Die Schülerseite zeigt das geöffnete Schloss und kein Code-Feld mehr.
    unlocked_page = student_client.get(
        f"/schueler/arbeitsblatt/{worksheet['id']}"
    ).get_data(as_text=True)
    assert "Schloss geöffnet!" in visible_text(unlocked_page)
    assert 'id="code"' not in unlocked_page
    assert "15,25" not in unlocked_page

    # Erneutes Abschicken ändert die Versuche nicht mehr.
    response = submit_worksheet(
        student_client, worksheet["id"], tasks, correct_answers, code="1"
    )
    assert "bereits geöffnet" in visible_text(response.get_data(as_text=True))
    assert get_progress(app, student["id"], worksheet["id"])["attempts"] == 6

    # In der Arbeitsblatt-Liste erscheint das geöffnete Schloss.
    list_page = student_client.get("/schueler/arbeitsblaetter").get_data(as_text=True)
    assert "Schloss geöffnet" in visible_text(list_page)


def test_every_wrong_attempt_from_five_triggers_pause(app, client, fake_time):
    group, worksheet, student_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])
    student = get_student(app, group["id"], "Mika")
    answers = {"1": "12", "2": "2,5", "3": "0,75"}

    for _ in range(5):
        submit_worksheet(student_client, worksheet["id"], tasks, answers, code="1")
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["paused_until"] is not None

    # Nach Ablauf der Pause führt auch der 6. falsche Versuch wieder zu 60 Sekunden Pause.
    fake_time["advance"](61)
    response = submit_worksheet(student_client, worksheet["id"], tasks, answers, code="1")
    text = visible_text(response.get_data(as_text=True))
    assert "wieder 60 Sekunden gesperrt" in text
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["attempts"] == 6
    assert progress["wrong_attempts"] == 6
    assert math.isclose(progress["paused_until"], fake_time["now"] + 60)

    # Während der Pause wird der richtige Code abgelehnt; danach öffnet er das Schloss.
    fake_time["advance"](30)
    submit_worksheet(student_client, worksheet["id"], tasks, answers, code=TEST_CODE)
    assert get_progress(app, student["id"], worksheet["id"])["attempts"] == 6
    fake_time["advance"](31)
    response = submit_worksheet(student_client, worksheet["id"], tasks, answers, code=TEST_CODE)
    assert "Schloss geöffnet!" in visible_text(response.get_data(as_text=True))
    assert get_progress(app, student["id"], worksheet["id"])["attempts"] == 7


def test_tolerance_in_task_hints_and_correct_answers_with_wrong_sum(app, client):
    group, worksheet, mika_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])

    # Alle drei Antworten liegen innerhalb der Toleranz von 0,01.
    near_correct = {"1": "12", "2": "2,5", "3": "0,76"}
    submit_worksheet(mika_client, worksheet["id"], tasks, near_correct, code="10")
    response = submit_worksheet(mika_client, worksheet["id"], tasks, near_correct, code="10")
    page = response.get_data(as_text=True)
    text = visible_text(page)
    assert "Deine eingetragenen Ergebnisse sehen richtig aus" in text
    assert "Prüfe deine Summe noch einmal" in text
    assert "Schau dir diese Aufgaben noch einmal an" not in text
    assert "3/4" not in page

    # 0,77 liegt außerhalb der Toleranz und wird als falsche Aufgabe 3 genannt.
    lina_client = new_student_client(app, group["join_code"], "Lina")
    slightly_wrong = {"1": "12", "2": "2,5", "3": "0,77"}
    submit_worksheet(lina_client, worksheet["id"], tasks, slightly_wrong, code="10")
    response = submit_worksheet(lina_client, worksheet["id"], tasks, slightly_wrong, code="10")
    text = visible_text(response.get_data(as_text=True))
    assert "Schau dir diese Aufgaben noch einmal an: Aufgabe 3." in text


def test_code_formats_validation_and_boundary(app, client):
    group, worksheet, student_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])
    student = get_student(app, group["id"], "Mika")
    answers = {"1": "12", "2": "2,5", "3": "0,75"}

    # Leerer oder unlesbarer Code zählt nicht als Versuch.
    response = submit_worksheet(student_client, worksheet["id"], tasks, answers, code="")
    assert "Gib zuerst deinen Code ein" in visible_text(response.get_data(as_text=True))
    for bad_code, expected in [
        ("abc", "konnte nicht gelesen werden"),
        ("3/0", "Nenner"),
        ("50%", "Dezimalzahl"),
    ]:
        response = submit_worksheet(student_client, worksheet["id"], tasks, answers, code=bad_code)
        assert expected in visible_text(response.get_data(as_text=True))
    assert get_progress(app, student["id"], worksheet["id"]) is None

    # 15,27 liegt 0,02 neben der richtigen Summe und ist damit falsch.
    response = submit_worksheet(student_client, worksheet["id"], tasks, answers, code="15,27")
    assert "Schloss geöffnet!" not in visible_text(response.get_data(as_text=True))
    assert get_progress(app, student["id"], worksheet["id"])["attempts"] == 1

    # Ein Bruch als Code ist erlaubt: 61/4 = 15,25.
    response = submit_worksheet(student_client, worksheet["id"], tasks, answers, code="61/4")
    text = visible_text(response.get_data(as_text=True))
    assert "Schloss geöffnet!" in text
    progress = get_progress(app, student["id"], worksheet["id"])
    assert progress["unlocked_at"] is not None
    assert progress["attempts"] == 2


def test_code_accepts_point_and_tolerance_boundary(app, client):
    group, worksheet, student_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])
    answers = {"1": "12", "2": "2,5", "3": "0,75"}

    # 15,26 liegt genau an der Toleranzgrenze (0,01) und öffnet das Schloss.
    response = submit_worksheet(student_client, worksheet["id"], tasks, answers, code="15.26")
    assert "Schloss geöffnet!" in visible_text(response.get_data(as_text=True))
    student = get_student(app, group["id"], "Mika")
    assert get_progress(app, student["id"], worksheet["id"])["attempts"] == 1


def test_attempts_are_counted_per_student_and_worksheet(app, client):
    group, worksheet, mika_client = setup_classroom(app, client)
    tasks = get_tasks(app, worksheet["id"])
    lina_client = new_student_client(app, group["join_code"], "Lina")
    answers = {"1": "12", "2": "2,5", "3": "0,75"}

    submit_worksheet(mika_client, worksheet["id"], tasks, answers, code="1")
    submit_worksheet(mika_client, worksheet["id"], tasks, answers, code="1")
    submit_worksheet(lina_client, worksheet["id"], tasks, answers, code=TEST_CODE)

    mika = get_student(app, group["id"], "Mika")
    lina = get_student(app, group["id"], "Lina")
    assert get_progress(app, mika["id"], worksheet["id"])["attempts"] == 2
    assert get_progress(app, mika["id"], worksheet["id"])["unlocked_at"] is None
    assert get_progress(app, lina["id"], worksheet["id"])["attempts"] == 1
    assert get_progress(app, lina["id"], worksheet["id"])["unlocked_at"] is not None

    overview = visible_text(client.get(f"/lehrer/gruppen/{group['id']}").get_data(as_text=True))
    assert "Mika" in overview
    assert "Noch zu" in overview
    assert "2 Versuche" in overview
    assert "Lina" in overview
    assert "Geöffnet" in overview
    assert "1 Versuch" in overview
