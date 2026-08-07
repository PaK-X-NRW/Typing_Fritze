# MarkItDown – Kurzdoku

## Zweck

**MarkItDown** ist ein Python-Tool von Microsoft, mit dem sich verschiedene Dateiformate in Markdown umwandeln lassen. Dazu gehören unter anderem PDF, Word, PowerPoint und Excel; zusätzliche Formate werden über optionale Installationspakete aktiviert. [web:95][web:96]

## Installation

### Nur Grundinstallation

```powershell
pip install markitdown
```

Die Grundinstallation enthält nicht automatisch alle Format-Erweiterungen. Für PDF-Unterstützung sollte die PDF-Erweiterung mitinstalliert werden. [web:95][web:103]

### Installation mit PDF-Unterstützung

```powershell
pip install "markitdown[pdf]"
```

Diese Variante ist sinnvoll, wenn MarkItDown vor allem für PDF-Dateien genutzt werden soll. Laut Projekt-Dokumentation aktiviert `[pdf]` die optionalen Abhängigkeiten für PDF-Konvertierung. [web:95][web:99]

### Installation mit allen Erweiterungen

```powershell
pip install "markitdown[all]"
```

Mit `[all]` werden alle aktuell verfügbaren optionalen Abhängigkeiten installiert. Das ist die einfachste Variante, wenn unterschiedliche Dateitypen verarbeitet werden sollen. [web:95][web:96]

## Verfügbare optionale Erweiterungen

MarkItDown bietet laut Projekt-Dokumentation derzeit unter anderem diese optionalen Extras: `all`, `pptx`, `docx`, `xlsx`, `xls`, `pdf`, `outlook`, `az-doc-intel`, `az-content-understanding` und `audio-transcription`. In manchen Dokumentationen wird zusätzlich `youtube-transcription` genannt; maßgeblich ist dabei immer die aktuelle Projekt- oder PyPI-Dokumentation der installierten Version. [web:95][web:96][web:101][web:104]

Beispiele:

```powershell
pip install "markitdown[docx]"
pip install "markitdown[xlsx]"
pip install "markitdown[pdf,docx,pptx]"
pip install "markitdown[audio-transcription]"
```

## Grundsyntax

Die typische Verwendung auf der Kommandozeile sieht so aus:

```powershell
markitdown "EINGABEDATEI" -o "AUSGABEDATEI.md"
```

MarkItDown sucht die Eingabedatei an dem Pfad, der als erstes Argument angegeben ist. Die erzeugte Markdown-Datei wird an dem Pfad gespeichert, der mit `-o` angegeben wird. [web:95][web:106]

## Beispielbefehle mit kompletten Pfaden

### 1. PDF in Markdown umwandeln

```powershell
markitdown "C:\Users\Patrick\Documents\Typing-Fritze\Import\Buchauszug.pdf" -o "C:\Users\Patrick\Documents\Typing-Fritze\Export\Buchauszug.md"
```

Dieser Befehl liest die PDF-Datei im Ordner `Import` und schreibt das Ergebnis als Markdown-Datei in den Ordner `Export`.

### 2. PDF über Python-Modul starten

```powershell
python -m markitdown "C:\Users\Patrick\Documents\Typing-Fritze\Import\Buchauszug.pdf" -o "C:\Users\Patrick\Documents\Typing-Fritze\Export\Buchauszug.md"
```

Diese Variante ist hilfreich, wenn der Befehl `markitdown` nach der Installation nicht direkt in der Shell gefunden wird.

### 3. Gescannte PDF erst mit OCR vorbereiten, dann konvertieren

```powershell
ocrmypdf "C:\Users\Patrick\Documents\Typing-Fritze\Import\Scan.pdf" "C:\Users\Patrick\Documents\Typing-Fritze\Import\Scan-mit-OCR.pdf"
markitdown "C:\Users\Patrick\Documents\Typing-Fritze\Import\Scan-mit-OCR.pdf" -o "C:\Users\Patrick\Documents\Typing-Fritze\Export\Scan.md"
```

Bei gescannten PDFs liegt der Inhalt oft nur als Bild vor. In diesem Fall ist zuerst OCR nötig, damit MarkItDown anschließend den erkannten Text als Markdown ausgeben kann. [web:95]

## Hinweise für die Praxis

- Textbasierte PDFs funktionieren in der Regel deutlich besser als gescannte PDFs.
- Nach der Konvertierung sollte die Markdown-Datei geprüft werden, besonders auf Seitenzahlen, Kopf-/Fußzeilen, Trennstriche und fehlerhafte Zeilenumbrüche.
- Für **Typing-Fritze** ist Markdown meist das bessere Zwischenformat; daraus kann der Text anschließend in das interne JSON-Format der App übernommen werden.

## Typische Probleme

### `markitdown` wird nicht gefunden

Dann hilft oft diese Variante:

```powershell
python -m markitdown "C:\Pfad\zur\Datei.pdf" -o "C:\Pfad\zur\Datei.md"
```

### PDF-Konvertierung funktioniert nicht

Dann fehlt häufig die PDF-Erweiterung. In diesem Fall die Installation prüfen:

```powershell
pip install "markitdown[pdf]"
```

### Schlechte Ergebnisse bei Buchscans

Dann ist meist OCR oder manuelle Nachbearbeitung nötig. Gerade bei Büchern entstehen oft Fehler durch Ligaturen, Silbentrennung, Seitenumbrüche und Randtexte.
