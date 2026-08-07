# Datenmodell

Alle Entitäten sind einfache JSON-Objekte. Es gibt **keine zweite
Serialisierung** — was in IndexedDB liegt, steht auch so in der Exportdatei.

Definiert in [`src/data/schema.js`](../src/data/schema.js). Jede Entität hat
eine `create*`-Fabrik (setzt Pflichtfelder und Vorgaben) und eine
`normalize*`-Funktion (repariert fremde oder ältere Daten beim Import).

Aktuelle `MODEL_VERSION`: **1** · Aktuelle `DB_VERSION`: **1**

---

## Übersicht der Beziehungen

```
UserProfile ─┬─ ImportedSource ── Lesson ── Exercise
             │                                 │
             ├─ TypingSession ─────────────────┤
             ├─ ProgressSnapshot ──────────────┘
             └─ WeaknessProfile   (genau eines je Profil)

AppSettings   (genau einer, geräteweit)
```

Kaskaden beim Löschen:

- **Profil** → Quellen, Lektionen, Übungen, Sitzungen, Fortschritt, Schwächen
- **Quelle** → ihre Lektionen (und damit deren Übungen und Nutzungsdaten)
- **Lektion** → ihre Übungen, deren Sitzungen und Fortschritt

---

## UserProfile

Store `profiles`, Schlüssel `id`, Index `name`.

```json
{
  "id": "prf_4f2a1c9e8b7d6a5c4e3f",
  "modelVersion": 1,
  "name": "Anna",
  "note": "Schule",
  "createdAt": "2026-01-15T09:12:00.000Z",
  "updatedAt": "2026-08-07T18:40:11.000Z",
  "preferences": {
    "blockOnError": false,
    "allowBackspace": true,
    "showWordHighlight": true
  }
}
```

`preferences` überschreiben die gleichnamigen Werte aus `AppSettings`.

## ImportedSource

Store `sources`, Schlüssel `id`, Indizes `profileId`, `importedAt`.

Der importierte Text — **Rohdaten**. `rawText` bleibt erhalten, damit sich aus
derselben Quelle später weitere Lektionen erzeugen lassen, ohne die Datei
erneut zu brauchen.

```json
{
  "id": "src_...",
  "modelVersion": 1,
  "profileId": "prf_...",
  "title": "Der Wald im Herbst",
  "format": "markdown",
  "originalFileName": "wald.md",
  "importedAt": "2026-08-07T18:30:00.000Z",
  "language": "de",
  "stats": { "chars": 812, "words": 121, "sentences": 9, "blocks": 6 },
  "document": {
    "title": "Der Wald im Herbst",
    "blocks": [
      { "type": "heading", "level": 1, "text": "Der Wald im Herbst" },
      { "type": "paragraph", "text": "Im Herbst färben sich die Blätter." }
    ]
  },
  "rawText": "# Der Wald im Herbst\n\nIm Herbst ..."
}
```

`format`: `markdown` · `json` · `text`
`language`: `de` · `en` · `unknown` (grobe Schätzung, nur zur Anzeige)

### Internes Normalformat (`document.blocks`)

Das gemeinsame Ziel beider Importer:

| `type` | Bedeutung | Zusatzfeld |
|---|---|---|
| `heading` | Überschrift | `level` (1–6) |
| `paragraph` | Fließtextabsatz | — |
| `listItem` | Listenpunkt | — |
| `quote` | Zitat | — |
| `code` | Codeblock | — (standardmäßig ausgeschlossen) |

`text` ist immer einzeilig und typografisch normalisiert.

`blankBefore` (boolean) hält fest, ob im Quelltext eine **Leerzeile** vor dem
Block stand — die Grundlage für die Option *Bei Leerzeilen trennen*. Der
Markdown-Importer setzt es; der Textanfang zählt als Trennung, Listenpunkte
derselben Liste bekommen `false`. JSON-Quellen und Dokumente aus früheren
Versionen kennen das Feld nicht, dort wird es beim Zuschnitt aus dem Blocktyp
abgeleitet.

## Lesson

Store `lessons`, Schlüssel `id`, Indizes `profileId`, `sourceId`.

Eine Quelle plus ein Generatormodus plus dessen Optionen — **erzeugte Daten**.
`generator` ist mitgespeichert, damit nachvollziehbar bleibt, wie die Übungen
entstanden sind.

```json
{
  "id": "lsn_...",
  "modelVersion": 1,
  "profileId": "prf_...",
  "sourceId": "src_...",
  "title": "Der Wald im Herbst -- Kurzabschnitte",
  "description": "Kurze Häppchen für schnelle Wiederholungen zwischendurch.",
  "kind": "snippet",
  "generator": {
    "mode": "snippet",
    "options": { "snippetMaxChars": 110, "boundary": "sentence" },
    "adjusted": false
  },
  "exerciseIds": ["exc_...", "exc_..."],
  "createdAt": "2026-08-07T18:30:01.000Z",
  "updatedAt": "2026-08-07T18:30:01.000Z"
}
```

`generator.options.boundary`: `word` = harte Zeichengrenze, `sentence` = die
Zeichenzahl ist Richtwert und der Abschnitt endet am nächsten Satzende.

`generator.adjusted`: `true`, wenn die Abschnittsgrenzen im Importbereich von
Hand verschoben wurden. Die Übungen entsprechen dann **nicht** dem, was der
Generator mit diesen Optionen erzeugen würde — ein erneutes Erzeugen aus der
Quelle liefert eine andere Aufteilung.

## Exercise

Store `exercises`, Schlüssel `id`, Indizes `profileId`, `lessonId`, `sourceId`.

Ein einzelner Übungstext — **erzeugte Daten**.

```json
{
  "id": "exc_...",
  "modelVersion": 1,
  "profileId": "prf_...",
  "lessonId": "lsn_...",
  "sourceId": "src_...",
  "order": 0,
  "title": "Abschnitt 1",
  "kind": "snippet",
  "text": "Im Herbst färben sich die Blätter der Bäume.",
  "stats": {
    "chars": 43,
    "words": 8,
    "specialChars": ["."],
    "unsupportedChars": [],
    "shiftCount": 3,
    "altGrCount": 0,
    "deadKeyCount": 0
  },
  "createdAt": "2026-08-07T18:30:01.000Z"
}
```

`kind`: `fulltext` · `snippet` · `words` · `chars` · `special`

`text` ist immer **einzeilig**. `stats` stammt aus `analyzeText()` in
`core/keyboard-de.js` und beschreibt, was der Text von der Tastatur verlangt.

## TypingSession

Store `sessions`, Schlüssel `id`, Indizes `profileId`, `exerciseId`, `endedAt`.

Ein einzelner Durchlauf — **Nutzungsdaten**.

```json
{
  "id": "ses_...",
  "modelVersion": 1,
  "profileId": "prf_...",
  "exerciseId": "exc_...",
  "lessonId": "lsn_...",
  "startedAt": "2026-08-07T18:31:02.000Z",
  "endedAt": "2026-08-07T18:31:34.000Z",
  "durationMs": 32000,
  "completed": true,
  "metrics": {
    "wpm": 41.2, "netWpm": 39.4, "accuracy": 0.9721, "errorRate": 0.0279,
    "errors": 2, "uncorrectedErrors": 1, "correctedErrors": 1,
    "typedChars": 43, "totalChars": 43,
    "totalKeystrokes": 44, "correctKeystrokes": 42,
    "progress": 1, "elapsedMs": 32000
  },
  "weakness": { "keys": { "ä": { "attempts": 3, "errors": 1, "confusions": { "a": 1 } } },
                "hands": {}, "fingers": {}, "rows": {}, "bigrams": {}, "specials": {},
                "totals": { "attempts": 44, "errors": 2 } },
  "errorSamples": [{ "index": 12, "expected": "ä", "typed": "a" }],
  "engineOptions": { "blockOnError": false, "allowBackspace": true }
}
```

**Das vollständige Anschlagsprotokoll wird nicht gespeichert.** Es wächst linear
mit der Tippmenge, und Safari räumt großzügige Kontingente gern wieder ab.
Gespeichert wird die daraus abgeleitete Verdichtung (`weakness`) plus höchstens
50 Fehlerbeispiele.

## ProgressSnapshot

Store `progress`, Schlüssel `id`, Indizes `profileId`, `exerciseId`.

Fortgeschriebener Stand je Profil **und** Übung — **Nutzungsdaten**.
Der Schlüssel ist deterministisch: `` `${profileId}::${exerciseId}` ``.

```json
{
  "id": "prf_...::exc_...",
  "modelVersion": 1,
  "profileId": "prf_...",
  "exerciseId": "exc_...",
  "lessonId": "lsn_...",
  "attempts": 5,
  "completedAttempts": 4,
  "firstAt": "2026-08-01T10:00:00.000Z",
  "lastAt": "2026-08-07T18:31:34.000Z",
  "totalTimeMs": 158000,
  "bestWpm": 44.1, "bestNetWpm": 42.0, "bestAccuracy": 0.9902,
  "lastWpm": 41.2, "lastNetWpm": 39.4, "lastAccuracy": 0.9721,
  "history": [
    { "at": "2026-08-01T10:00:00.000Z", "wpm": 31.0, "netWpm": 27.4, "accuracy": 0.94, "completed": true }
  ]
}
```

**Bestwerte entstehen nur aus vollständig getippten Durchläufen** (`completed`),
sonst wäre ein Abbruch nach drei Zeichen der neue Rekord. `history` ist auf die
letzten **60** Einträge gedeckelt (`PROGRESS_HISTORY_LIMIT`).

## WeaknessProfile

Store `weakness`, Schlüssel `id` (= `profileId`).

Summe aller Sitzungen eines Profils — **Nutzungsdaten**. Rein additiv.

```json
{
  "id": "prf_...",
  "modelVersion": 1,
  "profileId": "prf_...",
  "updatedAt": "2026-08-07T18:31:34.000Z",
  "keys":     { "ä": { "attempts": 140, "errors": 12, "confusions": { "a": 8, "ö": 4 } } },
  "hands":    { "left": { "attempts": 2100, "errors": 41 }, "right": { "attempts": 1980, "errors": 63 } },
  "fingers":  { "r5": { "attempts": 420, "errors": 38 } },
  "rows":     { "home": { "attempts": 1800, "errors": 22 } },
  "bigrams":  { "ch": { "attempts": 210, "errors": 9 } },
  "specials": { "@": { "attempts": 12, "errors": 4 } },
  "totals":   { "attempts": 4080, "errors": 104 }
}
```

Dimensionen und Schlüssel:

| Dimension | Schlüssel | Beispiel |
|---|---|---|
| `keys` | das erwartete Zeichen | `"ä"`, `" "`, `"@"` |
| `hands` | `left` · `right` | |
| `fingers` | `l5 l4 l3 l2 t r2 r3 r4 r5` | `l5` = linker kleiner Finger |
| `rows` | `number top home bottom space` | |
| `bigrams` | zwei aufeinanderfolgende Zeichen | `"ch"` — nie über Leerzeichen hinweg |
| `specials` | Sonderzeichen | Umlaute und ß zählen **nicht** dazu |

`confusions` gibt es nur bei `keys` und `specials`: was wurde stattdessen
getippt, und wie oft.

## AppSettings

Store `settings`, Schlüssel `id` — genau ein Datensatz mit `id: "app"`.

Geräteweit, nicht profilgebunden.

```json
{
  "id": "app",
  "modelVersion": 1,
  "activeProfileId": "prf_...",
  "theme": "system",
  "fontSize": "m",
  "blockOnError": false,
  "allowBackspace": true,
  "showWordHighlight": true,
  "showLiveMetrics": true,
  "exerciseMaxChars": 320,
  "snippetMaxChars": 110,
  "linkChunkSizes": true,
  "chunkRatio": 2.9,
  "chunkBoundary": "word",
  "chunkBreakAtBlocks": false,
  "updatedAt": "2026-08-07T18:40:00.000Z"
}
```

`theme`: `system` · `light` · `dark` — `fontSize`: `s` · `m` · `l` · `xl`

`chunkBoundary`: `word` · `sentence` — Voreinstellung für den Zuschnitt im
Importbereich, dort je Quelle änderbar.

`chunkBreakAtBlocks`: Jeder Absatz beginnt einen eigenen Abschnitt (siehe
`blankBefore` oben). Kombinierbar mit beiden `chunkBoundary`-Werten: die eine
Einstellung bestimmt, **wo neu begonnen** wird, die andere, **wie lange Absätze
unterteilt** werden.

`linkChunkSizes` / `chunkRatio`: Halten die beiden Abschnittslängen in einem
festen Verhältnis (Volltext zu Kurzabschnitt). Ist die Kopplung aktiv, zieht
eine Änderung an einem Wert den anderen nach. `chunkRatio` gibt stets das
tatsächlich bestehende Verhältnis wieder — nach dem Begrenzen eines Werts kann
es vom zuletzt eingegebenen abweichen.

Spannen (aus `CHUNK_SIZE_LIMITS` in `core/text.js`):

| Feld | von | bis |
|---|---|---|
| `exerciseMaxChars` | 60 | 1200 |
| `snippetMaxChars` | 20 | 800 |
| `chunkRatio` | 1 | 20 |

`activeProfileId` wird beim Export auf `null` gesetzt; auf einem anderen Gerät
wäre der Verweis sinnlos.

---

## IDs

Format: `<präfix>_<20 Hexzeichen aus einer UUID v4>`.

| Präfix | Entität |
|---|---|
| `prf_` | UserProfile |
| `src_` | ImportedSource |
| `lsn_` | Lesson |
| `exc_` | Exercise |
| `ses_` | TypingSession |

`ProgressSnapshot` und `WeaknessProfile` haben abgeleitete Schlüssel
(`profileId::exerciseId` bzw. `profileId`).

IDs sind stabil und exportierbar. Nur beim Import im Modus „als zusätzliche
Profile" werden sie durchgängig neu vergeben — inklusive aller Querverweise.

---

## Erweiterung des Modells

**Neues Feld an einer Entität:**

1. Feld in der `create*`-Fabrik mit Vorgabewert ergänzen. Alte Datensätze
   bekommen ihn beim nächsten Lesen, weil jede Fabrik über den gespeicherten
   Datensatz gelegt wird.
2. `MODEL_VERSION` erhöhen.
3. Eintrag in `DOCUMENT_MIGRATIONS` in `transfer.js` ergänzen — auch wenn er nur
   den Vorgabewert setzt.
4. Test in `tests/schema.test.js` ergänzen.

**Neuer Store oder Index:**

1. `DB_VERSION` in `db.js` erhöhen.
2. Migration unter der neuen Zielversion ergänzen (nur synchroner Code!).
3. Store in `STORES` und, falls exportrelevant, in `COLLECTIONS` und
   `NORMALIZERS` eintragen.

**Wichtig:** Migrationen dürfen bestehende Migrationen nie verändern. Wer von
Version 1 auf 4 springt, durchläuft 2, 3 und 4 in dieser Reihenfolge.
