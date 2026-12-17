# Mathe Helfer

Mathe Helfer ist ein einfacher Mathe-Helfer für den Browser. Schülerinnen und Schüler geben eine
Aufgabe ein und bekommen die Lösung mit einem schrittweisen Rechenweg auf Deutsch. Die App besteht
aus reinem JavaScript, läuft vollständig im Browser und braucht keine Anmeldung, keine externen
APIs und keine API-Keys. Sie liegt im Ordner `rechenhelfer/` dieses Repositories.

![Übersicht von Mathe Helfer](docs/screenshots/uebersicht.png)

## Funktionen

### Gleichungen

- Lineare Gleichungen wie `2x + 5 = 13`, auch mit Klammern, Brüchen und `x` auf beiden Seiten.
- Quadratische Gleichungen wie `x^2 - 5x + 6 = 0` mit der Mitternachtsformel. Reine quadratische
  Gleichungen wie `x^2 = 16` werden über das Wurzelziehen gelöst.
- Sonderfälle: keine Lösung, unendlich viele Lösungen, doppelte Lösung und irrationale Lösungen.
- Jeder Schritt wird auf Deutsch erklärt, zum Beispiel „Auf beiden Seiten 5 abziehen.“

### Brüche

- Zwei Brüche addieren, subtrahieren, multiplizieren oder dividieren.
- Einen Bruch vollständig kürzen (mit dem größten gemeinsamen Teiler).
- Einen Bruch in eine Dezimalzahl umwandeln.
- Der Rechenweg zeigt Hauptnenner, Kürzen und den Dezimalwert.

### Prozentrechnung

- Prozentwert `W`, Grundwert `G` oder Prozentsatz `p` berechnen.
- Der Rechenweg zeigt Formel, eingesetzte Werte und Ergebnis.

### Offline und ohne Konto

- Keine externen Dienste, keine API-Keys, keine Kosten und kein Login.
- Alle Berechnungen bleiben auf dem Gerät.
- Die Schriften Atkinson Hyperlegible Next und STIX Two Text werden lokal mitgeliefert.

## Screenshots

| Gleichungen | Brüche |
| --- | --- |
| ![Quadratische Gleichung mit Rechenweg](docs/screenshots/gleichungen.png) | ![Brüche addieren mit Rechenweg](docs/screenshots/brueche.png) |

![Prozentwert berechnen mit Rechenweg](docs/screenshots/prozent.png)

<img src="docs/screenshots/mobil.png" alt="Mobile Ansicht mit gelöster quadratischer Gleichung" width="320">

## Start

Voraussetzung: Node.js 22.12 oder neuer und npm (getestet mit Node 24). Alle Befehle werden im
Ordner `rechenhelfer/` ausgeführt:

```bash
cd rechenhelfer
npm install
npm run dev
```

Danach die angezeigte Adresse im Browser öffnen, normalerweise
[http://localhost:5173](http://localhost:5173).

### Tests

```bash
npm test
```

Startet Vitest und prüft die Rechenlogik für Gleichungen, Brüche und Prozentrechnung.

### Produktions-Build (optional)

```bash
npm run build
npm run preview
```

Der fertige Build liegt in `dist/` und enthält Skript, Styles und Schriften lokal. Nach dem Laden
ist keine Internetverbindung nötig.

## Eingabehilfen

- Variable: `x` (auch `X`).
- Rechenzeichen: `+`, `-` oder `−`, `*` oder `·`, `:` oder `/`, `^`.
- Dezimalzahlen mit Komma oder Punkt, zum Beispiel `2,5` oder `2.5`.
- `x^2` und `x²` werden beide verstanden.
- Klammern, zum Beispiel `3(x - 1) = 2x + 4`.
- In der Bruchrechnung sind Zähler und Nenner ganze Zahlen; der Nenner darf nicht `0` sein.
- In der Prozentrechnung werden Dezimalzahlen mit Komma oder Punkt eingegeben, beim Prozentsatz
  ist ein `%`-Zeichen optional.

## Grenzen der ersten Version

- Gleichungen werden nur mit der Variablen `x` gelöst.
- Terme mit `x` im Nenner und Terme mit einem Grad größer als 2 werden nicht unterstützt.
- Quadratische Gleichungen werden nur in den reellen Zahlen gelöst; komplexe Zahlen gibt es nicht.
- Nicht periodische Dezimalwerte werden auf 6 Nachkommastellen gerundet.

## Projektaufbau

```text
src/
  main.js            Oberfläche, Tabs und Ereignisse
  styles.css         Gestaltung und responsive Ansicht
  lib/
    fraction.js      exakte Bruchrechnung mit BigInt
    format.js        deutsche Zahlen- und Bruchausgabe
    equations.js     Parser und Gleichungslöser
    fractions.js     Bruchrechner mit Rechenweg
    percent.js       Prozentrechnung mit Rechenweg
    errors.js        Fehlermeldungen für ungültige Eingaben
tests/               Vitest-Tests für die Rechenlogik
docs/screenshots/    Screenshots für diese README
```

Die App nutzt Vite als Entwicklungsserver und Build-Werkzeug, Vitest für die Tests und sonst keine
weiteren Bibliotheken außer den beiden lokal eingebundenen Schriftpaketen.
