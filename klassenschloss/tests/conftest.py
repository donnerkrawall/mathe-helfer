"""Gemeinsame Test-Hilfen für Klassenschloss.

Alle Tests laufen ohne echten API-Schlüssel und ohne Netzwerkzugriff.
"""

import sys
from html.parser import HTMLParser
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import app as app_module  # noqa: E402
from app import create_app  # noqa: E402

TEST_INVITE = "TEST-EINLADUNG"
TEST_PASSWORD = "sicheres-passwort"
TEST_PIN = "1234"
TEST_ROWS = [("1", "12"), ("2", "2,5"), ("3", "3/4")]
TEST_CODE = "15,25"


class _TextExtractor(HTMLParser):
    """Sammelt sichtbaren Text aus HTML, ohne Attribute, Skripte und Vorlagen."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self._skip_depth = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "template"):
            self._skip_depth += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style", "template") and self._skip_depth > 0:
            self._skip_depth -= 1

    def handle_data(self, data):
        if self._skip_depth == 0 and data.strip():
            self.parts.append(data.strip())


def visible_text(page):
    """Gibt den sichtbaren Text einer HTML-Seite zurück."""
    parser = _TextExtractor()
    parser.feed(page)
    return " ".join(" ".join(parser.parts).split())


@pytest.fixture
def fake_time(monkeypatch):
    """Steuerbare Uhr für Pausen und Login-Sperren."""
    clock = {"now": 1_800_000_000.0}

    def advance(seconds):
        clock["now"] += seconds

    clock["advance"] = advance
    monkeypatch.setattr(app_module, "current_time", lambda: clock["now"])
    return clock


@pytest.fixture
def app_factory(tmp_path, fake_time):
    """Erzeugt Test-Apps mit eigener SQLite-Datei je Test."""

    counter = {"value": 0}

    def make_app(**overrides):
        counter["value"] += 1
        config = {
            "TESTING": True,
            "SECRET_KEY": "test-secret-key",
            "DATABASE": str(tmp_path / f"test-{counter['value']}.sqlite"),
            "LEHRER_EINLADUNGSCODE": TEST_INVITE,
            "DEEPSEEK_API_KEY": "",
            "DEEPSEEK_MODEL": "deepseek-flash",
            "SESSION_COOKIE_SECURE": False,
            "MAX_CONTENT_LENGTH": 8 * 1024 * 1024,
            # Schnelleres Hashen nur im Test; die App nutzt standardmäßig scrypt.
            "PASSWORD_HASH_METHOD": "pbkdf2:sha256:1000",
        }
        config.update(overrides)
        return create_app(config)

    return make_app


@pytest.fixture
def app(app_factory):
    return app_factory()


@pytest.fixture
def client(app):
    return app.test_client()


# ---------------------------------------------------------------------------
# Datenbank- und HTTP-Hilfen
# ---------------------------------------------------------------------------


def fetch_one(app, sql, params=()):
    with app.app_context():
        row = app_module.database.get_db().execute(sql, params).fetchone()
    return dict(row) if row is not None else None


def fetch_all(app, sql, params=()):
    with app.app_context():
        rows = app_module.database.get_db().execute(sql, params).fetchall()
    return [dict(row) for row in rows]


def session_csrf(client):
    with client.session_transaction() as sess:
        token = sess.get("csrf_token")
    if not token:
        client.get("/")
        with client.session_transaction() as sess:
            token = sess.get("csrf_token")
    return token


def csrf_post(client, path, data=None, follow_redirects=False, headers=None):
    payload = dict(data or {})
    payload.setdefault("_csrf_token", session_csrf(client))
    return client.post(
        path,
        data=payload,
        follow_redirects=follow_redirects,
        headers=headers or {},
    )


def csrf_headers(client):
    return {"X-CSRF-Token": session_csrf(client)}


def register_teacher(
    client,
    username="frau-mueller",
    password=TEST_PASSWORD,
    invite=TEST_INVITE,
    follow_redirects=False,
):
    return csrf_post(
        client,
        "/lehrer/registrieren",
        {
            "username": username,
            "password": password,
            "password_repeat": password,
            "invite_code": invite,
        },
        follow_redirects=follow_redirects,
    )


def create_group(
    app,
    client,
    teacher_username="frau-mueller",
    name="Klasse 7b",
    follow_redirects=True,
):
    response = csrf_post(
        client,
        "/lehrer/gruppen",
        {"name": name},
        follow_redirects=follow_redirects,
    )
    group = fetch_one(
        app,
        "SELECT g.* FROM groups g JOIN teachers t ON t.id = g.teacher_id "
        "WHERE g.name = ? AND t.username = ? ORDER BY g.id DESC",
        (name, teacher_username),
    )
    return group if group is not None else response


def create_worksheet(app, client, title, rows, follow_redirects=True):
    response = csrf_post(
        client,
        "/lehrer/arbeitsblaetter",
        {
            "title": title,
            "task_id": ["" for _ in rows],
            "task_label": [row[0] for row in rows],
            "task_solution": [row[1] for row in rows],
        },
        follow_redirects=follow_redirects,
    )
    worksheet = fetch_one(
        app,
        "SELECT * FROM worksheets WHERE title = ? ORDER BY id DESC",
        (title,),
    )
    return worksheet if worksheet is not None else response


def get_tasks(app, worksheet_id):
    return fetch_all(
        app,
        "SELECT id, label, solution_raw, solution_value FROM tasks "
        "WHERE worksheet_id = ? ORDER BY position, id",
        (worksheet_id,),
    )


def get_student(app, group_id, nickname):
    return fetch_one(
        app,
        "SELECT * FROM students WHERE group_id = ? AND nickname = ?",
        (group_id, nickname),
    )


def get_progress(app, student_id, worksheet_id):
    return fetch_one(
        app,
        "SELECT * FROM lock_progress WHERE student_id = ? AND worksheet_id = ?",
        (student_id, worksheet_id),
    )


def join_student(client, group_code, nickname="Mika", pin=TEST_PIN, follow_redirects=True):
    return csrf_post(
        client,
        "/schueler",
        {"group_code": group_code, "nickname": nickname, "pin": pin},
        follow_redirects=follow_redirects,
    )


def new_student_client(app, group_code, nickname="Mika", pin=TEST_PIN):
    student_client = app.test_client()
    response = join_student(
        student_client, group_code, nickname=nickname, pin=pin, follow_redirects=False
    )
    assert response.status_code == 302, "Schülerbeitritt ist fehlgeschlagen"
    return student_client


def logout(client, role="schueler"):
    path = "/schueler/abmelden" if role == "schueler" else "/lehrer/abmelden"
    return csrf_post(client, path, follow_redirects=True)


def submit_worksheet(
    client,
    worksheet_id,
    tasks,
    answers,
    code=None,
    action="unlock",
    follow_redirects=True,
):
    """Schickt das Arbeitsblatt-Formular ab, wie es der Browser tun würde."""
    payload = {
        f"answer_{task['id']}": answers.get(task["label"], "") for task in tasks
    }
    if code is not None:
        payload["code"] = code
    payload["action"] = action
    return csrf_post(
        client,
        f"/schueler/arbeitsblatt/{worksheet_id}",
        payload,
        follow_redirects=follow_redirects,
    )


def setup_classroom(
    app,
    teacher_client,
    username="frau-mueller",
    group_name="Klasse 7b",
    worksheet_title="Test-Arbeitsblatt",
    rows=None,
    with_student=True,
    nickname="Mika",
):
    """Legt Lehrkraft, Gruppe, Arbeitsblatt und optional ein Schulkind an."""
    register_teacher(teacher_client, username=username)
    group = create_group(app, teacher_client, username, group_name)
    assert isinstance(group, dict), "Gruppe konnte nicht angelegt werden"
    worksheet = create_worksheet(app, teacher_client, worksheet_title, rows or TEST_ROWS)
    assert isinstance(worksheet, dict), "Arbeitsblatt konnte nicht angelegt werden"
    student_client = None
    if with_student:
        student_client = new_student_client(app, group["join_code"], nickname=nickname)
    return group, worksheet, student_client
