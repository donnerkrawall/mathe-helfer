(() => {
  'use strict';

  const KEY = 'klassenschloss-beta-v1';
  const PAUSE_SECONDS = 60;
  const PAUSE_AFTER = 5;
  const HINT_AFTER = 2;

  const app = document.getElementById('app');
  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ------------------------------------------------------------------ */
  /* Zahlen und Brüche (exakt, Toleranz 0,01)                            */
  /* ------------------------------------------------------------------ */

  function gcd(a, b) {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b) [a, b] = [b, a % b];
    return a;
  }

  function frac(n, d = 1n) {
    if (d === 0n) throw new Error('Nenner darf nicht 0 sein.');
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = gcd(n, d) || 1n;
    return { n: n / g, d: d / g };
  }

  function parseNumber(raw) {
    const text = String(raw ?? '').trim().replace('−', '-');
    if (!text) throw new Error('Zahl oder Bruch eingeben.');
    if (/^[+-]?\d+$/.test(text)) return frac(BigInt(text), 1n);
    let m = text.match(/^([+-]?)(?:(\d+)[.,](\d+)|[.,](\d+))$/);
    if (m) {
      const sign = m[1] === '-' ? -1n : 1n;
      const whole = m[2] || '0';
      const dec = m[3] ?? m[4];
      return frac(sign * BigInt(whole + dec), 10n ** BigInt(dec.length));
    }
    m = text.match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
    if (m) return frac(BigInt(m[1]), BigInt(m[2]));
    if (text.includes('/')) throw new Error('Brüche wie 3/4 schreiben.');
    throw new Error('Zahl oder Bruch eingeben.');
  }

  const stored = (value) => String(value).split('/').map((part) => BigInt(part || '1'));
  const parseStored = (text) => {
    const [n, d] = stored(text);
    return frac(n, d ?? 1n);
  };
  const sumValues = (list) => list.reduce((a, f) => frac(a.n * f.d + f.n * a.d, a.d * f.d), frac(0n));
  const valuesMatch = (a, b) => {
    const diff = frac(a.n * b.d - b.n * a.d, a.d * b.d);
    const abs = diff.n < 0n ? -diff.n : diff.n;
    return abs * 100n <= diff.d;
  };

  /* ------------------------------------------------------------------ */
  /* Speicher (nur localStorage, Testversion)                            */
  /* ------------------------------------------------------------------ */

  function fresh() {
    return { version: 1, nextId: 1, groups: [], students: [], worksheets: [], answers: {}, progress: {}, session: null };
  }

  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY));
      if (data && data.version === 1) return data;
    } catch (error) {
      /* Ungültige Daten werden ersetzt. */
    }
    return fresh();
  }

  let db = load();
  const persist = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (error) {
      /* Im privaten Modus nicht verfügbar. */
    }
  };
  const nextId = () => db.nextId++;

  let view = { name: 'home' };
  let flashes = [];
  let timer = null;

  const flashLines = () => flashes.map((item) => `<div class="flash${item.kind ? ` flash--${item.kind}` : ''}" role="status">${esc(item.text)}</div>`).join('');
  const setFlashes = (...items) => {
    flashes = items.filter(Boolean);
  };
  const setFlash = (text, kind) => setFlashes({ text, kind });
  const go = (next) => {
    view = next;
    render();
  };

  const currentStudent = () =>
    db.session && db.session.role === 'student' ? db.students.find((s) => s.id === db.session.studentId) || null : null;
  const studentProgress = (studentId, worksheetId) => (db.progress[studentId] || {})[worksheetId] || null;
  const pauseRemaining = (progress) => {
    if (!progress || !progress.pausedUntil) return 0;
    return Math.max(0, Math.ceil((progress.pausedUntil - Date.now()) / 1000));
  };
  const newGroupCode = () => {
    let code;
    do {
      code = String(Math.floor(100000 + Math.random() * 900000));
    } while (db.groups.some((g) => g.code === code));
    return code;
  };
  const lockSvg = (open = false) => `
    <svg viewBox="0 0 96 96" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <rect class="lock-body" x="19" y="42" width="58" height="40" rx="3" />
      <path class="lock-shackle" d="M31 42V29a17 17 0 0 1 34 0v13" />
      <circle cx="48" cy="59" r="4" />
      <path d="M48 63v9" />
      ${open ? '<path d="M13 31l6 4M83 31l-6 4M48 12v6" />' : ''}
    </svg>`;

  /* ------------------------------------------------------------------ */
  /* Ansichten                                                           */
  /* ------------------------------------------------------------------ */

  function renderHome() {
    return `
      <section aria-labelledby="home-title">
        <p class="kicker">Testversion</p>
        <h1 id="home-title">Klassenschloss</h1>
        <p class="lead">Arbeitsblätter als Schloss. Läuft lokal im Browser.</p>
        <div class="home-actions">
          <article class="home-card">
            <h2>Lehrkraft</h2>
            <p>Gruppen und Arbeitsblätter anlegen.</p>
            <div><button type="button" class="btn btn--primary" data-nav="teacher">Lehrkraft öffnen</button></div>
          </article>
          <article class="home-card">
            <h2>Schüler</h2>
            <p>Ergebnisse eintragen und Schloss öffnen.</p>
            <div><button type="button" class="btn btn--primary" data-nav="student">Schüler öffnen</button></div>
          </article>
        </div>
      </section>`;
  }

  function renderTeacher() {
    const groups = db.groups
      .map((group) => {
        const count = db.students.filter((s) => s.groupId === group.id).length;
        return `
          <li class="card">
            <h3>${esc(group.name)}</h3>
            <p class="meta">${count} ${count === 1 ? 'Schüler' : 'Schüler'} · Code <span class="code-chip">${esc(group.code.slice(0, 3))} ${esc(group.code.slice(3))}</span></p>
            <div class="actions">
              <button type="button" class="btn btn--secondary btn--small" data-open-group="${group.id}">Übersicht</button>
              <button type="button" class="btn btn--danger btn--small" data-delete-group="${group.id}">Löschen</button>
            </div>
          </li>`;
      })
      .join('');

    const worksheets = db.worksheets
      .map(
        (ws) => `
          <li class="card">
            <h3>${esc(ws.title)}</h3>
            <p class="meta">${ws.tasks.length} ${ws.tasks.length === 1 ? 'Aufgabe' : 'Aufgaben'}</p>
            <div class="actions">
              <button type="button" class="btn btn--secondary btn--small" data-edit-ws="${ws.id}">Bearbeiten</button>
              <button type="button" class="btn btn--danger btn--small" data-delete-ws="${ws.id}">Löschen</button>
            </div>
          </li>`,
      )
      .join('');

    return `
      <div class="page-head">
        <div><p class="kicker">Lehrkraft</p><h1>Übersicht</h1></div>
        <button type="button" class="btn btn--ghost btn--small" data-action="logout">Abmelden</button>
      </div>
      <div class="grid2">
        <section class="panel" aria-labelledby="groups-title">
          <div class="panel-head"><h2 id="groups-title">Gruppen</h2></div>
          <form class="inline-form" data-form="group" novalidate>
            <input id="group-name" name="name" type="text" maxlength="60" placeholder="Gruppe, z. B. 7b" autocomplete="off" aria-label="Gruppenname" />
            <button type="submit" class="btn btn--primary btn--small">Erstellen</button>
          </form>
          ${groups ? `<ul class="list">${groups}</ul>` : '<p class="empty">Noch keine Gruppen.</p>'}
        </section>
        <section class="panel" aria-labelledby="sheets-title">
          <div class="panel-head"><h2 id="sheets-title">Arbeitsblätter</h2></div>
          <p class="note">Nur Titel, Nummer und Lösung.</p>
          <p style="margin-bottom: 12px"><button type="button" class="btn btn--primary btn--small" data-new-ws>Neues Arbeitsblatt</button></p>
          ${worksheets ? `<ul class="list">${worksheets}</ul>` : '<p class="empty">Noch keine Arbeitsblätter.</p>'}
        </section>
      </div>`;
  }

  function renderGroup(group) {
    const students = db.students.filter((s) => s.groupId === group.id).sort((a, b) => a.nickname.localeCompare(b.nickname, 'de'));
    let table = '';
    if (students.length && db.worksheets.length) {
      const head = db.worksheets.map((ws) => `<th scope="col">${esc(ws.title)}</th>`).join('');
      const rows = students
        .map((student) => {
          const cells = db.worksheets
            .map((ws) => {
              const p = studentProgress(student.id, ws.id);
              if (p && p.unlockedAt) {
                return `<td><span class="state state--open">Geöffnet</span> <span class="meta">${p.attempts} ${p.attempts === 1 ? 'Versuch' : 'Versuche'}</span></td>`;
              }
              if (p && p.attempts > 0) {
                return `<td><span class="state state--closed">Noch zu</span> <span class="meta">${p.attempts} ${p.attempts === 1 ? 'Versuch' : 'Versuche'}</span></td>`;
              }
              return '<td><span class="meta">Nicht versucht</span></td>';
            })
            .join('');
          return `<tr><th scope="row">${esc(student.nickname)}</th>${cells}</tr>`;
        })
        .join('');
      table = `<div class="table-wrap"><table><thead><tr><th scope="col">Schüler</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    const empty = !students ? 'Noch keine Schüler.' : !db.worksheets.length ? 'Noch keine Arbeitsblätter.' : '';
    return `
      <button type="button" class="back" data-back="teacher">Zurück</button>
      <div class="page-head">
        <div>
          <p class="kicker">Gruppe</p>
          <h1>${esc(group.name)}</h1>
          <p class="lead">Code <span class="code-chip">${esc(group.code.slice(0, 3))} ${esc(group.code.slice(3))}</span></p>
        </div>
        <button type="button" class="btn btn--danger btn--small" data-delete-group="${group.id}">Gruppe löschen</button>
      </div>
      <section class="panel">
        <div class="panel-head"><h2>Wer hat geöffnet?</h2></div>
        ${table || `<p class="empty">${empty}</p>`}
      </section>`;
  }

  function renderEditor(ws) {
    const rows = view.rows
      .map(
        (row, index) => `
        <div class="task-row">
          <div class="field">
            <label for="label-${index}">Nummer</label>
            <input id="label-${index}" type="text" maxlength="16" value="${esc(row.label)}" data-row="${index}" data-field="label" placeholder="1" autocomplete="off" />
          </div>
          <div class="field">
            <label for="solution-${index}">Lösung</label>
            <input id="solution-${index}" type="text" maxlength="64" value="${esc(row.solution)}" data-row="${index}" data-field="solution" placeholder="12 oder 3/4" autocomplete="off" />
          </div>
          <button type="button" class="btn btn--ghost btn--small" data-remove-row="${index}">Entfernen</button>
          ${row.error ? `<p class="row-error">${esc(row.error)}</p>` : ''}
        </div>`,
      )
      .join('');
    const errors = view.errors.length
      ? `<div class="flash flash--error" role="alert">${view.errors.map(esc).join('<br />')}</div>`
      : '';
    return `
      <button type="button" class="back" data-back="teacher">Zurück</button>
      <div class="page-head"><div><p class="kicker">Arbeitsblatt</p><h1>${ws ? 'Bearbeiten' : 'Neues Arbeitsblatt'}</h1></div></div>
      ${errors}
      <form class="panel form-stack" data-form="worksheet" novalidate>
        <div class="field">
          <label for="ws-title">Titel</label>
          <input id="ws-title" type="text" maxlength="80" value="${esc(view.title)}" data-ws-title placeholder="z. B. Blatt 1" autocomplete="off" />
        </div>
        <div>
          <h2 style="margin-bottom: 4px">Aufgaben</h2>
          <p class="note">Nur Nummer und Lösung.</p>
          ${rows}
          <p style="margin-top: 10px"><button type="button" class="btn btn--secondary btn--small" data-add-row>Zeile hinzufügen</button></p>
        </div>
        <div class="btn-row">
          <button type="submit" class="btn btn--primary">Speichern</button>
          <button type="button" class="btn btn--ghost" data-back="teacher">Abbrechen</button>
        </div>
      </form>`;
  }

  function renderJoin() {
    return `
      <button type="button" class="back" data-back="home">Zurück</button>
      <section>
        <p class="kicker">Schüler</p>
        <h1>Gruppe beitreten</h1>
        <p class="lead">Code, Spitzname und PIN.</p>
      </section>
      <form class="panel form-stack" data-form="join" novalidate style="margin-top: 16px; max-width: 520px">
        <div class="field">
          <label for="join-code">Gruppencode</label>
          <input id="join-code" type="text" inputmode="numeric" maxlength="7" autocomplete="off" placeholder="6 Ziffern" />
        </div>
        <div class="field">
          <label for="join-nick">Spitzname</label>
          <input id="join-nick" type="text" maxlength="24" autocomplete="off" placeholder="z. B. Mika" />
        </div>
        <div class="field">
          <label for="join-pin">PIN</label>
          <input id="join-pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="4 Ziffern" />
        </div>
        <div><button type="submit" class="btn btn--primary">Beitreten</button></div>
      </form>`;
  }

  function renderStudentList(student) {
    const group = db.groups.find((g) => g.id === student.groupId);
    const items = db.worksheets
      .map((ws) => {
        const p = studentProgress(student.id, ws.id);
        let status = '<span class="meta">Neu</span>';
        if (p && p.unlockedAt) status = '<span class="state state--open">Schloss geöffnet</span>';
        else if (p && pauseRemaining(p) > 0) status = `<span class="state state--closed">Gesperrt</span> <span class="meta">${p.attempts} ${p.attempts === 1 ? 'Versuch' : 'Versuche'}</span>`;
        else if (p && p.attempts > 0) status = `<span class="state state--closed">Noch zu</span> <span class="meta">${p.attempts} ${p.attempts === 1 ? 'Versuch' : 'Versuche'}</span>`;
        return `
          <li class="card">
            <h3>${esc(ws.title)}</h3>
            <p class="meta">${ws.tasks.length} ${ws.tasks.length === 1 ? 'Aufgabe' : 'Aufgaben'} · ${status}</p>
            <div><button type="button" class="btn btn--primary btn--small" data-open-ws="${ws.id}">Öffnen</button></div>
          </li>`;
      })
      .join('');
    return `
      <div class="page-head">
        <div>
          <p class="kicker">Gruppe ${esc(group ? group.name : '')}</p>
          <h1>Hallo, ${esc(student.nickname)}!</h1>
        </div>
        <button type="button" class="btn btn--ghost btn--small" data-action="logout">Abmelden</button>
      </div>
      ${items ? `<ul class="list">${items}</ul>` : '<div class="panel"><p class="empty">Noch keine Arbeitsblätter.</p></div>'}`;
  }

  function renderStudentWorksheet(ws, student) {
    const p = studentProgress(student.id, ws.id);
    const unlocked = Boolean(p && p.unlockedAt);
    const pause = unlocked ? 0 : pauseRemaining(p);
    const answers = db.answers[student.id] || {};
    const tasks = ws.tasks
      .map(
        (task) => `
        <article class="task">
          <h3>Aufgabe ${esc(task.label)}</h3>
          <div class="field answer">
            <label for="answer-${task.id}">Ergebnis</label>
            <input id="answer-${task.id}" data-answer="${task.id}" type="text" maxlength="64" value="${esc(answers[task.id] || '')}" placeholder="Ergebnis" autocomplete="off" ${unlocked ? 'readonly' : ''} />
          </div>
        </article>`,
      )
      .join('');

    const unlockedPanel = unlocked
      ? `<section class="unlocked">
          <div class="lock-figure lock-figure--open">${lockSvg(true)}</div>
          <div><h2>Schloss geöffnet!</h2><p>Code stimmt. Ergebnisse gespeichert.</p></div>
        </section>`
      : '';

    const lockPanel = unlocked
      ? ''
      : `<section class="lock-panel">
          <h2>Schloss öffnen</h2>
          <p class="note">Summe selbst addieren. Die App zeigt sie nicht.</p>
          ${pause > 0 ? `<div class="pause-note" role="alert">Gesperrt. Noch <strong data-countdown>${pause}</strong> Sekunden.</div>` : ''}
          <div class="field">
            <label for="code">Dein Code (Summe)</label>
            <input id="code" type="text" maxlength="64" placeholder="Summe als Zahl oder Bruch" autocomplete="off" ${pause > 0 ? 'disabled' : ''} />
          </div>
          <div class="btn-row" style="margin-top: 12px">
            <button type="submit" class="btn btn--secondary" data-action="save">Ergebnisse speichern</button>
            <button type="submit" class="btn btn--primary" data-action="unlock" ${pause > 0 ? 'disabled' : ''}>Schloss öffnen</button>
          </div>
        </section>`;

    return `
      <button type="button" class="back" data-back="student-list">Zurück</button>
      <div class="page-head"><div><p class="kicker">${esc(student.nickname)}</p><h1>${esc(ws.title)}</h1></div></div>
      ${unlockedPanel}
      <form data-form="student" novalidate>
        ${tasks}
        ${lockPanel}
      </form>`;
  }

  function render() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    let body = '';
    let active = 'home';

    if (view.name === 'teacher') {
      active = 'teacher';
      body = renderTeacher();
    } else if (view.name === 'group') {
      active = 'teacher';
      const group = db.groups.find((g) => g.id === view.groupId);
      body = group ? renderGroup(group) : renderTeacher();
    } else if (view.name === 'worksheetForm') {
      active = 'teacher';
      const ws = view.wsId ? db.worksheets.find((w) => w.id === view.wsId) : null;
      body = renderEditor(ws);
    } else if (view.name === 'join') {
      active = 'student';
      body = renderJoin();
    } else if (view.name === 'studentList') {
      active = 'student';
      const student = currentStudent();
      body = student ? renderStudentList(student) : renderJoin();
    } else if (view.name === 'studentWorksheet') {
      active = 'student';
      const student = currentStudent();
      const ws = db.worksheets.find((w) => w.id === view.worksheetId);
      body = student && ws ? renderStudentWorksheet(ws, student) : renderJoin();
    } else {
      active = 'home';
      body = renderHome();
    }

    app.innerHTML = `${flashLines()}${body}`;
    flashes = [];
    document.querySelectorAll('[data-nav]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.nav === active);
    });
    startCountdown();
  }

  function startCountdown() {
    if (view.name !== 'studentWorksheet' || !currentStudent()) return;
    const panel = app.querySelector('.pause-note');
    const countdown = app.querySelector('[data-countdown]');
    if (!panel || !countdown) return;
    timer = window.setInterval(() => {
      const ws = db.worksheets.find((w) => w.id === view.worksheetId);
      const student = currentStudent();
      if (!ws || !student) return;
      const remaining = pauseRemaining(studentProgress(student.id, ws.id));
      if (remaining <= 0) {
        render();
        return;
      }
      countdown.textContent = String(remaining);
    }, 1000);
  }

  /* ------------------------------------------------------------------ */
  /* Aktionen                                                            */
  /* ------------------------------------------------------------------ */

  document.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target) return;

    if (target.dataset.nav) {
      const nav = target.dataset.nav;
      if (nav === 'home') {
        go({ name: 'home' });
      } else if (nav === 'teacher') {
        db.session = { role: 'teacher' };
        persist();
        go({ name: 'teacher' });
      } else if (nav === 'student') {
        const student = currentStudent();
        if (student) go({ name: 'studentList' });
        else {
          if (db.session && db.session.role === 'teacher') {
            db.session = null;
            persist();
          }
          go({ name: 'join' });
        }
      }
      return;
    }

    if (target.dataset.action === 'logout') {
      db.session = null;
      persist();
      go({ name: 'home' });
      return;
    }

    if (target.dataset.back) {
      const dest = target.dataset.back;
      if (dest === 'teacher') go({ name: 'teacher' });
      else if (dest === 'student-list') go({ name: 'studentList' });
      else go({ name: 'home' });
      return;
    }

    if (target.dataset.openGroup) {
      go({ name: 'group', groupId: Number(target.dataset.openGroup) });
      return;
    }

    if (target.dataset.deleteGroup) {
      const id = Number(target.dataset.deleteGroup);
      if (!window.confirm('Gruppe und Schülerdaten löschen?')) return;
      db.groups = db.groups.filter((g) => g.id !== id);
      const studentIds = db.students.filter((s) => s.groupId === id).map((s) => s.id);
      db.students = db.students.filter((s) => s.groupId !== id);
      studentIds.forEach((sid) => {
        delete db.answers[sid];
        delete db.progress[sid];
      });
      if (db.session && db.session.role === 'student' && studentIds.includes(db.session.studentId)) {
        db.session = null;
      }
      persist();
      setFlash('Gruppe gelöscht.', '');
      go({ name: 'teacher' });
      return;
    }

    if (target.hasAttribute('data-new-ws')) {
      view = { name: 'worksheetForm', wsId: null, title: '', rows: [{ label: '', solution: '' }], errors: [] };
      render();
      return;
    }

    if (target.dataset.editWs) {
      const ws = db.worksheets.find((w) => w.id === Number(target.dataset.editWs));
      if (!ws) return;
      view = {
        name: 'worksheetForm',
        wsId: ws.id,
        title: ws.title,
        rows: ws.tasks.map((task) => ({ id: task.id, label: task.label, solution: task.solutionRaw })),
        errors: [],
      };
      render();
      return;
    }

    if (target.dataset.deleteWs) {
      const id = Number(target.dataset.deleteWs);
      if (!window.confirm('Arbeitsblatt löschen?')) return;
      db.worksheets = db.worksheets.filter((w) => w.id !== id);
      Object.keys(db.progress).forEach((sid) => {
        if (db.progress[sid]) delete db.progress[sid][id];
      });
      persist();
      setFlash('Arbeitsblatt gelöscht.', '');
      go({ name: 'teacher' });
      return;
    }

    if (target.dataset.addRow !== undefined) {
      if (view.rows.length >= 80) {
        window.alert('Höchstens 80 Aufgaben.');
        return;
      }
      view.rows.push({ label: '', solution: '' });
      render();
      return;
    }

    if (target.dataset.removeRow !== undefined) {
      const index = Number(target.dataset.removeRow);
      if (view.rows.length <= 1) view.rows[0] = { label: '', solution: '' };
      else view.rows.splice(index, 1);
      view.errors = [];
      render();
      return;
    }

    if (target.dataset.openWs) {
      go({ name: 'studentWorksheet', worksheetId: Number(target.dataset.openWs) });
    }
  });

  app.addEventListener('input', (event) => {
    const input = event.target;
    if (view.name === 'worksheetForm') {
      if (input.dataset.wsTitle !== undefined) view.title = input.value;
      else if (input.dataset.row !== undefined) {
        const row = view.rows[Number(input.dataset.row)];
        if (row) row[input.dataset.field] = input.value;
      }
    }
  });

  function saveWorksheet() {
    const title = view.title.trim();
    const rows = view.rows
      .map((row) => ({ id: row.id, label: row.label.trim(), solution: row.solution.trim(), error: '' }))
      .filter((row) => row.label || row.solution);
    const errors = [];
    if (!title) errors.push('Titel fehlt.');
    if (!rows.length) errors.push('Mindestens eine Zeile.');
    const seen = new Set();
    rows.forEach((row, index) => {
      const rowErrors = [];
      if (!row.label) rowErrors.push('Nummer fehlt.');
      else if (row.label.length > 16) rowErrors.push('Nummer zu lang.');
      else if (seen.has(row.label.toLowerCase())) rowErrors.push('Nummer doppelt.');
      else seen.add(row.label.toLowerCase());
      if (!row.solution) rowErrors.push('Lösung fehlt.');
      else {
        try {
          const value = parseNumber(row.solution);
          row.solutionValue = `${value.n}/${value.d}`;
        } catch (error) {
          rowErrors.push(error.message);
        }
      }
      if (rowErrors.length) {
        row.error = rowErrors.join(' ');
        errors.push(`Zeile ${index + 1}: ${row.error}`);
      }
    });
    if (errors.length) {
      view.rows = rows.length ? rows : [{ label: '', solution: '' }];
      view.errors = errors;
      render();
      return;
    }

    if (view.wsId) {
      const ws = db.worksheets.find((w) => w.id === view.wsId);
      if (!ws) return;
      ws.title = title;
      const oldTasks = new Map(ws.tasks.map((task) => [task.id, task]));
      ws.tasks = rows.map((row) => {
        const existing = row.id ? oldTasks.get(row.id) : null;
        return { id: existing ? existing.id : nextId(), label: row.label, solutionRaw: row.solution, solutionValue: row.solutionValue };
      });
    } else {
      db.worksheets.unshift({
        id: nextId(),
        title,
        tasks: rows.map((row) => ({ id: nextId(), label: row.label, solutionRaw: row.solution, solutionValue: row.solutionValue })),
      });
    }
    persist();
    setFlash('Gespeichert.', '');
    go({ name: 'teacher' });
  }

  function joinGroup() {
    const code = document.querySelector('#join-code').value.replace(/\s+/g, '');
    const nickname = document.querySelector('#join-nick').value.trim();
    const pin = document.querySelector('#join-pin').value.trim();
    const errors = [];
    if (!/^\d{6}$/.test(code)) errors.push('Code: 6 Ziffern.');
    if (!/^[A-Za-zÄÖÜäöüß0-9][A-Za-zÄÖÜäöüß0-9 ._-]{1,23}$/.test(nickname)) errors.push('Spitzname: 2–24 Zeichen.');
    if (!/^\d{4}$/.test(pin)) errors.push('PIN: 4 Ziffern.');
    let group = null;
    if (!errors.length) {
      group = db.groups.find((g) => g.code === code);
      if (!group) errors.push('Code unbekannt.');
    }
    if (errors.length) {
      setFlash(errors.join(' '), 'error');
      render();
      return;
    }
    let student = db.students.find((s) => s.groupId === group.id && s.nickname === nickname);
    if (student) {
      if (student.pin !== pin) {
        setFlash('PIN falsch.', 'error');
        render();
        return;
      }
      db.session = { role: 'student', studentId: student.id };
      persist();
      setFlash(`Willkommen zurück, ${student.nickname}!`, '');
      go({ name: 'studentList' });
      return;
    }
    student = { id: nextId(), groupId: group.id, nickname, pin };
    db.students.push(student);
    db.session = { role: 'student', studentId: student.id };
    persist();
    setFlash(`Beigetreten: ${group.name}.`, '');
    go({ name: 'studentList' });
  }

  function wrongLabels(ws, student) {
    const answers = db.answers[student.id] || {};
    const wrong = [];
    ws.tasks.forEach((task) => {
      try {
        const entered = parseNumber(answers[task.id] || '');
        if (!valuesMatch(entered, parseStored(task.solutionValue))) wrong.push(task.label);
      } catch (error) {
        wrong.push(task.label);
      }
    });
    return wrong;
  }

  function submitStudentWorksheet(form, action) {
    const student = currentStudent();
    const ws = db.worksheets.find((w) => w.id === view.worksheetId);
    if (!student || !ws) return;

    db.answers[student.id] = db.answers[student.id] || {};
    form.querySelectorAll('[data-answer]').forEach((input) => {
      db.answers[student.id][Number(input.dataset.answer)] = input.value.trim().slice(0, 64);
    });

    db.progress[student.id] = db.progress[student.id] || {};
    let p = db.progress[student.id][ws.id] || { attempts: 0, wrongAttempts: 0, unlockedAt: null, pausedUntil: null };

    if (action === 'save') {
      db.progress[student.id][ws.id] = p;
      persist();
      setFlash('Ergebnisse gespeichert.', '');
      go({ name: 'studentWorksheet', worksheetId: ws.id });
      return;
    }

    if (p.unlockedAt) {
      setFlash('Schon geöffnet.', '');
      go({ name: 'studentWorksheet', worksheetId: ws.id });
      return;
    }
    const pause = pauseRemaining(p);
    if (pause > 0) {
      setFlash(`Noch ${pause} Sekunden gesperrt.`, 'error');
      go({ name: 'studentWorksheet', worksheetId: ws.id });
      return;
    }
    const code = document.querySelector('#code').value.trim();
    if (!code) {
      persist();
      setFlash('Code eingeben.', 'error');
      go({ name: 'studentWorksheet', worksheetId: ws.id });
      return;
    }
    let entered;
    try {
      entered = parseNumber(code);
    } catch (error) {
      persist();
      setFlash(`Code nicht lesbar. ${error.message}`, 'error');
      go({ name: 'studentWorksheet', worksheetId: ws.id });
      return;
    }

    const expected = sumValues(ws.tasks.map((task) => parseStored(task.solutionValue)));
    p.attempts += 1;
    if (valuesMatch(entered, expected)) {
      p.unlockedAt = Date.now();
      p.pausedUntil = null;
      db.progress[student.id][ws.id] = p;
      persist();
      setFlash('Schloss geöffnet!', '');
      go({ name: 'studentWorksheet', worksheetId: ws.id });
      return;
    }

    p.wrongAttempts += 1;
    const lines = [];
    if (p.wrongAttempts >= PAUSE_AFTER) {
      p.pausedUntil = Date.now() + PAUSE_SECONDS * 1000;
      lines.push({ text: `Falscher Code. ${PAUSE_SECONDS} Sekunden Pause.`, kind: 'error' });
    } else {
      p.pausedUntil = null;
      lines.push({ text: 'Falscher Code.', kind: 'error' });
    }
    if (p.wrongAttempts >= HINT_AFTER) {
      const wrong = wrongLabels(ws, student);
      if (wrong.length) {
        lines.push({ text: `Prüfe: ${wrong.map((label) => `Aufgabe ${label}`).join(', ')}.`, kind: 'warn' });
      } else {
        lines.push({ text: 'Ergebnisse passen. Prüfe die Summe.', kind: 'warn' });
      }
    }
    db.progress[student.id][ws.id] = p;
    persist();
    setFlashes(...lines);
    go({ name: 'studentWorksheet', worksheetId: ws.id });
  }

  app.addEventListener('submit', (event) => {
    const form = event.target;
    event.preventDefault();
    if (form.dataset.form === 'group') {
      const input = form.querySelector('#group-name');
      const name = input.value.trim();
      if (!name) {
        setFlash('Name fehlt.', 'error');
        render();
        return;
      }
      db.groups.unshift({ id: nextId(), name, code: newGroupCode() });
      persist();
      setFlash('Gruppe erstellt.', '');
      go({ name: 'teacher' });
      return;
    }
    if (form.dataset.form === 'worksheet') {
      saveWorksheet();
      return;
    }
    if (form.dataset.form === 'join') {
      joinGroup();
      return;
    }
    if (form.dataset.form === 'student') {
      const submitter = event.submitter;
      submitStudentWorksheet(form, submitter && submitter.dataset.action === 'unlock' ? 'unlock' : 'save');
    }
  });

  if (currentStudent()) view = { name: 'studentList' };
  render();
})();
