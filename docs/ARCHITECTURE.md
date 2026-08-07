# Architektur

Ergänzung zur [README](../README.md). Hier stehen die Begründungen, nicht die
Bedienung.

## 1. Kein Build-Schritt

Die App besteht aus nativen ES-Modulen, die der Browser direkt lädt. Was im
Repository liegt, ist exakt das, was ausgeliefert wird.

**Warum:** Ein Bundler brächte Konfiguration, Abhängigkeiten, einen
Veröffentlichungsschritt und eine Fehlerquelle zwischen Quelltext und
Auslieferung. Der Gegenwert wäre gering: Die App lädt rund 25 kleine Module,
HTTP/2 überträgt die parallel, und der Service Worker legt sie nach dem ersten
Besuch ohnehin lokal ab.

**Preis, den wir dafür zahlen:**
- Keine Minifizierung. Bei dieser Größe unerheblich.
- Kein TypeScript. Ausgeglichen durch JSDoc-Annotationen, die in VS Code
  dieselbe Vervollständigung liefern.
- Neue Dateien müssen von Hand in `PRECACHE` eingetragen werden.

`package.json` existiert ausschließlich für die lokale Entwicklung
(`node --test`, Dev-Server, Symbolerzeugung) und hat leere `dependencies`.

## 2. Schichtung

```
ui       → data → content → core
                     ↓        ↓
                    core   (nichts)
```

Die Regel lautet: **Abhängigkeiten zeigen nach unten, nie zurück.** `core/`
kennt weder DOM noch IndexedDB, `content/` zusätzlich keine Persistenz.

Der praktische Nutzen zeigt sich im Test: `npm test` importiert die echten
Module und braucht kein einziges Mock. Es gibt keine „Testversion" der Typing
Engine, weil die Engine nichts kennt, was man ersetzen müsste.

`src/ui/` importiert nie `db.js` direkt, sondern immer die Repositories. So
bleibt der Datenzugriff an einer Stelle beschreibbar.

## 3. Warum eine Zustandsmaschine statt Ereignisverarbeitung

Die Typing Engine bekommt `insert(text)` und `backspace()` und gibt einen
vollständigen Zustand zurück. Sie kennt keine Tastaturereignisse.

Der Alternativentwurf — die Engine hört selbst auf `keydown` — wäre kürzer, aber
untestbar und an einen Browser gebunden. Die Trennung kostet in `typing.js` etwa
30 Zeilen Übersetzung und bringt dafür 13 Tests, die in 3 ms durchlaufen.

Die Engine bietet zusätzlich `subscribe()`. Die Typing-Ansicht nutzt es nicht
(sie zeichnet nach jedem Aufruf ohnehin neu), es ist für spätere Verwendungen da.

## 4. Zeichenweises Zeichnen

Der Übungstext wird als ein `<span>` je Zeichen aufgebaut. Bei jedem Anschlag
wird die Klassenliste berechnet und nur dort gesetzt, wo sie sich geändert hat —
in der Regel zwei Positionen.

Wörter stehen zusätzlich in einem eigenen `<span>` mit `white-space: nowrap`.
Sonst bräche der Zeilenumbruch mitten im Wort, weil jedes Zeichen ein eigenes
Inline-Element ist. Die Leerzeichen liegen bewusst **außerhalb** der Wort-Spans,
damit der Umbruch dort stattfinden kann.

Bei den Textlängen dieser App (bis ~1200 Zeichen) reicht das ohne
Virtualisierung. Eine Obergrenze ist über die Einstellungen konfigurierbar.

## 5. Eingabeerfassung

Siehe [README → Eingabeerfassung](../README.md#eingabeerfassung) für das Warum.
Der Ablauf im Detail:

| Ereignis | Behandlung |
|---|---|
| `beforeinput` mit `insertText` | `preventDefault()`, Zeichen an die Engine |
| `beforeinput` mit `delete*` | `preventDefault()`, `backspace()` |
| `beforeinput` mit `insertFromPaste` | blockiert, Hinweis an die Nutzerin |
| `beforeinput` mit `insertCompositionText` | **nicht abbrechbar** — durchgelassen |
| `compositionend` | zusammengesetztes Zeichen an die Engine, Feld leeren |
| `input` | Sicherheitsnetz für alles, was nicht abgefangen wurde |
| `keydown` | Rückfall, falls `beforeinput` fehlt |

Ein Merker verhindert doppelte Zählung: `beforeinput` setzt ihn nur, wenn es
tatsächlich abgebrochen hat; das anschließende `input` überspringt dann.

Das Textfeld bleibt im Dokumentfluss (`opacity: 0`, volle Fläche) statt
`display: none` — Safari verweigert sonst den Fokus. `font-size: 16px`
verhindert das Zoomen beim Fokus in iOS-Safari.

## 5a. Abschnittsgrenzen als Token-Indizes

Der Schnitt-Editor (`src/content/segments.js`) hätte naheliegend auf Zeichen-
oder Textebene arbeiten können: Abschnitte als Zeichenketten halten und beim
Verschieben Text von einem zum anderen umhängen. Genau das ist die Variante, bei
der irgendwann ein Leerzeichen verloren geht oder ein Wort doppelt auftaucht.

Stattdessen wird der Text **einmal** in Token (Wörter samt anhängender
Satzzeichen) zerlegt, und ein Schnitt ist nur noch ein **Index in diese Liste**.
Die Abschnitte ergeben sich daraus als `tokens.slice(cuts[i], cuts[i+1])` — eine
lückenlose, überschneidungsfreie Zerlegung derselben Wortfolge. Verlust oder
Verdopplung sind damit konstruktionsbedingt ausgeschlossen, nicht nur durch
sorgfältige Implementierung vermieden.

Zwei Folgeentscheidungen:

- **Alle Operationen sind rein** und geben `null` zurück, wenn der Schritt nicht
  möglich ist (etwa weil ein Nachbarabschnitt leer würde). Die UI ruft dieselbe
  Funktion auf, um zu prüfen, ob eine Schaltfläche aktiv sein darf, und um sie
  auszuführen — es gibt keine zweite Stelle, an der die Regeln stehen und
  auseinanderlaufen könnten.
- **Satzenden stammen aus `splitSentences`**, nicht aus einer Regex auf `[.!?]`.
  Nur so bleiben „z.B." und „3. Januar" korrekt unmarkiert; der Sprung „zum
  nächsten Satzende" landet sonst mitten in einer Abkürzung.

Die Ausgangsaufteilung kommt aus `chunkBlocks`, indem die Wörter je Abschnitt
gezählt werden. Das funktioniert, weil der Zuschnitt den Inhalt unverändert lässt
— eine Eigenschaft, die in `tests/text.test.js` über mehrere Breiten hinweg
geprüft wird.

## 5b. Die Blockstruktur überlebt bis zum Zuschnitt

Ursprünglich fügte `documentToText` alle Blöcke mit Leerzeichen zusammen, bevor
der Zuschnitt begann. Die Struktur war damit weg, und eine Zwischenüberschrift
klebte am Ende des vorigen Absatzes: „… hört die Vögel. **Was sich verändert**
Buchen und Eichen …". Im Satzende-Modus fiel das besonders auf, weil eine
Überschrift ohne Punkt dort gar kein Abschnittsende sein konnte.

`chunkBlocks` bekommt deshalb die **Blockliste** statt eines Strings und
behandelt die Struktur als Teil der Zeichensetzung. Drei Regeln, die im
Zusammenspiel nötig sind:

| Regel | Warum sie allein nicht reicht |
|---|---|
| Blockende ist ein gültiges Abschnittsende | ohne die zweite Regel klebt die Überschrift trotzdem am Vorgänger |
| Vor einer Überschrift wird umgebrochen | erzeugt für sich genommen Übungen aus achtzehn Zeichen |
| Der Ausgleich wächst nach hinten statt nach vorn | ohne die dritte Regel reißt `balanceChunks` die Grenze sofort wieder ein |

Die dritte Regel ist die unscheinbarste und die wichtigste: `balanceChunks`
legt zu kurze Abschnitte mit dem **Vorgänger** zusammen. Für einen
Überschriften-Abschnitt wäre das genau der Fehler, den die zweite Regel
beseitigt hat. Solche Abschnitte sind deshalb im Rückwärtslauf geschützt und
bekommen einen eigenen Durchgang, der sie nach hinten wachsen lässt — durch
Zusammenlegen mit dem Nachfolger oder durch Nachrücken einzelner Wörter.

`selectBlocks` in `markdown.js` ist die einzige Stelle, an der entschieden wird,
welche Blöcke in eine Übung eingehen (Überschriften ja/nein, Code ja/nein).
Generator und Schnitt-Editor rufen dieselbe Funktion auf — sähen sie
unterschiedliche Ausschnitte, passten die verschobenen Grenzen nicht mehr zu den
erzeugten Übungen.

## 6. Persistenz

`db.js` ist eine Promise-Hülle um IndexedDB, rund 250 Zeilen. Eine Bibliothek
wie `idb` wäre bequemer, brächte aber eine Abhängigkeit in ein Projekt ohne
Build-Schritt.

Die Hülle bietet `transaction(stores, mode, work)`. `work` darf `async` sein —
das funktioniert, weil ein `await` auf ein Request-Promise im selben
Microtask-Zyklus auflöst und die Transaktion damit offen bleibt. Genau das nutzt
`recordSession()`, um Sitzung, Fortschritt und Schwächenprofil in **einer**
Transaktion zu schreiben: entweder alle drei oder keiner.

Migrationen liegen als Objekt nach Zielversion vor und laufen in
`onupgradeneeded` schrittweise. Jede Migration kennt nur ihren eigenen Übergang.
Innerhalb der Upgrade-Transaktion ist nur synchroner Code erlaubt.

## 7. Zwei Versionsnummern

| Nummer | Ort | Beschreibt | Ändert sich, wenn … |
|---|---|---|---|
| `DB_VERSION` | `db.js` | Object Stores und Indizes | ein Store oder Index dazukommt |
| `MODEL_VERSION` | `schema.js` | Form der Dokumente | ein Feld dazukommt oder sich ändert |

Sie sind entkoppelt, weil sie unterschiedliche Fragen beantworten: Die eine
sagt, wie die Datenbank gebaut ist, die andere, wie ein exportiertes Dokument
aussieht. Ein neues Feld in `Exercise` braucht keine neue Datenbankstruktur,
wohl aber eine Dokumentmigration für ältere Exportdateien.

## 8. Nachsichtiger Import

Der Datenimport (`transfer.js`) bricht nur ab, wenn gar keine Profile in der
Datei stehen. Alles andere wird repariert oder übersprungen und gemeldet:
fehlende Felder ergänzen die Fabrikfunktionen, Datensätze ohne gültigen
Profilbezug fliegen raus, eine neuere Modellversion wird mit Warnung versucht.

Die Begründung ist die Zielgruppe: Eine handgeschriebene oder halb kaputte
Datei soll so viel Fortschritt retten wie möglich, statt mit einer
Validierungsmeldung alles zu verweigern.

Die ID-Neuvergabe im Modus „neue Profile" läuft in zwei Durchgängen: erst
werden alle alten IDs registriert, dann die Datensätze umgeschrieben. Sonst
könnte ein Verweis auf einen noch nicht gesehenen Datensatz nicht aufgelöst
werden.

## 9. Kein `innerHTML`

`src/ui/dom.js` bietet nur `text` an, nie `html`. Der Übungstext, die Titel und
die Vorschauen stammen aus Dateien, die die Nutzerin importiert hat. Wer
ausschließlich `textContent` verwendet, kann konstruktionsbedingt kein Markup
einschleusen — es braucht keine Bereinigung, weil es keine Interpretation gibt.

Die einzige Ausnahme ist die Offline-Ersatzseite im Service Worker; deren
Inhalt ist eine Konstante im Quelltext.

## 10. Hash-Router

GitHub Pages liefert statische Dateien ohne Rewrite-Regeln. Ein Router über die
History-API würde bei `https://user.github.io/repo/uebungen` einen 404
produzieren, weil dort keine Datei liegt.

Der Hash umgeht das vollständig und funktioniert zusätzlich, wenn jemand die
`index.html` direkt über `file://` öffnet.

Der Router ruft beim Verlassen einer Ansicht deren Aufräumfunktion auf. Die
Typing-Ansicht nutzt das, um Intervall und Ereignisse abzumelden — und um einen
abgebrochenen Durchlauf mit nennenswerter Eingabe trotzdem festzuhalten, damit
Übungszeit nicht stillschweigend verloren geht.

## 11. Diagramme von Hand

Die Fortschrittsansicht zeichnet zwei Liniendiagramme als SVG. Eine
Diagrammbibliothek wäre für diesen Zweck unverhältnismäßig und würde entweder
einen Build erzwingen oder eine externe Datei nachladen — Letzteres widerspräche
dem Versprechen, dass zur Laufzeit kein Netzwerkverkehr entsteht.

## 12. Bewusste Auslassungen

| Nicht umgesetzt | Warum |
|---|---|
| File System Access API | fehlt in Safari vollständig; wäre ein Chromium-only-Kern |
| Web Workers | die Kernlogik läuft in Mikrosekunden |
| localStorage | synchron, ~5 MB, nur Strings |
| Background Sync | in Safari nicht verfügbar und ohne Server sinnlos |
| CSS-Framework | vier handgeschriebene Dateien reichen und sind schneller |
| Zustands-Bibliothek | ein Objekt mit Abonnentenkreis genügt für acht Ansichten |
