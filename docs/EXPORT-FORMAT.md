# Exportformat

Beschreibt die JSON-Datei, die der Bereich **Daten → Exportieren** erzeugt und
**Daten → Importieren** wieder einliest.

Zweck: Fortschritt sichern und auf ein anderes Gerät übertragen. Die Datei
verlässt den Rechner nur, wenn du sie selbst weitergibst.

---

## Aufbau

```json
{
  "format": "typing-fritze-export",
  "modelVersion": 1,
  "appVersion": "1.0.0",
  "exportedAt": "2026-08-07T18:45:00.000Z",

  "profiles":  [ /* UserProfile */ ],
  "sources":   [ /* ImportedSource */ ],
  "lessons":   [ /* Lesson */ ],
  "exercises": [ /* Exercise */ ],
  "sessions":  [ /* TypingSession */ ],
  "progress":  [ /* ProgressSnapshot */ ],
  "weakness":  [ /* WeaknessProfile */ ],

  "settings":  { /* AppSettings, optional */ }
}
```

Die Datensätze in den Listen entsprechen **exakt** dem internen Datenmodell —
siehe [DATA-MODEL.md](DATA-MODEL.md). Es gibt keine zweite Serialisierung, die
auseinanderlaufen könnte.

### Kopffelder

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `format` | nein | immer `"typing-fritze-export"`. Fehlt es oder weicht es ab, warnt der Import und macht weiter. |
| `modelVersion` | empfohlen | Version des Datenmodells. Fehlt sie, wird `1` angenommen. |
| `appVersion` | nein | rein informativ |
| `exportedAt` | nein | ISO-8601-Zeitstempel |

### Was der Export enthält

Beim Erstellen wählbar:

| Option | Wirkung |
|---|---|
| Profile | welche Profile gesichert werden (Vorgabe: alle) |
| Importierte Texte mitsichern | `sources` leer, wenn abgewählt — die Datei wird deutlich kleiner |
| Sitzungsverlauf mitsichern | `sessions` leer, wenn abgewählt |
| App-Einstellungen mitsichern | `settings` fehlt, wenn abgewählt |

`lessons`, `exercises`, `progress` und `weakness` sind immer dabei — ohne sie
gäbe es keinen übertragbaren Fortschritt.

`settings.activeProfileId` wird immer auf `null` gesetzt; auf dem Zielgerät wäre
der Verweis sinnlos.

---

## Beispiel (gekürzt)

```json
{
  "format": "typing-fritze-export",
  "modelVersion": 1,
  "appVersion": "1.0.0",
  "exportedAt": "2026-08-07T18:45:00.000Z",
  "profiles": [
    {
      "id": "prf_4f2a1c9e8b7d6a5c4e3f",
      "modelVersion": 1,
      "name": "Anna",
      "note": "",
      "createdAt": "2026-01-15T09:12:00.000Z",
      "updatedAt": "2026-08-07T18:40:11.000Z",
      "preferences": { "blockOnError": false, "allowBackspace": true, "showWordHighlight": true }
    }
  ],
  "sources": [
    {
      "id": "src_a1b2c3d4e5f6a7b8c9d0",
      "modelVersion": 1,
      "profileId": "prf_4f2a1c9e8b7d6a5c4e3f",
      "title": "Der Wald im Herbst",
      "format": "markdown",
      "originalFileName": "wald.md",
      "importedAt": "2026-08-07T18:30:00.000Z",
      "language": "de",
      "stats": { "chars": 812, "words": 121, "sentences": 9, "blocks": 6 },
      "document": {
        "title": "Der Wald im Herbst",
        "blocks": [{ "type": "paragraph", "text": "Im Herbst färben sich die Blätter." }]
      },
      "rawText": "# Der Wald im Herbst\n\nIm Herbst färben sich die Blätter."
    }
  ],
  "lessons": [
    {
      "id": "lsn_1122334455667788990a",
      "modelVersion": 1,
      "profileId": "prf_4f2a1c9e8b7d6a5c4e3f",
      "sourceId": "src_a1b2c3d4e5f6a7b8c9d0",
      "title": "Der Wald im Herbst -- Kurzabschnitte",
      "description": "Kurze Häppchen für schnelle Wiederholungen zwischendurch.",
      "kind": "snippet",
      "generator": { "mode": "snippet", "options": { "snippetMaxChars": 110 } },
      "exerciseIds": ["exc_0099887766554433221a"],
      "createdAt": "2026-08-07T18:30:01.000Z",
      "updatedAt": "2026-08-07T18:30:01.000Z"
    }
  ],
  "exercises": [
    {
      "id": "exc_0099887766554433221a",
      "modelVersion": 1,
      "profileId": "prf_4f2a1c9e8b7d6a5c4e3f",
      "lessonId": "lsn_1122334455667788990a",
      "sourceId": "src_a1b2c3d4e5f6a7b8c9d0",
      "order": 0,
      "title": "Abschnitt 1",
      "kind": "snippet",
      "text": "Im Herbst färben sich die Blätter.",
      "stats": {
        "chars": 33, "words": 6, "specialChars": ["."], "unsupportedChars": [],
        "shiftCount": 2, "altGrCount": 0, "deadKeyCount": 0
      },
      "createdAt": "2026-08-07T18:30:01.000Z"
    }
  ],
  "sessions": [],
  "progress": [
    {
      "id": "prf_4f2a1c9e8b7d6a5c4e3f::exc_0099887766554433221a",
      "modelVersion": 1,
      "profileId": "prf_4f2a1c9e8b7d6a5c4e3f",
      "exerciseId": "exc_0099887766554433221a",
      "lessonId": "lsn_1122334455667788990a",
      "attempts": 3, "completedAttempts": 3,
      "firstAt": "2026-08-07T18:31:00.000Z",
      "lastAt": "2026-08-07T18:38:00.000Z",
      "totalTimeMs": 96000,
      "bestWpm": 44.1, "bestNetWpm": 42.0, "bestAccuracy": 0.99,
      "lastWpm": 41.2, "lastNetWpm": 39.4, "lastAccuracy": 0.97,
      "history": [
        { "at": "2026-08-07T18:38:00.000Z", "wpm": 41.2, "netWpm": 39.4, "accuracy": 0.97, "completed": true }
      ]
    }
  ],
  "weakness": [
    {
      "id": "prf_4f2a1c9e8b7d6a5c4e3f",
      "modelVersion": 1,
      "profileId": "prf_4f2a1c9e8b7d6a5c4e3f",
      "updatedAt": "2026-08-07T18:38:00.000Z",
      "keys": { "ä": { "attempts": 9, "errors": 2, "confusions": { "a": 2 } } },
      "hands": { "right": { "attempts": 51, "errors": 2 } },
      "fingers": { "r5": { "attempts": 12, "errors": 2 } },
      "rows": { "home": { "attempts": 40, "errors": 2 } },
      "bigrams": {},
      "specials": {},
      "totals": { "attempts": 99, "errors": 2 }
    }
  ],
  "settings": {
    "id": "app", "modelVersion": 1, "activeProfileId": null,
    "theme": "system", "fontSize": "m",
    "blockOnError": false, "allowBackspace": true,
    "showWordHighlight": true, "showLiveMetrics": true,
    "exerciseMaxChars": 320, "snippetMaxChars": 110,
    "updatedAt": "2026-08-07T18:45:00.000Z"
  }
}
```

---

## Verhalten beim Import

Der Import ist **bewusst nachsichtig**. Eine handgeschriebene oder halb kaputte
Datei soll so viel Fortschritt retten wie möglich, statt alles zu verweigern.

### Ablauf

1. Datei wird gelesen und als JSON geparst. Bei Syntaxfehlern nennt die Meldung
   die ungefähre Position.
2. `inspectExportDocument()` prüft, migriert und **zeigt an, was drinsteht** —
   Anzahl je Bereich plus Warnungen.
3. Erst nach ausdrücklicher Bestätigung wird geschrieben.

### Was zum Abbruch führt

Nur zwei Dinge:

- die Datei enthält kein Objekt (etwa nur eine Zahl oder eine Liste)
- die Datei enthält **keine Profile** — ohne Profil gäbe es nichts, woran
  Daten hängen könnten

### Was toleriert wird

| Situation | Verhalten |
|---|---|
| `format` fehlt oder weicht ab | Warnung, Import läuft weiter |
| `modelVersion` fehlt | Warnung, wird als `1` gelesen |
| `modelVersion` neuer als die App | Warnung, Import wird versucht, unbekannte Felder ignoriert |
| Sammlung fehlt ganz | gilt als leere Liste |
| Sammlung ist keine Liste | Warnung, wird ignoriert |
| Feld fehlt im Datensatz | Fabrik setzt den Vorgabewert |
| Datensatz verweist auf ein unbekanntes Profil | übersprungen, am Ende gezählt gemeldet |
| Übung ohne Text | übersprungen |
| unbekannte Zusatzfelder | ignoriert |

### Die beiden Modi

**Als zusätzliche Profile anlegen** (Voreinstellung)

- Alle Kennungen werden neu vergeben — Profile, Quellen, Lektionen, Übungen,
  Sitzungen.
- Querverweise werden dabei mit umgeschrieben und bleiben untereinander stimmig
  (`exercise.lessonId`, `lesson.exerciseIds`, `session.exerciseId`, …).
- Namenskonflikte werden entschärft: `Anna` wird zu `Anna (2)`, mit Hinweis.
- **Vorhandene Daten können nicht überschrieben werden.** Das ist der sichere
  Weg und deshalb die Vorgabe.

**Wiederherstellen**

- Die ursprünglichen Kennungen bleiben erhalten.
- Datensätze mit gleicher Kennung werden **ersetzt**.
- Gedacht für die Wiederherstellung desselben Bestands auf demselben oder einem
  neuen Gerät. Die App fragt vorher nach.

App-Einstellungen werden beim Import **nicht** automatisch übernommen; `id`,
`activeProfileId` und `updatedAt` bleiben in jedem Fall lokal bestimmt.

---

## Ältere Dateien

`migrateExportDocument()` in [`src/data/transfer.js`](../src/data/transfer.js)
hebt ein Dokument schrittweise auf die aktuelle `MODEL_VERSION`. Die Migrationen
liegen nach Zielversion in `DOCUMENT_MIGRATIONS`; beim Sprung von 1 auf 4 laufen
2, 3 und 4 nacheinander.

Solange `MODEL_VERSION` bei 1 steht, ist die Kette leer — das Gerüst ist
vorhanden, damit spätere Änderungen keinen Umbau erfordern.

## Eigene Dateien schreiben

Das Format ist offen. Ein minimales, gültiges Dokument:

```json
{
  "format": "typing-fritze-export",
  "modelVersion": 1,
  "profiles": [{ "id": "prf_meins", "name": "Aus einer anderen Quelle" }],
  "exercises": [
    { "id": "exc_1", "profileId": "prf_meins", "title": "Erste Übung", "text": "Der Wald ist still." }
  ]
}
```

Alles Übrige ergänzen die Fabrikfunktionen. Übungen ohne `lessonId` erscheinen
in der Übersicht unter „Lektionen ohne Quelle".

Wer nur **Übungstexte** einlesen will, nimmt besser den Bereich **Text
importieren** — der versteht gewöhnliches JSON und Markdown und erzeugt daraus
selbst Übungen. Lädt man dort versehentlich eine Sicherungsdatei, erkennt die
App das und verweist auf den richtigen Bereich.
