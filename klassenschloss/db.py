"""SQLite-Anbindung für Klassenschloss."""

import sqlite3

from flask import current_app, g


SCHEMA = """
CREATE TABLE IF NOT EXISTS teachers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    join_code TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    nickname TEXT NOT NULL COLLATE NOCASE,
    pin_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (group_id, nickname)
);

CREATE TABLE IF NOT EXISTS worksheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    solution_raw TEXT NOT NULL,
    solution_value TEXT NOT NULL,
    position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    value_raw TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE (student_id, task_id)
);

CREATE TABLE IF NOT EXISTS lock_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE CASCADE,
    attempts INTEGER NOT NULL DEFAULT 0,
    wrong_attempts INTEGER NOT NULL DEFAULT 0,
    unlocked_at TEXT,
    paused_until REAL,
    updated_at TEXT NOT NULL,
    UNIQUE (student_id, worksheet_id)
);

CREATE TABLE IF NOT EXISTS tip_counts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    tips_used INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE (student_id, task_id)
);

CREATE TABLE IF NOT EXISTS login_attempts (
    key TEXT PRIMARY KEY,
    failures INTEGER NOT NULL,
    last_failed_at REAL NOT NULL,
    locked_until REAL
);

CREATE INDEX IF NOT EXISTS idx_groups_teacher ON groups(teacher_id);
CREATE INDEX IF NOT EXISTS idx_students_group ON students(group_id);
CREATE INDEX IF NOT EXISTS idx_worksheets_teacher ON worksheets(teacher_id);
CREATE INDEX IF NOT EXISTS idx_tasks_worksheet ON tasks(worksheet_id);
CREATE INDEX IF NOT EXISTS idx_answers_student ON answers(student_id);
CREATE INDEX IF NOT EXISTS idx_answers_task ON answers(task_id);
CREATE INDEX IF NOT EXISTS idx_lock_student ON lock_progress(student_id);
CREATE INDEX IF NOT EXISTS idx_lock_worksheet ON lock_progress(worksheet_id);
CREATE INDEX IF NOT EXISTS idx_tip_student ON tip_counts(student_id);
CREATE INDEX IF NOT EXISTS idx_tip_task ON tip_counts(task_id);
"""


def get_db():
    """Gibt die SQLite-Verbindung für die aktuelle Anfrage zurück."""
    if "db" not in g:
        connection = sqlite3.connect(current_app.config["DATABASE"])
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        if current_app.config.get("TESTING"):
            # In Tests darf SQLite schneller schreiben (keine Wartezeit auf die Platte).
            connection.execute("PRAGMA synchronous = OFF")
        g.db = connection
    return g.db


def close_db(_error=None):
    """Schließt die Datenbankverbindung am Ende der Anfrage."""
    connection = g.pop("db", None)
    if connection is not None:
        connection.close()


def init_db():
    """Legt alle Tabellen an, falls sie noch nicht existieren."""
    connection = get_db()
    connection.executescript(SCHEMA)
    connection.commit()


def init_app(app):
    """Registriert das Schließen der Datenbankverbindung."""
    app.teardown_appcontext(close_db)
