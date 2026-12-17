# Mathe-Projekte

In diesem Repository liegen zwei Mathe-Projekte für den Unterricht. Die Auswahlseite im
Repo-Root ([index.html](index.html)) führt zu beiden Projekten.

**Online auf GitHub Pages:** [Auswahlseite öffnen](https://donnerkrawall.github.io/mathe-helfer/)

![Auswahlseite mit den zwei Projekten](docs/auswahl.png)

## Die zwei Projekte

### Mathe Helfer – `rechenhelfer/`

Mathe Helfer ist ein schneller Rechenhelfer für den Browser. Schülerinnen und Schüler geben eine
Aufgabe ein und bekommen die Lösung mit einem schrittweisen Rechenweg auf Deutsch. Die App läuft
komplett im Browser, ohne Login, ohne externe APIs und ohne API-Keys.

- **Inhalte:** Gleichungen (linear und quadratisch), Brüche (rechnen, kürzen, in Dezimalzahl
  umwandeln) und Prozentrechnung (Prozentwert, Grundwert, Prozentsatz).
- **Technik:** Vite, reines JavaScript, Vitest. Schriften werden lokal mitgeliefert.
- **Online:** [Mathe Helfer auf GitHub Pages](https://donnerkrawall.github.io/mathe-helfer/rechenhelfer/)
- **Mehr:** [rechenhelfer/README.md](rechenhelfer/README.md)

Start (aus dem Repo-Root):

```bash
cd rechenhelfer
npm install
npm run dev
```

Danach die angezeigte Adresse öffnen, normalerweise
[http://localhost:5173](http://localhost:5173). Tests und Build:

```bash
npm test
npm run build
```

Voraussetzung: Node.js 22.12 oder neuer und npm (getestet mit Node 24).

### Klassenschloss – `klassenschloss/`

Arbeitsblätter als Schloss. Lehrkraft legt Gruppen und Blätter an. Schüler tragen Ergebnisse ein,
addieren selbst und öffnen mit der Summe das Schloss.

- **Rollen:** Lehrkraft und Schüler (Gruppencode, Spitzname, PIN).
- **Regeln:** exakte Prüfung (Toleranz 0,01), Hinweis ab 2 Fehlversuchen, 60 s Pause ab 5.
- **KI-Tipps:** optional über DeepSeek (`DEEPSEEK_API_KEY` in der `.env`).
- **Technik:** Python, Flask, SQLite, pytest.
- **Online:** [Testversion auf GitHub Pages](https://donnerkrawall.github.io/mathe-helfer/klassenschloss/)
  (läuft nur im Browser, Daten bleiben lokal). Die volle App braucht einen Python-Server; siehe
  [klassenschloss/README.md](klassenschloss/README.md).

![Klassenschloss: geöffnetes Schloss mit Aufgaben](docs/klassenschloss.png)

Start auf Mac/Linux (aus dem Repo-Root):

```bash
cd klassenschloss
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# .env bearbeiten: LEHRER_EINLADUNGSCODE und SECRET_KEY eintragen
python app.py
```

Start auf Windows (PowerShell, aus dem Repo-Root):

```powershell
cd klassenschloss
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
# .env bearbeiten: LEHRER_EINLADUNGSCODE und SECRET_KEY eintragen
python app.py
```

Danach [http://localhost:5000](http://localhost:5000) im Browser öffnen. Tests:

```bash
python -m pytest
```

## Ordnerstruktur

```text
index.html                      Auswahlseite für beide Projekte (statisch, mobil optimiert)
assets/                         Gestaltung und lokale Schriften der Auswahlseite
docs/                           Screenshots für diese README
pages/klassenschloss/           Klassenschloss-Testversion für GitHub Pages (nur Browser)
.github/workflows/pages.yml     Baut und veröffentlicht Auswahlseite, Mathe Helfer und Testversion
rechenhelfer/                   Projekt 1: Mathe Helfer (Vite, JavaScript, Vitest)
  index.html
  src/
  tests/
  docs/screenshots/
  public/
  README.md
klassenschloss/                 Projekt 2: Klassenschloss (Flask, SQLite, pytest)
  app.py                        Routen, Anmeldung, CSRF, Schloss-Logik
  db.py                         SQLite-Tabellen und Verbindung
  logic.py                      Zahlen und Brüche exakt lesen und vergleichen
  tipps.py                      DeepSeek-Aufruf und Foto-Prüfung (nur im Speicher)
  templates/                    HTML-Seiten mit Jinja2
  static/                       CSS, JavaScript, Schriften, Favicon
  tests/                        pytest-Tests ohne API-Schlüssel
  requirements.txt
  .env.example
  README.md
```

## Auswahlseite lokal ansehen

Die Auswahlseite ist statisch und braucht keinen Build. Vom Repo-Root aus:

```bash
python3 -m http.server 8000
```

Danach [http://localhost:8000/](http://localhost:8000/) öffnen. Der Link zu Mathe Helfer zeigt auf
den Ordner `rechenhelfer/`; für die volle App den Entwicklungsserver in `rechenhelfer/` starten
(siehe oben) oder die GitHub-Pages-Adresse nutzen. Klassenschloss läuft separat als Flask-App
(siehe `klassenschloss/README.md`).

## GitHub Pages

Der Workflow `.github/workflows/pages.yml` testet und baut Mathe Helfer und veröffentlicht danach
die Auswahlseite unter `/`, Mathe Helfer unter `/rechenhelfer/` und eine Hinweisseite unter
`/klassenschloss/`. Mathe Helfer nutzt `base: './'`, damit alle Dateien mit relativen Pfaden
geladen werden. Klassenschloss kann auf GitHub Pages nicht laufen, weil dort kein Python-Server
und keine Datenbank zur Verfügung stehen.

## Tests

| Projekt | Befehl | Umfang |
| --- | --- | --- |
| Mathe Helfer | `cd rechenhelfer && npm test` | 90 Tests für Gleichungen, Brüche und Prozentrechnung |
| Klassenschloss | `cd klassenschloss && python -m pytest` | 81 Tests für Rechenlogik, Routen, Sicherheit, Schloss-Regeln und gemockte KI-Tipps |

Die Tests von Klassenschloss brauchen weder einen API-Schlüssel noch Internet.
