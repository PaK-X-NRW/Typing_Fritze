# Typing Fritze

Ein **local-first Tipptrainer für eigene Texte** auf deutschem QWERTZ-Layout.
Rein clientseitig, ohne Backend, lauffähig als statische Seite auf GitHub Pages.

---

## Projektziel

Diese App ist eine **Ergänzung zu TypingClub**, kein Ersatz. Das grundlegende
Tippenlernen passiert dort. Typing Fritze setzt an der Stelle an, an der die
vorgefertigten Übungen nicht mehr weiterhelfen:

> Eigene Texte importieren, daraus brauchbare Tippübungen erzeugen und den
> Fortschritt daran messen.

Was die App bewusst **nicht** ist:

- kein vollständiges Lernsystem mit Didaktik-Modell
- keine adaptive Wiederholung, keine KI-Empfehlungen, keine Lernpfade
- keine Gamification
- kein Editor für Lektionen

## Datenschutzprinzipien

Das ist keine Absichtserklärung, sondern eine Eigenschaft der Architektur:

- **Kein Server.** Es gibt keinen Backend-Code, an den etwas gesendet werden könnte.
- **Kein Netzwerkverkehr zur Laufzeit.** Die App lädt keine Schriftarten, keine
  Skripte, keine Analytics von Dritten. Alle Dateien liegen im Repository.
- **Keine Telemetrie, keine Tracker, keine Cloud-Synchronisation.**
- **Importierte Texte bleiben im Browser.** Sie landen in IndexedDB, nicht im
  Repository. Sie verlassen das Gerät nur, wenn du selbst eine Exportdatei
  weitergibst.
- **Jede Datenbewegung braucht eine ausdrückliche Aktion.** Kein automatischer
  Abgleich, keine Hintergrundsicherung.

Ein Blick ins Netzwerk-Panel der Entwicklerwerkzeuge bestätigt das: nach dem
Laden der App entsteht kein weiterer Verkehr.

---

## Schnellstart

```bash
git clone <dieses-repo>
cd Typing_Fritze
npm start            # startet http://localhost:8080
```

`npm start` braucht nur Node ≥ 18 und installiert **nichts** — der Dev-Server
sind 60 Zeilen in `tools/serve.mjs`. Ein Server ist trotzdem nötig, weil
ES-Module und Service Worker über `file://` nicht funktionieren.

```bash
npm test             # 168 Tests der Kernlogik, ohne Abhängigkeiten
npm run icons        # erzeugt die PWA-Symbole neu (nur bei Designänderung)
```

Ausprobieren: unter **Text importieren** liegt ein Textfeld zum Einfügen, oder
du ziehst eine der Dateien aus [`examples/`](examples/) hinein.

---

## Architekturüberblick

### Leitentscheidungen

| Entscheidung | Begründung |
|---|---|
| **Kein Build-Schritt** | Native ES-Module laufen in allen Zielbrowsern. Ein Bundler brächte Konfiguration, Abhängigkeiten und eine Fehlerquelle, ohne dass diese App etwas davon hätte. Was im Repository liegt, ist exakt das, was der Browser lädt. |
| **Vanilla JS, kein Framework** | Der Umfang rechtfertigt kein Framework. `src/ui/dom.js` sind 100 Zeilen und reichen für acht Ansichten. |
| **Hash-Routing** (`#/uebungen`) | GitHub Pages kann keine Server-Rewrites. Ein History-API-Router lieferte bei jedem Neuladen einer Unterseite einen 404. |
| **Durchgängig relative Pfade** | Projektseiten liegen unter `https://<user>.github.io/<repo>/`. Absolute Pfade (`/src/...`) wären dort kaputt. |
| **IndexedDB, kein localStorage** | localStorage ist synchron, auf ~5 MB begrenzt und speichert nur Strings. Importierte Texte und Sitzungsverläufe sprengen das. |
| **Eingabe über `beforeinput`** | Tote Tasten des QWERTZ-Layouts (`´`, `` ` ``, `^`) liefern bei `keydown` nur `key === 'Dead'`. Erst die Komposition ergibt `é`. Siehe [Eingabeerfassung](#eingabeerfassung). |
| **Zwei Versionsnummern** | `DB_VERSION` beschreibt die IndexedDB-Struktur, `MODEL_VERSION` die Form der Dokumente und damit das Exportformat. Beide ändern sich unabhängig voneinander. |

### Schichten

Die Abhängigkeiten zeigen strikt nach unten. `core/` und `content/` sind rein
und laufen deshalb unter Node im Test — ohne DOM, ohne Datenbank, ohne Mocks.

```
src/ui/         Ansichten, Router, Zustand, DOM-Hilfen      (kennt alles darunter)
   ↓
src/data/       Repositories, Schema, IndexedDB, Export     (kennt core + content)
   ↓
src/content/    Markdown-/JSON-Import, Übungsgenerator      (kennt core)
   ↓
src/core/       Typing Engine, Metriken, QWERTZ, Text       (kennt nichts)
```

### Verzeichnisse

```
index.html                 App-Shell (statisches Grundgerüst)
manifest.webmanifest       PWA-Manifest
service-worker.js          Offline-Cache der App-Shell
styles/                    base · layout · components · typing
assets/icons/              SVG + erzeugte PNG-Symbole
examples/                  Beispieldateien zum Ausprobieren
docs/                      Architektur, Datenmodell, Exportformat
tools/                     Dev-Server, Symbolerzeugung (nur Entwicklung)
tests/                     Node-Tests der Kernlogik
src/
  core/
    typing-engine.js       Zustandsmaschine des Tippens, ohne DOM
    metrics.js             WPM, Netto-WPM, Accuracy
    keyboard-de.js         QWERTZ T1: Hand, Finger, Reihe, Shift/AltGr/Tote Tasten
    text.js                Normalisierung, Satz-/Wort-/Abschnittstrennung
    weakness.js            Schwächenanalyse aus Anschlagsprotokollen
    ids.js                 stabile IDs
  content/
    markdown.js            Markdown → internes Normalformat
    json-import.js         JSON (mehrere Gestalten) → dasselbe Normalformat
    generator.js           Normalformat → Übungen, fünf Modi
    segments.js            verschiebbare Abschnittsgrenzen
  data/
    schema.js              Datenmodell, Fabriken, Normalisierung
    db.js                  IndexedDB-Hülle mit Migrationen
    repositories.js        fachliche Datenzugriffe
    transfer.js            Export/Import von Nutzerdaten
  ui/
    app.js                 Einstieg, Routen
    router.js store.js     Hash-Router, Anwendungszustand
    input-capture.js       Browsereingabe → Engine
    chunk-fields.js        Laengenfelder mit Kopplung (Import + Einstellungen)
    views/                 acht Ansichten
```

Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## Die Typing Engine

`src/core/typing-engine.js` ist eine Zustandsmaschine ohne jeden DOM-Bezug. Die
UI übersetzt Browsereingaben in `insert()` / `backspace()` und liest danach
`getState()`. Dadurch ist die vollständige Tipplogik unter Node testbar.

**Kennzahlen** (auch in der App erklärt):

| Kennzahl | Definition |
|---|---|
| Ein Wort | konventionell 5 Anschläge inklusive Leerzeichen |
| Brutto-WPM | `(getippte Zeichen / 5) / Minuten` |
| Netto-WPM | `Brutto-WPM − (unkorrigierte Fehler / Minuten)`, nie negativ |
| Accuracy | `korrekte Anschläge / alle Anschläge` |

Der Unterschied ist bewusst: Die **Accuracy zählt einen Fehler auch dann, wenn
er per Backspace korrigiert wurde** — er ist ja passiert. Die **Netto-WPM
bestrafen nur, was stehen geblieben ist**. Wer sauber korrigiert, verliert
Genauigkeit, aber keine Netto-Geschwindigkeit.

**Zeichenstatus** in der Anzeige: `pending` · `correct` · `incorrect` ·
`corrected` (war falsch, wurde ausgebessert), dazu die Cursorposition.
Optional wird zusätzlich wortweise verglichen: das aktuelle Wort wird
hervorgehoben, ein Wort mit Fehler bleibt markiert.

**Modi** (pro Profil einstellbar):
- *Bei Fehlern anhalten* — der Cursor bleibt stehen, bis das richtige Zeichen
  kommt. Der Fehler wird trotzdem protokolliert.
- *Backspace erlauben* — abschaltbar für einen Prüfungsmodus.

Unterhalb von 400 ms Tippdauer wird keine Geschwindigkeit ausgewiesen; die
ersten Anschläge liegen sonst so dicht beieinander, dass die Anzeige kurz
vierstellige Werte zeigt.

### Eingabeerfassung

Ein unsichtbares `<textarea>` fängt die Eingabe, `beforeinput` wertet sie aus.
Warum nicht `keydown`:

- Tote Tasten liefern bei `keydown` nur `key === 'Dead'`. `´` + `e` ergibt erst
  über die Komposition ein `é`. `beforeinput` bzw. `compositionend` liefern das
  fertige Zeichen.
- `insertCompositionText` ist **nicht abbrechbar** — solche Eingaben werden
  deshalb über `compositionend` verarbeitet und das Feld danach geleert.
- Safari und Chromium melden Modifikatoren bei `keydown` unterschiedlich.
- Ein echtes Textfeld bringt Fokusverwaltung und Barrierefreiheit mit.

Autokorrektur, Autovervollständigung und Rechtschreibprüfung sind abgeschaltet,
sonst korrigiert Safari die Eingabe hinter dem Rücken der App. Einfügen und
Kopieren sind im Tippbereich gesperrt. Für Umgebungen ohne `beforeinput` gibt
es einen `keydown`-Rückfall.

---

## Autorenmodus: eigene Texte zu Übungen

**Import** aus Markdown (`.md`), JSON (`.json`) oder einfachem Text (`.txt`) —
per Dateiauswahl, Ziehen-und-Ablegen oder direktem Einfügen in ein Textfeld.

Beide Importer überführen in **dasselbe interne Normalformat**:

```json
{
  "title": "Der Wald im Herbst",
  "blocks": [
    { "type": "heading", "level": 1, "text": "Der Wald im Herbst" },
    { "type": "paragraph", "text": "Im Herbst färben sich die Blätter." },
    { "type": "listItem", "text": "Buchen verlieren ihr Laub." }
  ]
}
```

Der Markdown-Import ist kein CommonMark-Parser und erzeugt kein HTML. Er
gewinnt sauberen Fließtext: Formatierungszeichen verschwinden, Links behalten
ihren Text, Bilder fallen weg, Codeblöcke sind abwählbar, Frontmatter liefert
den Titel. Der JSON-Import akzeptiert mehrere gängige Gestalten
(`{title, text}`, `{sections: [...]}`, Liste von Strings, Liste von Objekten,
ein `markdown`-Feld) — eigene Textsammlungen sehen selten so aus, wie eine App
sie gern hätte.

**Fünf Übungsmodi**, alle deterministisch (gleiche Quelle + gleiche Optionen =
gleiche Übungen):

| Modus | Ergebnis |
|---|---|
| Volltext-Abschnitte | der Originaltext in Abschnitten, bevorzugt an Satzgrenzen geschnitten |
| Kurzabschnitte | kurze Häppchen für schnelle Wiederholungen |
| Wortdrill | die häufigsten Wörter des Texts, gruppenweise wiederholt |
| Zeichendrill | Wörter rund um die häufigsten Zeichen des Texts |
| Sonderzeichen | Stellen mit Satz- und Sonderzeichen, gezielt herausgezogen |

### Zuschnitt der Abschnitte

Für die beiden Abschnittsmodi lässt sich steuern, **wo** geschnitten wird:

| Einstellung | Verhalten |
|---|---|
| *Harte Zeichengrenze* (Vorgabe) | Kein Abschnitt wird länger als angegeben. Geschnitten wird an Satzgrenzen, wenn möglich, sonst zwischen zwei Wörtern — dabei kann ein Satz auseinandergerissen werden. |
| *Erst am Satzende beenden* | Jeder Abschnitt endet nach einem `.`, `!` oder `?`. Die Zeichenzahl ist dann nur ein **Richtwert**: der Abschnitt läuft bis zum nächsten Satzende weiter. Ein Satz wird nie zerschnitten; erst ab 400 Zeichen ohne jedes Satzzeichen greift doch die Wortgrenze. |

Die Voreinstellung liegt unter *Einstellungen*, für jede Quelle ist sie im
Importbereich einzeln änderbar.

### Beide Längen gekoppelt

Volltext-Abschnitt und Kurzabschnitt messen dasselbe — wie lang eine Übung sein
soll — nur in zwei Größen. Wer den einen ändert, meint meist auch den anderen.
Deshalb sind sie standardmäßig über ein **Verhältnis** gekoppelt:

```
Volltext  600  ·  Kurz  207  ·  Verhältnis 2,9
        ↑ geändert    ↑ zieht nach
```

- Änderst du den **Volltext**, folgt der Kurzabschnitt.
- Änderst du den **Kurzabschnitt**, folgt der Volltext.
- Änderst du das **Verhältnis**, bleibt der Volltext der Anker.
- Über *Beide Längen gekoppelt halten* lässt sich das abschalten; dann sind
  beide Werte wieder unabhängig und das Verhältnisfeld verschwindet.

Angezeigt wird immer das **tatsächlich erreichte** Verhältnis, nicht das
gewünschte. Stößt ein Wert an seine Grenze (ein Kurzabschnitt fällt nicht unter
20 Zeichen), passt sich die angezeigte Zahl an, statt eine Angabe zu behaupten,
die sich mit den Zahlen daneben nicht nachrechnen lässt. Beim Wiedereinschalten
der Kopplung werden die Werte einmalig auf das bestehende Verhältnis
ausgerichtet.

Die Kopplung gilt an beiden Stellen, an denen die Längen vorkommen — in den
*Einstellungen* als Voreinstellung und im *Importbereich* je Quelle. Beide
nutzen dasselbe Bauteil.

### Die Struktur des Dokuments zählt mit

Der Zuschnitt arbeitet nicht auf einem Textklumpen, sondern auf der
Blockstruktur der Quelle. **Überschriften, Absätze und Listenpunkte sind
Grenzen**, genau wie Satzzeichen:

- **Ein Blockende ist ein gültiges Abschnittsende.** Eine Überschrift hat keinen
  Punkt, beendet aber trotzdem einen Gedanken. Ohne diese Regel könnte im
  Satzende-Modus kein Abschnitt an einer Überschrift enden.
- **Vor einer Überschrift bricht der Abschnitt um.** Sonst klebt eine
  Zwischenüberschrift am Ende des vorigen Absatzes — `… hört die Vögel. Was sich
  verändert Buchen und Eichen …` liest sich nicht.
- **Die Überschrift bleibt mit dem folgenden Text zusammen**, wächst also nach
  hinten. Sie wird nie zu einer Übung aus achtzehn Zeichen.
- **Aufeinanderfolgende Überschriften bleiben beieinander**, damit aus „Titel"
  keine Fünf-Zeichen-Übung wird.

Auch der Sprung *Satz ▶* im Schnitt-Editor erkennt Blockgrenzen — er landet auf
einer Überschrift genauso wie auf einem Punkt.

### Bei Leerzeilen trennen

Standardmäßig füllt der Zuschnitt die Abschnitte bis zur Zeichengrenze auf und
nimmt dafür auch mehrere Absätze zusammen. Mit **Bei Leerzeilen trennen** wird
stattdessen jeder Absatz ein eigener Abschnitt:

```
ohne:  "Fragen an die Försterei? E-Mail: … „Der Wald ist kein Ort, den man betritt. …"
mit:   "Fragen an die Försterei? E-Mail: …"
       "„Der Wald ist kein Ort, den man betritt. …"
```

- **Kurze Absätze bleiben kurz.** Ein Absatz aus drei Wörtern wird eine Übung
  aus drei Wörtern — das ist der Zweck der Option, und der Längenausgleich rührt
  diese Grenzen nicht an.
- **Lange Absätze werden weiter geteilt**, nach Zeichengrenze und Satzende-Regel
  wie sonst auch.
- **Listenpunkte ohne Leerzeile dazwischen bleiben beieinander** — eine Liste
  zerfällt also nicht in lauter Einzeiler.
- **Überschriften bleiben beim folgenden Text**, auch wenn eine Leerzeile
  dazwischen steht.

Grundlage ist ein `blankBefore` je Block, das der Markdown-Importer aus dem
Quelltext mitnimmt. JSON-Quellen und ältere gespeicherte Dokumente kennen das
Feld nicht; dort wird es aus dem Blocktyp abgeleitet (Listenpunkte
zusammenhängend, alles andere getrennt).

Die drei Zuschnitt-Optionen lassen sich frei kombinieren — *Leerzeilen* bestimmt,
**wo neu begonnen** wird, *Satzende* und die Zeichengrenze bestimmen, **wie
lange Absätze unterteilt** werden.

### Abschnittsgrenzen von Hand verschieben

Der automatische Zuschnitt trifft nicht immer die Stelle, die man haben will.
In der Vorschau lässt sich deshalb **jede einzelne Grenze bewegen**:

- Ende eines Abschnitts **ein Wort** früher oder später
- Ende **zum vorigen oder nächsten Satzende** springen
- Abschnitt **teilen** (bevorzugt an einer Satzgrenze, sonst in der Wortmitte)
- Abschnitt mit dem folgenden **vereinen**

Der jeweilige Nachbar passt sich mit an. Konstruktionsbedingt kann dabei kein
Text verloren gehen oder doppelt auftauchen: Der Text wird einmal in Wörter
zerlegt, und ein Schnitt ist nur noch ein Index in dieser Liste — die Abschnitte
sind immer eine lückenlose Zerlegung derselben Wortfolge. Ein Abschnitt kann
auch nie leer werden; Schritte, die das täten, sind ausgegraut.

Angepasste Lektionen sind als solche gekennzeichnet (`generator.adjusted`) und
tragen den Hinweis in ihrer Beschreibung. Wer die Zuschnitt-Optionen nachträglich
ändert, verwirft damit die manuellen Anpassungen — die App sagt das dazu.

Alle Übungstexte sind **einzeilig** (Whitespace zusammengefasst). Das erspart
der Engine die Sonderbehandlung von Enter und macht den Zeilenumbruch zur
reinen Layoutfrage. Typografische Zeichen (`„ “ – …`) werden auf tippbare
Entsprechungen normalisiert; Umlaute und ß bleiben selbstverständlich erhalten.

Der Rohtext einer Quelle bleibt gespeichert — aus derselben Quelle lassen sich
später weitere Lektionen erzeugen, ohne die Datei erneut zu brauchen.

---

## Lokale Profile

Mehrere Personen können dasselbe Gerät nutzen. Jedes Profil hat eigene Texte,
Übungen, Sitzungen und Schwächendaten. Umschaltbar oben rechts.

Pro Profil einstellbar: *bei Fehlern anhalten*, *Backspace erlauben*,
*Wortvergleich anzeigen*. Diese Werte überschreiben die allgemeinen
Voreinstellungen.

## Fortschrittsmodell

Pro Profil und Übung wird fortgeschrieben: Versuche, vollständige Durchläufe,
Bestwerte (WPM, Netto-WPM, Accuracy), letzte Werte, Gesamtzeit und ein
gedeckelter Verlauf der letzten 60 Durchläufe.

**Bestwerte entstehen nur aus vollständig getippten Durchläufen** — sonst wäre
ein schneller Abbruch nach drei Zeichen der neue Rekord.

Das **Schwächenprofil** verdichtet die Anschlagsprotokolle aller Sitzungen zu
Fehlerquoten nach **Taste** (inklusive des häufigsten Fehlgriffs, z. B. „n statt
m"), **Hand**, **Finger**, **Reihe**, **Bigramm** und **Sonderzeichen**. Die
Auswertung bewertet nicht und empfiehlt nichts — sie sagt nur, wo es hakt.
Angezeigt werden nur Einträge mit genug Datenpunkten.

Das **vollständige Anschlagsprotokoll wird nicht gespeichert**: es wächst linear
mit der Tippmenge, und Safari räumt großzügige Kontingente gern wieder ab.
Gespeichert wird die daraus abgeleitete Verdichtung plus höchstens 50
Fehlerbeispiele je Sitzung.

---

## Lokale Datenhaltung

Alles liegt in **IndexedDB** unter dem Namen `typing-fritze`. Acht Object
Stores, sauber getrennt nach Rohdaten, erzeugten Übungen und Nutzungsdaten:

| Store | Inhalt | Kategorie |
|---|---|---|
| `profiles` | Benutzerprofile | Stammdaten |
| `settings` | App-Einstellungen | Stammdaten |
| `sources` | importierte Texte + Normalformat | **Rohdaten** |
| `lessons` | Lektionen (Quelle + Modus + Optionen) | **erzeugt** |
| `exercises` | einzelne Übungstexte | **erzeugt** |
| `sessions` | einzelne Tippsitzungen | **Nutzung** |
| `progress` | Fortschritt je Profil und Übung | **Nutzung** |
| `weakness` | Schwächenprofil je Profil | **Nutzung** |

**Migrationsstrategie:** `DB_VERSION` in `src/data/db.js` beschreibt die
Struktur. Migrationen sind nach Zielversion abgelegt und laufen schrittweise —
beim Sprung von 1 auf 4 laufen 2, 3 und 4 nacheinander, jede kennt nur ihren
eigenen Übergang. Parallel dazu hat jedes Dokument eine `modelVersion`; für
Exportdateien älterer App-Versionen gibt es in `src/data/transfer.js` eine
eigene Migrationskette.

Vollständige Beschreibung: [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md).

## Import/Export-Konzept

Der Bereich **Daten** sichert Profile und Fortschritt als JSON und liest solche
Dateien wieder ein — damit der Fortschritt beim Gerätewechsel nicht verloren
geht.

Beim Export wählbar: welche Profile, ob importierte Texte, ob Sitzungsverlauf,
ob App-Einstellungen. Beim Import wird die Datei **erst analysiert und angezeigt**
(Anzahl je Bereich, Warnungen); geschrieben wird erst nach Bestätigung.

Zwei Modi:

- **Als zusätzliche Profile anlegen** (Voreinstellung) — alle Kennungen werden
  neu vergeben, Querverweise bleiben untereinander stimmig, Namenskonflikte
  werden entschärft (`Anna` → `Anna (2)`). Vorhandene Daten bleiben unangetastet.
- **Wiederherstellen** — behält die ursprünglichen Kennungen und ersetzt
  gleichnamige Datensätze. Für die Wiederherstellung desselben Bestands.

Der Import ist bewusst nachsichtig: fehlende Felder werden ergänzt, kaputte
Datensätze übersprungen und gemeldet, ältere Modellversionen migriert, eine
neuere Modellversion wird mit Warnung trotzdem versucht. Ein unvollständiger
Export soll nie den ganzen Vorgang scheitern lassen.

Format dokumentiert in [`docs/EXPORT-FORMAT.md`](docs/EXPORT-FORMAT.md).

---

## Browser-Support

Ziel sind **Chromium und Safari gleichermaßen**. Keine Chromium-only-Bausteine,
insbesondere **keine File System Access API** — sie fehlt in Safari vollständig.
Dateien laufen über `<input type="file">` und einen Download-Link.

| Funktion | Chromium | Safari | Verhalten ohne Unterstützung |
|---|---|---|---|
| IndexedDB | ✅ | ✅ | Klare Fehlerseite; die App startet, speichert aber nicht |
| Service Worker | ✅ | ✅ | App läuft normal, nur nicht offline |
| `beforeinput` | ✅ | ✅ | `keydown`-Rückfall |
| `<dialog>` | ✅ | ✅ ab 15.4 | eigenes Overlay als Rückfall |
| `File.text()` | ✅ | ab 14 | `FileReader` wird generell verwendet |
| `crypto.randomUUID` | ✅ | ab 15.4 | Rückfall über `getRandomValues` |
| `navigator.storage.persist()` | ✅ | ignoriert | Hinweis in der App, Export empfohlen |
| `Intl.RelativeTimeFormat` | ✅ | ✅ | Datum statt „vor 3 Tagen" |

### Was du über die Haltbarkeit lokaler Daten wissen solltest

- **Safari löscht Website-Daten nach sieben Tagen ohne Besuch** (ITP). Wird die
  App zum Home-Bildschirm hinzugefügt, gilt das nicht.
- **Chromium** kann bei Speichermangel aufräumen.
- `navigator.storage.persist()` wird von Chromium heuristisch entschieden und
  von Safari üblicherweise ignoriert. Die App fragt auf Wunsch an und sagt
  ehrlich, was dabei herauskam.

→ **Ein regelmäßiger JSON-Export ist die einzige verlässliche Sicherung.** Die
App weist im Bereich *Daten* darauf hin.

Weiteres: Im privaten Modus mancher Browser ist IndexedDB eingeschränkt oder
abgeschaltet — die App zeigt dann eine erklärende Seite statt still zu
scheitern. Der Service Worker braucht einen sicheren Kontext (`https://` oder
`localhost`); über `file://` läuft die App, aber ohne Offline-Fähigkeit.

### Tastaturlayout

Ausschließlich **deutsches QWERTZ (T1)**. Andere Layouts sind ein
ausdrückliches Nicht-Ziel. Die App erkennt Zeichen, die Umschalt, AltGr oder
eine tote Taste brauchen, und weist während des Tippens darauf hin. Zeichen,
die auf QWERTZ gar nicht erreichbar sind (etwa Emoji aus einer importierten
Datei), werden beim Import gemeldet — der Text bleibt trotzdem nutzbar.

---

## PWA und Offline

- `manifest.webmanifest` mit Symbolen (192, 512, maskable 512, Apple-Touch, SVG)
- `service-worker.js` legt die App-Shell in einem versionierten Cache ab
- **Navigationsanfragen:** erst Netz, dann Cache — so kommen Aktualisierungen an,
  ohne dass die App offline unbrauchbar wird
- **Module, Stile, Symbole:** erst Cache, im Hintergrund auffrischen
- Fremde Herkunft und alles außer `GET` werden durchgereicht
- Nutzerdaten berührt der Service Worker nicht — die liegen in IndexedDB

Beim Vorabspeichern wird jede Datei einzeln behandelt: eine fehlende Datei darf
die Installation nicht komplett scheitern lassen. Eine neue Version meldet sich
mit einer Schaltfläche „Jetzt neu laden"; ohne diese ausdrückliche Übernahme
bleibt die alte Version aktiv, solange noch ein Tab offen ist.

**Beim Ändern von Dateien die `CACHE_VERSION` in `service-worker.js` erhöhen**
und die Datei in `PRECACHE` eintragen, falls sie neu ist.

---

## GitHub-Pages-Deployment

Es gibt nichts zu bauen. Die Dateien im Repository sind die Anwendung.

1. Repository auf GitHub veröffentlichen.
2. **Settings → Pages → Source: „Deploy from a branch"**, Branch `main`,
   Ordner `/ (root)`.
3. Fertig. Die App liegt unter `https://<user>.github.io/<repo>/`.

Warum das ohne Anpassung funktioniert: Alle Pfade in HTML, Manifest, Service
Worker und Modulen sind relativ (`./`), und der Router arbeitet über den Hash.
Ein Unterpfad wie `/Typing_Fritze/` stört deshalb nicht.

Die Datei `.nojekyll` schaltet Jekyll ab — schneller und ohne Überraschungen
bei Dateinamen.

`.github/workflows/ci.yml` lässt bei jedem Push die Tests laufen. Für das
Deployment ist der Workflow nicht nötig.

**Nicht ins Repository gehören** importierte Texte und Exportdateien. Beides
lebt ausschließlich im Browser bzw. im Download-Ordner; `.gitignore` schützt
zusätzlich vor Versehen.

---

## Entwicklungsanleitung

```bash
npm start              # Dev-Server auf http://localhost:8080
npm test               # Tests der Kernlogik
npm run icons          # PNG-Symbole neu erzeugen
node tools/serve.mjs 3000   # anderer Port
```

**Was getestet ist:** die gesamte Kernlogik — Typing Engine, Metriken,
QWERTZ-Layout, Textzerlegung, Markdown- und JSON-Import, Übungsgenerator,
Schwächenanalyse, Datenmodell und Export/Import-Vorbereitung. 168 Tests, keine
Abhängigkeiten, kein Mocking-Framework. Möglich ist das, weil `core/` und
`content/` weder DOM noch Datenbank kennen.

**Was nicht automatisiert getestet ist:** die DOM-Ansichten. Sie enthalten
bewusst keine Fachlogik.

**Konventionen:**

- Kein `innerHTML`. Alle Texte stammen aus importierten Dateien; wer nur
  `textContent` verwendet, kann konstruktionsbedingt kein Markup einschleusen.
- Neue Fachlogik gehört nach `core/` oder `content/` und bekommt einen Test.
- Die UI importiert nie `db.js` direkt, sondern immer die Repositories.
- Bei Schemaänderungen: `DB_VERSION` erhöhen **und** eine Migration ergänzen.
- Bei Änderungen am Exportformat: `MODEL_VERSION` erhöhen **und** einen Eintrag
  in `DOCUMENT_MIGRATIONS` ergänzen.
- Neue Dateien in `PRECACHE` des Service Workers eintragen.

---

## Phase 2 — offene Punkte

Bewusst nicht im MVP, in ungefährer Reihenfolge der Nützlichkeit:

**Übungen und Inhalte**
- Eigene Übungstexte direkt in der App bearbeiten (heute nur importieren; die
  Abschnittsgrenzen lassen sich bereits verschieben, der Wortlaut nicht)
- Abschnittsgrenzen auch für bereits gespeicherte Lektionen nachjustieren —
  heute geht das nur im Importbereich, vor dem Speichern
- Übungen manuell zusammenstellen und umsortieren
- Ein kleiner Satz mitgelieferter Grundlektionen (Grundreihe, Umlaute,
  Zahlenreihe, Sonderzeichen) als Aufwärmprogramm
- Import aus mehreren Dateien in einem Schritt
- Generator: Übungen aus den eigenen Schwächen zusammenstellen (Wörter mit den
  auffälligsten Bigrammen) — als ausdrücklich wählbarer Modus, nicht automatisch

**Tippen**
- Bildschirmtastatur mit Hervorhebung der nächsten Taste und des Fingers
- Zielvorgaben je Übung (WPM/Genauigkeit erreicht = geschafft)
- Gleichmäßigkeit der Anschläge (Konsistenzwert) neben WPM
- Tonsignal bei Fehlern, abschaltbar

**Auswertung**
- Verlauf nach Zeitraum filtern statt „alle Sitzungen"
- Vergleich zweier Zeiträume
- Heatmap der Tastatur statt Tabelle
- Export der Auswertung als CSV

**Daten**
- Automatische Erinnerung an einen Export nach X Sitzungen
- Zusammenführen zweier Profile
- Selektiver Import (nur bestimmte Quellen aus einer Datei)

**Technik**
- Ansichten mit einem headless Browser testen (der Rauchtest existiert bereits
  als Skript, ist aber nicht Teil von `npm test`)
- Virtualisierte Darstellung für sehr lange Übungstexte
- `docs/` als GitHub-Pages-Unterseite mit Screenshots

**Ausdrücklich weiterhin nicht geplant:** Backend, Login, Cloud-Sync,
Bestenlisten, Mehrspielermodus, adaptive Wiederholung, KI-Textgenerierung über
externe Dienste, weitere Sprachen, weitere Tastaturlayouts.

---

## Lizenz

MIT — siehe [LICENSE](LICENSE).
