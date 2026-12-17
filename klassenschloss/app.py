"""Klassenschloss – eine Flask-App für Arbeitsblätter als Schloss.

Lehrkräfte legen Gruppen und Arbeitsblätter mit Lösungen an. Schülerinnen und
Schüler geben ihre Ergebnisse ein, addieren sie selbst und öffnen mit der
Summe als Code das Schloss. Lösungen bleiben immer auf dem Server.
"""

import hmac
import math
import os
import re
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from functools import wraps

from dotenv import load_dotenv
from flask import (
    Flask,
    abort,
    current_app,
    flash,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)
from werkzeug.security import check_password_hash, generate_password_hash

import db as database
import logic
import tipps

# .env liegt immer neben dieser app.py.
load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

PAUSE_SECONDS = 60
PAUSE_AFTER_FAILURES = 5
HINT_AFTER_FAILURES = 2
LOGIN_MAX_FAILURES = 5
LOGIN_LOCK_SECONDS = 15 * 60
MAX_UPLOAD_BYTES = 8 * 1024 * 1024
MAX_ANSWER_CHARS = 64
MAX_TASKS_PER_WORKSHEET = 80

USERNAME_RE = re.compile(r"^[A-Za-zÄÖÜäöüß0-9_.-]{3,30}$")
NICKNAME_RE = re.compile(r"^[A-Za-zÄÖÜäöüß0-9][A-Za-zÄÖÜäöüß0-9 ._-]{1,23}$")
PIN_RE = re.compile(r"^\d{4}$")
GROUP_CODE_RE = re.compile(r"^\d{6}$")

SAFE_METHODS = ("GET", "HEAD", "OPTIONS", "TRACE")


# ---------------------------------------------------------------------------
# Zeit und kleine Helfer
# ---------------------------------------------------------------------------


def current_time():
    """Aktuelle Zeit als Sekunden seit 1970. In Tests austauschbar."""
    return time.time()


def iso_time(timestamp=None):
    """Schreibt einen Zeitpunkt als ISO-Text in UTC."""
    if timestamp is None:
        timestamp = current_time()
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat(timespec="seconds")


def get_csrf_token():
    """Gibt das CSRF-Token der aktuellen Sitzung zurück (und legt es an)."""
    if "csrf_token" not in session:
        session["csrf_token"] = secrets.token_urlsafe(32)
    return session["csrf_token"]


def hash_secret(secret):
    """Hasht Passwort oder PIN mit Werkzeug (Standard: scrypt).

    Tests können über PASSWORD_HASH_METHOD ein schnelleres Verfahren setzen.
    """
    method = current_app.config.get("PASSWORD_HASH_METHOD")
    if method:
        return generate_password_hash(secret, method=method)
    return generate_password_hash(secret)


def load_current_teacher():
    """Lädt die angemeldete Lehrkraft oder gibt None zurück."""
    teacher_id = session.get("teacher_id")
    if not teacher_id:
        return None
    return database.get_db().execute(
        "SELECT id, username, created_at FROM teachers WHERE id = ?",
        (teacher_id,),
    ).fetchone()


def load_current_student():
    """Lädt die angemeldete Schülerin / den angemeldeten Schüler."""
    student_id = session.get("student_id")
    if not student_id:
        return None
    return database.get_db().execute(
        "SELECT s.id, s.nickname, s.group_id, s.created_at, "
        "g.name AS group_name, g.join_code, g.teacher_id "
        "FROM students s JOIN groups g ON g.id = s.group_id "
        "WHERE s.id = ?",
        (student_id,),
    ).fetchone()


def login_teacher(teacher_id):
    """Meldet eine Lehrkraft an und erneuert die Sitzung."""
    session.clear()
    session["teacher_id"] = teacher_id
    session["csrf_token"] = secrets.token_urlsafe(32)


def login_student(student_id):
    """Meldet ein Schulkind an und erneuert die Sitzung."""
    session.clear()
    session["student_id"] = student_id
    session["csrf_token"] = secrets.token_urlsafe(32)


def teacher_required(view):
    """Schützt Seiten, die nur für angemeldete Lehrkräfte sind."""

    @wraps(view)
    def wrapped(*args, **kwargs):
        if load_current_teacher() is None:
            if session.get("teacher_id"):
                session.clear()
            flash("Bitte melde dich als Lehrkraft an.", "info")
            return redirect(url_for("lehrer_anmelden"))
        return view(*args, **kwargs)

    return wrapped


def student_required(view):
    """Schützt Seiten, die nur für angemeldete Schülerinnen und Schüler sind."""

    @wraps(view)
    def wrapped(*args, **kwargs):
        if load_current_student() is None:
            if session.get("student_id"):
                session.clear()
            flash("Bitte tritt zuerst mit deinem Gruppencode bei.", "info")
            return redirect(url_for("schueler_join"))
        return view(*args, **kwargs)

    return wrapped


# ---------------------------------------------------------------------------
# Begrenzung von Anmeldeversuchen
# ---------------------------------------------------------------------------


def lock_remaining_seconds(key):
    """Gibt die verbleibende Sperrzeit in Sekunden zurück (0 = nicht gesperrt)."""
    connection = database.get_db()
    row = connection.execute(
        "SELECT locked_until FROM login_attempts WHERE key = ?", (key,)
    ).fetchone()
    if row is None or not row["locked_until"]:
        return 0
    now = current_time()
    if row["locked_until"] > now:
        return max(1, math.ceil(row["locked_until"] - now))
    # Abgelaufene Sperre aufräumen, damit wieder 5 neue Versuche möglich sind.
    connection.execute("DELETE FROM login_attempts WHERE key = ?", (key,))
    connection.commit()
    return 0


def register_failed_login(key):
    """Zählt einen Fehlversuch. Gibt die neue Sperrzeit zurück oder 0."""
    connection = database.get_db()
    now = current_time()
    row = connection.execute(
        "SELECT failures FROM login_attempts WHERE key = ?", (key,)
    ).fetchone()
    failures = (row["failures"] if row else 0) + 1

    if failures >= LOGIN_MAX_FAILURES:
        locked_until = now + LOGIN_LOCK_SECONDS
        if row is None:
            connection.execute(
                "INSERT INTO login_attempts (key, failures, last_failed_at, locked_until) "
                "VALUES (?, ?, ?, ?)",
                (key, failures, now, locked_until),
            )
        else:
            connection.execute(
                "UPDATE login_attempts SET failures = ?, last_failed_at = ?, locked_until = ? "
                "WHERE key = ?",
                (failures, now, locked_until, key),
            )
        connection.commit()
        return LOGIN_LOCK_SECONDS

    if row is None:
        connection.execute(
            "INSERT INTO login_attempts (key, failures, last_failed_at, locked_until) "
            "VALUES (?, ?, ?, NULL)",
            (key, failures, now),
        )
    else:
        connection.execute(
            "UPDATE login_attempts SET failures = ?, last_failed_at = ?, locked_until = NULL "
            "WHERE key = ?",
            (failures, now, key),
        )
    connection.commit()
    return 0


def clear_login_failures(key):
    """Löscht die Fehlversuche nach erfolgreicher Anmeldung."""
    connection = database.get_db()
    connection.execute("DELETE FROM login_attempts WHERE key = ?", (key,))
    connection.commit()


# ---------------------------------------------------------------------------
# Arbeitsblätter: Formular lesen und Fortschritt speichern
# ---------------------------------------------------------------------------


def _empty_row():
    return {"id": "", "label": "", "solution": "", "error": None}


def _parse_worksheet_form(form):
    """Liest Titel und Aufgabenzeilen aus dem Formular.

    Es gibt nur Aufgabennummer und Lösung. Lösungen werden exakt geprüft
    und als Bruch gespeichert.
    """
    title = (form.get("title") or "").strip()
    labels = form.getlist("task_label")
    solutions = form.getlist("task_solution")
    raw_ids = form.getlist("task_id")

    errors = []
    if not title:
        errors.append("Bitte gib einen Titel für das Arbeitsblatt ein.")
    elif len(title) > 80:
        errors.append("Der Titel darf höchstens 80 Zeichen lang sein.")

    count = max(len(labels), len(solutions), len(raw_ids))
    rows = []
    seen_labels = set()

    for index in range(count):
        label = (labels[index] if index < len(labels) else "").strip()
        solution = (solutions[index] if index < len(solutions) else "").strip()
        task_id = (raw_ids[index] if index < len(raw_ids) else "").strip()

        if not label and not solution:
            continue

        row = {"id": task_id, "label": label, "solution": solution, "error": None}
        row_errors = []

        if not label:
            row_errors.append("Aufgabennummer fehlt.")
        elif len(label) > 16:
            row_errors.append("Aufgabennummer ist zu lang (höchstens 16 Zeichen).")
        elif label.casefold() in seen_labels:
            row_errors.append("Diese Aufgabennummer gibt es schon.")
        else:
            seen_labels.add(label.casefold())

        if not solution:
            row_errors.append("Lösung fehlt.")
        else:
            try:
                value = logic.parse_number(solution)
                row["solution_value"] = logic.format_value(value)
            except logic.NumberParseError as error:
                row_errors.append(str(error))

        if row_errors:
            row["error"] = " ".join(row_errors)
            errors.append(f"Zeile {index + 1}: {row['error']}")

        rows.append(row)

    if not rows:
        errors.append("Bitte lege mindestens eine Aufgabe mit Nummer und Lösung an.")
    if len(rows) > MAX_TASKS_PER_WORKSHEET:
        errors.append(f"Ein Arbeitsblatt kann höchstens {MAX_TASKS_PER_WORKSHEET} Aufgaben haben.")

    return title, rows, errors


def _save_progress(student_id, worksheet_id, attempts, wrong_attempts, unlocked_at, paused_until, now):
    """Speichert Versuche, Öffnungszeit und Pause für ein Schloss."""
    connection = database.get_db()
    connection.execute(
        "INSERT INTO lock_progress "
        "(student_id, worksheet_id, attempts, wrong_attempts, unlocked_at, paused_until, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?) "
        "ON CONFLICT(student_id, worksheet_id) DO UPDATE SET "
        "attempts = excluded.attempts, wrong_attempts = excluded.wrong_attempts, "
        "unlocked_at = excluded.unlocked_at, paused_until = excluded.paused_until, "
        "updated_at = excluded.updated_at",
        (student_id, worksheet_id, attempts, wrong_attempts, unlocked_at, paused_until, iso_time(now)),
    )
    connection.commit()


def _student_worksheet_or_404(worksheet_id, student):
    """Liefert ein Arbeitsblatt der eigenen Lehrkraft oder 404."""
    worksheet = database.get_db().execute(
        "SELECT id, title, teacher_id FROM worksheets WHERE id = ? AND teacher_id = ?",
        (worksheet_id, student["teacher_id"]),
    ).fetchone()
    if worksheet is None:
        abort(404)
    return worksheet


# ---------------------------------------------------------------------------
# App-Fabrik und Routen
# ---------------------------------------------------------------------------


def create_app(test_config=None):
    """Erstellt die Flask-App. test_config überschreibt Einstellungen in Tests."""
    app = Flask(__name__, instance_relative_config=True)

    secure_cookie_default = os.environ.get("SESSION_COOKIE_SECURE", "1").strip().lower()
    app.config.from_mapping(
        SECRET_KEY=os.environ.get("SECRET_KEY", "").strip() or secrets.token_hex(32),
        DATABASE=os.environ.get("DATABASE_PATH", "").strip()
        or os.path.join(app.instance_path, "klassenschloss.sqlite"),
        LEHRER_EINLADUNGSCODE=os.environ.get("LEHRER_EINLADUNGSCODE", "").strip(),
        DEEPSEEK_API_KEY=os.environ.get("DEEPSEEK_API_KEY", "").strip(),
        DEEPSEEK_MODEL=os.environ.get("DEEPSEEK_MODEL", "deepseek-flash").strip()
        or "deepseek-flash",
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=secure_cookie_default not in ("0", "false", "no", "off"),
        MAX_CONTENT_LENGTH=MAX_UPLOAD_BYTES,
        PAUSE_SECONDS=PAUSE_SECONDS,
    )
    if test_config:
        app.config.update(test_config)

    os.makedirs(app.instance_path, exist_ok=True)
    database_dir = os.path.dirname(app.config["DATABASE"])
    if database_dir:
        os.makedirs(database_dir, exist_ok=True)

    database.init_app(app)
    with app.app_context():
        database.init_db()

    # ------------------------------------------------------------------
    # Vor und nach jeder Anfrage: CSRF, Kontext, Sicherheits-Header
    # ------------------------------------------------------------------

    @app.before_request
    def csrf_protect():
        if request.method in SAFE_METHODS:
            return None

        is_tip_request = request.path.endswith("/tipp")
        if is_tip_request or request.is_json:
            supplied = request.headers.get("X-CSRF-Token", "")
        else:
            supplied = request.form.get("_csrf_token", "")

        expected = session.get("csrf_token", "")
        if not expected or not supplied or not hmac.compare_digest(str(expected), str(supplied)):
            if is_tip_request or request.is_json:
                return jsonify(
                    ok=False,
                    error="Die Anfrage ist ungültig. Bitte lade die Seite neu.",
                ), 400
            return render_template(
                "error.html",
                code=400,
                titel="Anfrage abgelehnt",
                nachricht=(
                    "Die Sicherheitsprüfung des Formulars ist fehlgeschlagen. "
                    "Bitte lade die Seite neu und versuche es noch einmal."
                ),
            ), 400
        return None

    @app.context_processor
    def inject_layout():
        return {
            "csrf_token": get_csrf_token(),
            "current_teacher": load_current_teacher(),
            "current_student": load_current_student(),
        }

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data:; style-src 'self'; "
            "script-src 'self'; font-src 'self'; connect-src 'self'; "
            "form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
        )
        return response

    # ------------------------------------------------------------------
    # Fehlerseiten
    # ------------------------------------------------------------------

    def is_tip_request():
        return request.path.endswith("/tipp")

    @app.errorhandler(400)
    def handle_400(error):
        if is_tip_request():
            return jsonify(ok=False, error="Die Anfrage ist ungültig."), 400
        return render_template(
            "error.html",
            code=400,
            titel="Ungültige Anfrage",
            nachricht="Die Anfrage konnte nicht verarbeitet werden. Bitte gehe zurück und versuche es noch einmal.",
        ), 400

    @app.errorhandler(404)
    def handle_404(error):
        if is_tip_request():
            return jsonify(ok=False, error="Diese Aufgabe wurde nicht gefunden."), 404
        return render_template(
            "error.html",
            code=404,
            titel="Seite nicht gefunden",
            nachricht="Diese Seite gibt es nicht. Vielleicht wurde der Inhalt gelöscht oder du hast einen falschen Link benutzt.",
        ), 404

    @app.errorhandler(413)
    def handle_413(error):
        message = "Das Foto ist zu groß. Es darf höchstens 5 MB groß sein."
        if is_tip_request():
            return jsonify(ok=False, error=message), 413
        return render_template(
            "error.html",
            code=413,
            titel="Datei zu groß",
            nachricht=message,
        ), 413

    @app.errorhandler(500)
    def handle_500(error):
        return render_template(
            "error.html",
            code=500,
            titel="Etwas ist schiefgelaufen",
            nachricht="Auf dem Server ist ein Fehler passiert. Bitte versuche es noch einmal.",
        ), 500

    # ------------------------------------------------------------------
    # Startseite
    # ------------------------------------------------------------------

    @app.route("/")
    def startseite():
        return render_template("index.html")

    # ------------------------------------------------------------------
    # Lehrkraft: Registrierung, Anmeldung, Abmeldung
    # ------------------------------------------------------------------

    @app.route("/lehrer/registrieren", methods=["GET", "POST"])
    def lehrer_registrieren():
        if load_current_teacher() is not None:
            return redirect(url_for("lehrer_dashboard"))

        username = ""
        invite_code = ""
        errors = []

        if request.method == "POST":
            username = (request.form.get("username") or "").strip()
            password = request.form.get("password") or ""
            password_repeat = request.form.get("password_repeat") or ""
            invite_code = (request.form.get("invite_code") or "").strip()

            if not USERNAME_RE.match(username):
                errors.append(
                    "Der Benutzername muss 3 bis 30 Zeichen lang sein. Erlaubt sind Buchstaben, "
                    "Zahlen, Punkt, Bindestrich und Unterstrich."
                )
            if len(password) < 8:
                errors.append("Das Passwort muss mindestens 8 Zeichen lang sein.")
            elif password != password_repeat:
                errors.append("Die beiden Passwörter stimmen nicht überein.")
            if not invite_code:
                errors.append("Bitte gib den Lehrer-Einladungscode ein.")

            if not errors:
                configured_code = app.config["LEHRER_EINLADUNGSCODE"]
                if not configured_code:
                    errors.append(
                        "Die Registrierung ist noch nicht eingerichtet. Bitte trage in der "
                        ".env einen Lehrer-Einladungscode ein."
                    )
                else:
                    ip = request.remote_addr or "unbekannt"
                    register_key = f"registrierung:{ip}"
                    remaining = lock_remaining_seconds(register_key)
                    if remaining > 0:
                        errors.append(
                            f"Zu viele falsche Einladungscodes. Bitte warte noch "
                            f"{math.ceil(remaining / 60)} Minuten."
                        )
                    elif not hmac.compare_digest(invite_code, configured_code):
                        locked = register_failed_login(register_key)
                        if locked:
                            errors.append(
                                "Der Einladungscode stimmt nicht. Zu viele Fehlversuche – "
                                f"bitte warte {math.ceil(locked / 60)} Minuten."
                            )
                        else:
                            errors.append("Der Einladungscode stimmt nicht.")
                    else:
                        connection = database.get_db()
                        existing = connection.execute(
                            "SELECT id FROM teachers WHERE username = ?", (username,)
                        ).fetchone()
                        if existing is not None:
                            errors.append("Dieser Benutzername ist schon vergeben.")
                        else:
                            password_hash = hash_secret(password)
                            try:
                                cursor = connection.execute(
                                    "INSERT INTO teachers (username, password_hash, created_at) "
                                    "VALUES (?, ?, ?)",
                                    (username, password_hash, iso_time()),
                                )
                                connection.commit()
                            except sqlite3.IntegrityError:
                                connection.rollback()
                                errors.append("Dieser Benutzername ist schon vergeben.")
                            else:
                                clear_login_failures(register_key)
                                login_teacher(cursor.lastrowid)
                                flash("Konto erstellt. Willkommen bei Klassenschloss!", "success")
                                return redirect(url_for("lehrer_dashboard"))

        return render_template(
            "lehrer_registrieren.html",
            errors=errors,
            username=username,
            invite_code=invite_code,
        )

    @app.route("/lehrer/anmelden", methods=["GET", "POST"])
    def lehrer_anmelden():
        if load_current_teacher() is not None:
            return redirect(url_for("lehrer_dashboard"))

        username = ""
        errors = []

        if request.method == "POST":
            username = (request.form.get("username") or "").strip()
            password = request.form.get("password") or ""

            if not username or not password:
                errors.append("Bitte gib Benutzername und Passwort ein.")
            else:
                ip = request.remote_addr or "unbekannt"
                key = f"lehrer:{ip}:{username.casefold()}"
                remaining = lock_remaining_seconds(key)
                if remaining > 0:
                    errors.append(
                        f"Zu viele Fehlversuche. Bitte warte noch "
                        f"{math.ceil(remaining / 60)} Minuten."
                    )
                else:
                    connection = database.get_db()
                    teacher = connection.execute(
                        "SELECT * FROM teachers WHERE username = ?", (username,)
                    ).fetchone()
                    if teacher is None or not check_password_hash(
                        teacher["password_hash"], password
                    ):
                        locked = register_failed_login(key)
                        if locked:
                            errors.append(
                                "Zu viele Fehlversuche. Bitte warte "
                                f"{math.ceil(locked / 60)} Minuten, bevor du es noch einmal versuchst."
                            )
                        else:
                            errors.append("Benutzername oder Passwort stimmt nicht.")
                    else:
                        clear_login_failures(key)
                        login_teacher(teacher["id"])
                        flash("Du bist angemeldet.", "success")
                        return redirect(url_for("lehrer_dashboard"))

        return render_template("lehrer_anmelden.html", errors=errors, username=username)

    @app.route("/lehrer/abmelden", methods=["POST"])
    def lehrer_abmelden():
        session.clear()
        flash("Du bist abgemeldet.", "info")
        return redirect(url_for("startseite"))

    # ------------------------------------------------------------------
    # Lehrkraft: Übersicht, Gruppen, Arbeitsblätter
    # ------------------------------------------------------------------

    @app.route("/lehrer")
    @teacher_required
    def lehrer_dashboard():
        teacher = load_current_teacher()
        connection = database.get_db()
        groups = connection.execute(
            "SELECT g.*, (SELECT COUNT(*) FROM students s WHERE s.group_id = g.id) "
            "AS student_count FROM groups g WHERE g.teacher_id = ? "
            "ORDER BY g.created_at DESC, g.id DESC",
            (teacher["id"],),
        ).fetchall()
        worksheets = connection.execute(
            "SELECT w.*, (SELECT COUNT(*) FROM tasks t WHERE t.worksheet_id = w.id) "
            "AS task_count FROM worksheets w WHERE w.teacher_id = ? "
            "ORDER BY w.created_at DESC, w.id DESC",
            (teacher["id"],),
        ).fetchall()
        return render_template(
            "lehrer_dashboard.html",
            teacher=teacher,
            groups=groups,
            worksheets=worksheets,
        )

    @app.route("/lehrer/gruppen", methods=["POST"])
    @teacher_required
    def lehrer_gruppe_erstellen():
        teacher = load_current_teacher()
        name = (request.form.get("name") or "").strip()
        if not name or len(name) > 60:
            flash("Bitte gib einen Gruppennamen mit höchstens 60 Zeichen ein.", "error")
            return redirect(url_for("lehrer_dashboard"))

        connection = database.get_db()
        join_code = None
        for _attempt in range(30):
            candidate = str(secrets.randbelow(900000) + 100000)
            exists = connection.execute(
                "SELECT 1 FROM groups WHERE join_code = ?", (candidate,)
            ).fetchone()
            if exists is None:
                join_code = candidate
                break

        if join_code is None:
            flash(
                "Der Beitrittscode konnte nicht erzeugt werden. Bitte versuche es noch einmal.",
                "error",
            )
            return redirect(url_for("lehrer_dashboard"))

        connection.execute(
            "INSERT INTO groups (teacher_id, name, join_code, created_at) VALUES (?, ?, ?, ?)",
            (teacher["id"], name, join_code, iso_time()),
        )
        connection.commit()
        flash(f"Gruppe „{name}“ erstellt. Der Beitrittscode lautet {join_code}.", "success")
        return redirect(url_for("lehrer_dashboard"))

    @app.route("/lehrer/gruppen/<int:group_id>")
    @teacher_required
    def lehrer_gruppe(group_id):
        teacher = load_current_teacher()
        connection = database.get_db()
        group = connection.execute(
            "SELECT * FROM groups WHERE id = ? AND teacher_id = ?",
            (group_id, teacher["id"]),
        ).fetchone()
        if group is None:
            abort(404)

        students = connection.execute(
            "SELECT id, nickname FROM students WHERE group_id = ? "
            "ORDER BY nickname COLLATE NOCASE, id",
            (group_id,),
        ).fetchall()
        worksheets = connection.execute(
            "SELECT id, title FROM worksheets WHERE teacher_id = ? "
            "ORDER BY created_at DESC, id DESC",
            (teacher["id"],),
        ).fetchall()
        progress_rows = connection.execute(
            "SELECT lp.* FROM lock_progress lp "
            "JOIN students s ON s.id = lp.student_id WHERE s.group_id = ?",
            (group_id,),
        ).fetchall()
        progress = {}
        for row in progress_rows:
            progress.setdefault(row["student_id"], {})[row["worksheet_id"]] = row
        opened_count = sum(1 for row in progress_rows if row["unlocked_at"])

        return render_template(
            "lehrer_gruppe.html",
            teacher=teacher,
            group=group,
            students=students,
            worksheets=worksheets,
            progress=progress,
            opened_count=opened_count,
        )

    @app.route("/lehrer/gruppen/<int:group_id>/loeschen", methods=["POST"])
    @teacher_required
    def lehrer_gruppe_loeschen(group_id):
        teacher = load_current_teacher()
        connection = database.get_db()
        group = connection.execute(
            "SELECT id, name FROM groups WHERE id = ? AND teacher_id = ?",
            (group_id, teacher["id"]),
        ).fetchone()
        if group is None:
            abort(404)
        connection.execute(
            "DELETE FROM groups WHERE id = ? AND teacher_id = ?",
            (group_id, teacher["id"]),
        )
        connection.commit()
        flash(
            f"Gruppe „{group['name']}“ und alle zugehörigen Schülerdaten wurden gelöscht.",
            "success",
        )
        return redirect(url_for("lehrer_dashboard"))

    @app.route("/lehrer/arbeitsblaetter/neu")
    @teacher_required
    def lehrer_arbeitsblatt_neu():
        return render_template(
            "lehrer_arbeitsblatt_form.html",
            worksheet=None,
            title="",
            rows=[_empty_row()],
            errors=[],
        )

    @app.route("/lehrer/arbeitsblaetter", methods=["POST"])
    @teacher_required
    def lehrer_arbeitsblatt_erstellen():
        teacher = load_current_teacher()
        title, rows, errors = _parse_worksheet_form(request.form)

        if errors:
            return render_template(
                "lehrer_arbeitsblatt_form.html",
                worksheet=None,
                title=title,
                rows=rows or [_empty_row()],
                errors=errors,
            )

        connection = database.get_db()
        now = iso_time()
        cursor = connection.execute(
            "INSERT INTO worksheets (teacher_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
            (teacher["id"], title, now, now),
        )
        worksheet_id = cursor.lastrowid
        for position, row in enumerate(rows):
            connection.execute(
                "INSERT INTO tasks (worksheet_id, label, solution_raw, solution_value, position) "
                "VALUES (?, ?, ?, ?, ?)",
                (worksheet_id, row["label"], row["solution"], row["solution_value"], position),
            )
        connection.commit()
        flash(f"Arbeitsblatt „{title}“ wurde angelegt.", "success")
        return redirect(url_for("lehrer_dashboard"))

    @app.route("/lehrer/arbeitsblaetter/<int:worksheet_id>/bearbeiten")
    @teacher_required
    def lehrer_arbeitsblatt_bearbeiten(worksheet_id):
        teacher = load_current_teacher()
        connection = database.get_db()
        worksheet = connection.execute(
            "SELECT * FROM worksheets WHERE id = ? AND teacher_id = ?",
            (worksheet_id, teacher["id"]),
        ).fetchone()
        if worksheet is None:
            abort(404)

        tasks = connection.execute(
            "SELECT id, label, solution_raw FROM tasks WHERE worksheet_id = ? "
            "ORDER BY position, id",
            (worksheet_id,),
        ).fetchall()
        rows = [
            {
                "id": str(task["id"]),
                "label": task["label"],
                "solution": task["solution_raw"],
                "error": None,
            }
            for task in tasks
        ] or [_empty_row()]
        return render_template(
            "lehrer_arbeitsblatt_form.html",
            worksheet=worksheet,
            title=worksheet["title"],
            rows=rows,
            errors=[],
        )

    @app.route("/lehrer/arbeitsblaetter/<int:worksheet_id>", methods=["POST"])
    @teacher_required
    def lehrer_arbeitsblatt_aktualisieren(worksheet_id):
        teacher = load_current_teacher()
        connection = database.get_db()
        worksheet = connection.execute(
            "SELECT * FROM worksheets WHERE id = ? AND teacher_id = ?",
            (worksheet_id, teacher["id"]),
        ).fetchone()
        if worksheet is None:
            abort(404)

        title, rows, errors = _parse_worksheet_form(request.form)
        if errors:
            return render_template(
                "lehrer_arbeitsblatt_form.html",
                worksheet=worksheet,
                title=title,
                rows=rows or [_empty_row()],
                errors=errors,
            )

        existing_ids = {
            str(row["id"])
            for row in connection.execute(
                "SELECT id FROM tasks WHERE worksheet_id = ?", (worksheet_id,)
            ).fetchall()
        }
        kept_ids = set()

        for position, row in enumerate(rows):
            if row["id"] in existing_ids:
                connection.execute(
                    "UPDATE tasks SET label = ?, solution_raw = ?, solution_value = ?, position = ? "
                    "WHERE id = ? AND worksheet_id = ?",
                    (
                        row["label"],
                        row["solution"],
                        row["solution_value"],
                        position,
                        int(row["id"]),
                        worksheet_id,
                    ),
                )
                kept_ids.add(row["id"])
            else:
                cursor = connection.execute(
                    "INSERT INTO tasks (worksheet_id, label, solution_raw, solution_value, position) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (worksheet_id, row["label"], row["solution"], row["solution_value"], position),
                )
                kept_ids.add(str(cursor.lastrowid))

        for removed_id in existing_ids - kept_ids:
            connection.execute(
                "DELETE FROM tasks WHERE id = ? AND worksheet_id = ?",
                (int(removed_id), worksheet_id),
            )

        connection.execute(
            "UPDATE worksheets SET title = ?, updated_at = ? WHERE id = ? AND teacher_id = ?",
            (title, iso_time(), worksheet_id, teacher["id"]),
        )
        connection.commit()
        flash(f"Arbeitsblatt „{title}“ wurde gespeichert.", "success")
        return redirect(url_for("lehrer_dashboard"))

    @app.route("/lehrer/arbeitsblaetter/<int:worksheet_id>/loeschen", methods=["POST"])
    @teacher_required
    def lehrer_arbeitsblatt_loeschen(worksheet_id):
        teacher = load_current_teacher()
        connection = database.get_db()
        worksheet = connection.execute(
            "SELECT id, title FROM worksheets WHERE id = ? AND teacher_id = ?",
            (worksheet_id, teacher["id"]),
        ).fetchone()
        if worksheet is None:
            abort(404)
        connection.execute(
            "DELETE FROM worksheets WHERE id = ? AND teacher_id = ?",
            (worksheet_id, teacher["id"]),
        )
        connection.commit()
        flash(f"Arbeitsblatt „{worksheet['title']}“ wurde gelöscht.", "success")
        return redirect(url_for("lehrer_dashboard"))

    # ------------------------------------------------------------------
    # Schülerinnen und Schüler: Beitritt, Liste, Arbeitsblatt, Schloss
    # ------------------------------------------------------------------

    @app.route("/schueler", methods=["GET", "POST"])
    def schueler_join():
        if load_current_student() is not None:
            return redirect(url_for("schueler_liste"))

        errors = []
        form_data = {"group_code": "", "nickname": ""}

        if request.method == "POST":
            group_code = re.sub(r"\s+", "", request.form.get("group_code") or "")
            nickname = (request.form.get("nickname") or "").strip()
            pin = (request.form.get("pin") or "").strip()
            form_data = {"group_code": group_code, "nickname": nickname}

            if not GROUP_CODE_RE.match(group_code):
                errors.append("Der Gruppencode besteht aus genau 6 Ziffern.")
            if not NICKNAME_RE.match(nickname):
                errors.append(
                    "Bitte wähle einen Spitznamen mit 2 bis 24 Zeichen. Erlaubt sind Buchstaben, "
                    "Zahlen, Leerzeichen, Punkt, Bindestrich und Unterstrich."
                )
            if not PIN_RE.match(pin):
                errors.append("Die PIN muss aus genau 4 Ziffern bestehen.")

            if not errors:
                connection = database.get_db()
                group = connection.execute(
                    "SELECT * FROM groups WHERE join_code = ?", (group_code,)
                ).fetchone()
                if group is None:
                    errors.append(
                        "Diesen Gruppencode gibt es nicht. Bitte prüfe die sechs Ziffern bei deiner Lehrkraft."
                    )
                else:
                    existing = connection.execute(
                        "SELECT * FROM students WHERE group_id = ? AND nickname = ?",
                        (group["id"], nickname),
                    ).fetchone()
                    ip = request.remote_addr or "unbekannt"

                    if existing is not None:
                        key = f"schueler:{ip}:{group['id']}:{nickname.casefold()}"
                        remaining = lock_remaining_seconds(key)
                        if remaining > 0:
                            errors.append(
                                f"Zu viele Fehlversuche. Bitte warte noch "
                                f"{math.ceil(remaining / 60)} Minuten."
                            )
                        elif not check_password_hash(existing["pin_hash"], pin):
                            locked = register_failed_login(key)
                            if locked:
                                errors.append(
                                    "Spitzname oder PIN stimmt nicht. Zu viele Fehlversuche – "
                                    f"bitte warte {math.ceil(locked / 60)} Minuten."
                                )
                            else:
                                errors.append("Spitzname oder PIN stimmt nicht.")
                        else:
                            clear_login_failures(key)
                            login_student(existing["id"])
                            flash(f"Willkommen zurück, {existing['nickname']}!", "success")
                            return redirect(url_for("schueler_liste"))
                    else:
                        pin_hash = hash_secret(pin)
                        try:
                            cursor = connection.execute(
                                "INSERT INTO students (group_id, nickname, pin_hash, created_at) "
                                "VALUES (?, ?, ?, ?)",
                                (group["id"], nickname, pin_hash, iso_time()),
                            )
                            connection.commit()
                        except sqlite3.IntegrityError:
                            connection.rollback()
                            errors.append(
                                "Dieser Spitzname ist gerade belegt. Bitte versuche es noch einmal."
                            )
                        else:
                            login_student(cursor.lastrowid)
                            flash(f"Du bist der Gruppe „{group['name']}“ beigetreten.", "success")
                            return redirect(url_for("schueler_liste"))

        return render_template("schueler_beitritt.html", errors=errors, form_data=form_data)

    @app.route("/schueler/abmelden", methods=["POST"])
    def schueler_abmelden():
        session.clear()
        flash("Du bist abgemeldet.", "info")
        return redirect(url_for("startseite"))

    @app.route("/schueler/arbeitsblaetter")
    @student_required
    def schueler_liste():
        student = load_current_student()
        connection = database.get_db()
        worksheets = connection.execute(
            "SELECT w.id, w.title, "
            "(SELECT COUNT(*) FROM tasks t WHERE t.worksheet_id = w.id) AS task_count "
            "FROM worksheets w WHERE w.teacher_id = ? "
            "ORDER BY w.created_at DESC, w.id DESC",
            (student["teacher_id"],),
        ).fetchall()
        progress_rows = connection.execute(
            "SELECT worksheet_id, attempts, unlocked_at, paused_until FROM lock_progress "
            "WHERE student_id = ?",
            (student["id"],),
        ).fetchall()
        progress = {row["worksheet_id"]: row for row in progress_rows}
        now = current_time()
        return render_template(
            "schueler_liste.html",
            student=student,
            worksheets=worksheets,
            progress=progress,
            now=now,
        )

    @app.route("/schueler/arbeitsblatt/<int:worksheet_id>")
    @student_required
    def schueler_arbeitsblatt(worksheet_id):
        student = load_current_student()
        worksheet = _student_worksheet_or_404(worksheet_id, student)
        connection = database.get_db()

        # Wichtig: Für die Schüleransicht werden die Lösungen gar nicht geladen.
        tasks = connection.execute(
            "SELECT id, label, position FROM tasks WHERE worksheet_id = ? "
            "ORDER BY position, id",
            (worksheet_id,),
        ).fetchall()
        answer_rows = connection.execute(
            "SELECT a.task_id, a.value_raw FROM answers a JOIN tasks t ON t.id = a.task_id "
            "WHERE a.student_id = ? AND t.worksheet_id = ?",
            (student["id"], worksheet_id),
        ).fetchall()
        answers = {row["task_id"]: row["value_raw"] for row in answer_rows}
        progress = connection.execute(
            "SELECT * FROM lock_progress WHERE student_id = ? AND worksheet_id = ?",
            (student["id"], worksheet_id),
        ).fetchone()
        tip_rows = connection.execute(
            "SELECT tc.task_id, tc.tips_used FROM tip_counts tc JOIN tasks t ON t.id = tc.task_id "
            "WHERE tc.student_id = ? AND t.worksheet_id = ?",
            (student["id"], worksheet_id),
        ).fetchall()
        tip_counts = {row["task_id"]: row["tips_used"] for row in tip_rows}

        unlocked = bool(progress is not None and progress["unlocked_at"])
        pause_seconds = 0
        if not unlocked and progress is not None and progress["paused_until"]:
            now = current_time()
            if progress["paused_until"] > now:
                pause_seconds = max(1, math.ceil(progress["paused_until"] - now))

        return render_template(
            "schueler_arbeitsblatt.html",
            student=student,
            worksheet=worksheet,
            tasks=tasks,
            answers=answers,
            progress=progress,
            unlocked=unlocked,
            pause_seconds=pause_seconds,
            tip_counts=tip_counts,
            tips_enabled=bool(app.config["DEEPSEEK_API_KEY"].strip()),
        )

    @app.route("/schueler/arbeitsblatt/<int:worksheet_id>", methods=["POST"])
    @student_required
    def schueler_arbeitsblatt_aktion(worksheet_id):
        student = load_current_student()
        worksheet = _student_worksheet_or_404(worksheet_id, student)
        connection = database.get_db()

        # Lösungen werden nur hier auf dem Server geladen und nie gerendert.
        tasks_full = connection.execute(
            "SELECT id, label, solution_value FROM tasks WHERE worksheet_id = ? "
            "ORDER BY position, id",
            (worksheet_id,),
        ).fetchall()

        action = request.form.get("action", "save")
        if action not in ("save", "unlock"):
            abort(400)

        now = current_time()
        answers = {}
        for task in tasks_full:
            raw_value = (request.form.get(f"answer_{task['id']}") or "").strip()
            if len(raw_value) > MAX_ANSWER_CHARS:
                flash(
                    "Eine deiner Eingaben ist zu lang. Bitte schreibe nur dein Ergebnis in das Feld.",
                    "error",
                )
                return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))
            answers[task["id"]] = raw_value

        for task_id, raw_value in answers.items():
            connection.execute(
                "INSERT INTO answers (student_id, task_id, value_raw, updated_at) "
                "VALUES (?, ?, ?, ?) "
                "ON CONFLICT(student_id, task_id) DO UPDATE SET "
                "value_raw = excluded.value_raw, updated_at = excluded.updated_at",
                (student["id"], task_id, raw_value, iso_time(now)),
            )
        connection.commit()

        if action == "save":
            flash("Deine Ergebnisse wurden gespeichert.", "success")
            return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))

        progress = connection.execute(
            "SELECT * FROM lock_progress WHERE student_id = ? AND worksheet_id = ?",
            (student["id"], worksheet_id),
        ).fetchone()

        if progress is not None and progress["unlocked_at"]:
            flash("Das Schloss ist bereits geöffnet.", "info")
            return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))

        # Pause nach zu vielen Fehlversuchen: Server prüft immer zuerst.
        if progress is not None and progress["paused_until"] and progress["paused_until"] > now:
            remaining = max(1, math.ceil(progress["paused_until"] - now))
            flash(
                f"Das Schloss ist noch {remaining} Sekunden gesperrt. "
                "Bitte warte kurz und versuche es danach noch einmal.",
                "error",
            )
            return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))

        code_raw = (request.form.get("code") or "").strip()
        if not code_raw:
            flash(
                "Gib zuerst deinen Code ein. Addiere deine Ergebnisse und trage die Summe ein.",
                "error",
            )
            return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))

        try:
            entered_code = logic.parse_number(code_raw)
        except logic.NumberParseError as error:
            flash(f"Dein Code konnte nicht gelesen werden. {error}", "error")
            return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))

        expected_code = logic.sum_solutions(
            logic.parse_stored_value(task["solution_value"]) for task in tasks_full
        )
        attempts = (progress["attempts"] if progress else 0) + 1
        wrong_attempts = progress["wrong_attempts"] if progress else 0

        if logic.values_match(entered_code, expected_code):
            _save_progress(
                student["id"],
                worksheet_id,
                attempts,
                wrong_attempts,
                iso_time(now),
                None,
                now,
            )
            flash("Schloss geöffnet! Du hast den Code geknackt.", "success")
            return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))

        wrong_attempts += 1
        if wrong_attempts >= PAUSE_AFTER_FAILURES:
            pause_length = int(app.config["PAUSE_SECONDS"])
            _save_progress(
                student["id"],
                worksheet_id,
                attempts,
                wrong_attempts,
                None,
                now + pause_length,
                now,
            )
            if wrong_attempts == PAUSE_AFTER_FAILURES:
                flash(
                    "Das war leider nicht der richtige Code. Nach 5 Fehlversuchen ist das Schloss "
                    f"{pause_length} Sekunden gesperrt. Bitte warte kurz.",
                    "error",
                )
            else:
                flash(
                    "Das war leider nicht der richtige Code. Das Schloss ist wieder "
                    f"{pause_length} Sekunden gesperrt. Bitte warte kurz.",
                    "error",
                )
        else:
            _save_progress(
                student["id"],
                worksheet_id,
                attempts,
                wrong_attempts,
                None,
                None,
                now,
            )
            flash(
                "Der Code stimmt noch nicht. Zähle deine Ergebnisse noch einmal zusammen.",
                "error",
            )

        if wrong_attempts >= HINT_AFTER_FAILURES:
            hint_tasks = [
                {
                    "id": task["id"],
                    "label": task["label"],
                    "solution": logic.parse_stored_value(task["solution_value"]),
                }
                for task in tasks_full
            ]
            wrong_labels = logic.wrong_task_labels(hint_tasks, answers)
            if wrong_labels:
                label_text = ", ".join(f"Aufgabe {label}" for label in wrong_labels)
                flash(f"Schau dir diese Aufgaben noch einmal an: {label_text}.", "hint")
            else:
                flash(
                    "Deine eingetragenen Ergebnisse sehen richtig aus. "
                    "Prüfe deine Summe noch einmal.",
                    "hint",
                )

        return redirect(url_for("schueler_arbeitsblatt", worksheet_id=worksheet_id))

    # ------------------------------------------------------------------
    # KI-Tipp (nur für angemeldete Schülerinnen und Schüler)
    # ------------------------------------------------------------------

    @app.route("/schueler/arbeitsblatt/<int:worksheet_id>/tipp", methods=["POST"])
    def schueler_tipp(worksheet_id):
        student = load_current_student()
        if student is None:
            return jsonify(
                ok=False,
                error="Deine Sitzung ist abgelaufen. Bitte lade die Seite neu und melde dich wieder an.",
            ), 401

        connection = database.get_db()
        worksheet = connection.execute(
            "SELECT id, title, teacher_id FROM worksheets WHERE id = ? AND teacher_id = ?",
            (worksheet_id, student["teacher_id"]),
        ).fetchone()
        if worksheet is None:
            return jsonify(ok=False, error="Dieses Arbeitsblatt gibt es nicht."), 404

        task_raw = (request.form.get("task_id") or "").strip()
        if not task_raw.isdigit():
            return jsonify(ok=False, error="Die Aufgabe konnte nicht erkannt werden. Lade die Seite neu."), 400
        # Lösungen werden hier absichtlich nicht geladen und nicht an die KI geschickt.
        task = connection.execute(
            "SELECT id, label FROM tasks WHERE id = ? AND worksheet_id = ?",
            (int(task_raw), worksheet_id),
        ).fetchone()
        if task is None:
            return jsonify(ok=False, error="Diese Aufgabe gibt es nicht."), 404

        if not app.config["DEEPSEEK_API_KEY"].strip():
            return jsonify(
                ok=False,
                error=(
                    "Die KI-Tipps sind gerade nicht eingerichtet. Frag deine Lehrkraft. "
                    "Alle anderen Funktionen funktionieren normal."
                ),
            ), 503

        task_text = (request.form.get("text") or "").strip()
        if len(task_text) > tipps.MAX_TASK_TEXT_CHARS:
            return jsonify(
                ok=False,
                error="Der Aufgabentext ist zu lang. Bitte kürze ihn auf höchstens 1500 Zeichen.",
            ), 400

        image_data_url = None
        uploaded = request.files.get("image")
        if uploaded is not None and (uploaded.filename or "").strip():
            raw_bytes = uploaded.read(tipps.MAX_IMAGE_BYTES + 1)
            try:
                image_data_url = tipps.image_bytes_to_data_url(raw_bytes, uploaded.mimetype)
            except tipps.ImageError as error:
                return jsonify(ok=False, error=str(error)), 400

        if not task_text and not image_data_url:
            return jsonify(
                ok=False,
                error="Tippe die Aufgabe ab oder wähle ein Foto aus.",
            ), 400

        count_row = connection.execute(
            "SELECT tips_used FROM tip_counts WHERE student_id = ? AND task_id = ?",
            (student["id"], task["id"]),
        ).fetchone()
        tips_used = count_row["tips_used"] if count_row else 0
        if tips_used >= 3:
            return jsonify(
                ok=False,
                error=(
                    "Du hast für diese Aufgabe schon 3 Tipps bekommen. "
                    "Versuche es jetzt mit deinen eigenen Notizen."
                ),
            ), 429

        try:
            tip_text = tipps.request_tip(
                task["label"],
                task_text,
                tips_used + 1,
                image_data_url,
                app.config["DEEPSEEK_API_KEY"],
                app.config["DEEPSEEK_MODEL"],
            )
        except tipps.TipError as error:
            return jsonify(ok=False, error=error.message), error.status_code

        now = current_time()
        connection.execute(
            "INSERT INTO tip_counts (student_id, task_id, tips_used, updated_at) "
            "VALUES (?, ?, 1, ?) "
            "ON CONFLICT(student_id, task_id) DO UPDATE SET "
            "tips_used = tips_used + 1, updated_at = excluded.updated_at",
            (student["id"], task["id"], iso_time(now)),
        )
        connection.commit()

        return jsonify(
            ok=True,
            tip=tip_text,
            tip_number=tips_used + 1,
            remaining=3 - (tips_used + 1),
        )

    return app


app = create_app()


if __name__ == "__main__":
    host = os.environ.get("FLASK_HOST", "127.0.0.1").strip() or "127.0.0.1"
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0").strip().lower() in ("1", "true", "yes")
    app.run(host=host, port=port, debug=debug)
