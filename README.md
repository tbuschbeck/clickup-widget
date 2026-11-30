# ClickUp-Widget für Scriptable

iOS-/macOS-Widget, das alle dir zugewiesenen offenen ClickUp-Aufgaben nach Fälligkeit sortiert anzeigt.
Überfällig = rot, heute = orange, ohne Datum = am Ende.

## Aufbau

| Datei | Zweck |
| --- | --- |
| `clickup-widget.js` | Eigentlicher Widget-Code (Modul) – hier wird entwickelt |
| `scriptable/loader.js` | Lade-Skript, das einmalig in Scriptable eingefügt wird |
| `.github/workflows/check.yml` | Syntax-Check bei jedem Push |

Das Lade-Skript holt bei jedem Widget-Update `clickup-widget.js` vom Branch **`stable`**,
speichert ihn lokal und führt ihn aus. Schlägt der Download fehl, läuft die letzte Version weiter.

## Einrichtung (einmalig)

1. [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) installieren.
2. Neues Skript „ClickUp Aufgaben“ anlegen, Inhalt von `scriptable/loader.js` einfügen.
3. Skript einmal in der App starten → ClickUp-API-Token eingeben
   (ClickUp → Einstellungen → Apps → API Token, beginnt mit `pk_`). Das Token liegt in der iOS-Keychain.
4. Scriptable-Widget auf dem Homescreen hinzufügen → Widget bearbeiten → Script: „ClickUp Aufgaben“.
5. Mac (ab macOS Sonoma): Rechtsklick auf den Schreibtisch → Widgets bearbeiten → Scriptable (iPhone).

## Entwicklung und Release

- Entwickelt wird auf `main`.
- Live geht eine Version per Merge `main` → `stable`.
  Die Widgets ziehen sie beim nächsten Update (GitHub cached Raw-Dateien ca. 5 Minuten).
- `VERSION` in `clickup-widget.js` hochzählen – sie steht im In-App-Menü, so siehst du, welche Version läuft.
- Keine Secrets ins Repo: Das API-Token liegt ausschließlich in der Keychain des Geräts.
