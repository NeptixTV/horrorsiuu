# Sicherheitsbericht – Goofy Studio 1.2.0 (mit Nachtrag 1.3.0 am Ende)

Prüfdatum: 20.10.2026 · Geprüft: Quellcode, komplette Git-Historie, Build-Ausgabe (`dist/`), gepacktes Windows-Programm
(`win-unpacked`, `app.asar`), Abhängigkeiten, CI-Workflows. Diese Prüfung wurde sorgfältig gemacht, ist aber **kein
Beweis, dass die App fehlerfrei oder vollständig sicher ist**. Was nicht geprüft werden konnte, steht ausdrücklich in
Abschnitt 4 und 7.

Risikostufen: **Kritisch** – sofort ausnutzbar mit schweren Folgen · **Hoch** – schwerer Schaden möglich, braucht eine
Voraussetzung · **Mittel** – begrenzter Schaden oder schwer auszunutzen · **Niedrig** – geringe Auswirkung / Härtung.

---

## 1. Untersuchte Bereiche

| Bereich | Was genau |
| --- | --- |
| A Persönliche Daten | Alle 204 versionierten Dateien; die vollständige Historie aller 5 Remote-Branches und des PR-Refs; Commit-Autoren; Build-Ausgabe; Inhalt von `app.asar`; Metadaten aller PNG/ICO-Dateien; Logs und Diagnosebericht |
| B Code-Schwachstellen | Electron-Hauptprozess (`main.cjs`), Preload-Brücke, alle IPC-Kanäle (`ipc.cjs`), eigenes `app://`-Protokoll, Navigation, Berechtigungen, CSP, Update-Download/-Installation, Admin-Upload, Token-Speicher, Import von Projekten / Audio / MIDI / Presets / Feed, Renderer-Senken (`innerHTML`, `eval` …), temporäre Dateien, Worker/Worklets |
| C Geheimnisse | Muster für GitHub-, AWS-, Google-, OpenAI-, Slack-Tokens, private Schlüssel, Passwort-Zuweisungen, `.env`/`.pem`/`.key`-Dateien – in Dateien **und** Historie |
| D Abhängigkeiten | `npm audit`, `npm outdated`, Alter neuer Versionen, Lizenzen der ins Programm gebündelten Pakete |
| E Datenschutz / Netzwerk | Alle `fetch`-/Netzwerk-Aufrufe im Code; gemessene Verbindungen von Browser- und Desktop-App über den Proxy; Telemetrie/Crash-Reporting; lokale Speicherorte |
| F Installation / Veröffentlichung | `electron-builder.json`, Installer-Rechte, Inhalt des Pakets, Debug-Reste, Sourcemaps, Fuses, ASAR-Integrität, Signatur, Update-Kette, CI-Rechte, Lizenzhinweise |

## 2. Gefundene Schwachstellen

| # | Stufe (bei Fund) | Befund |
| --- | --- | --- |
| S1 | **Hoch** | `update:install` startete **jede beliebige .exe**, deren Pfad die Oberfläche übergab → Code-Ausführung, falls die Oberfläche kompromittiert ist. |
| S2 | **Hoch** | `gh:upload` konnte **beliebige lokale Dateien** (z. B. Dokumente, Schlüssel) in ein öffentliches GitHub-Release hochladen → Datenabfluss. |
| S3 | **Hoch** | Keine Navigationssperre und keine Absenderprüfung: Hätte eine fremde Seite das Hauptfenster übernommen (Link, Weiterleitung), hätte sie die komplette Desktop-Schnittstelle bekommen (Token benutzen, Downloads, Programme starten). |
| S4 | Mittel | `gh:request` erlaubte mit dem Admin-Token beliebige GitHub-API-Pfade und -Methoden (auch fremde Repos, Konto-Daten, `DELETE`). |
| S5 | Mittel | Update-Download: beliebige github.com-URL, keine Prüfsumme, Dateiname durfte z. B. `version.dll` sein (DLL-Hijacking neben der portablen .exe), vorhersagbarer Pfad im gemeinsamen Temp-Ordner. |
| S6 | Mittel | Web-Version ohne Content-Security-Policy; Feed-Links ungeprüft (eine `javascript:`-URL im Feed wäre in der Web-Version per `window.open` gelaufen). |
| S7 | Mittel | Admin-Token der Web-Version dauerhaft und unverschlüsselt im `localStorage`. |
| S8 | Mittel | Präparierte MIDI-Datei (riesige Zeitabstände, zehntausende Spuren) konnte die App einfrieren und ein riesiges Autosave erzeugen (DoS). |
| S9 | Mittel | CI baute bei **jedem** Push mit Schreibrechten aufs Repository; ein kompromittiertes npm-Paket hätte sie beim `npm ci` nutzen können. |
| S10 | Niedrig | `app://`-Protokoll prüfte den Pfad per `startsWith` ohne Trennzeichen (`dist-andere/…` wäre durchgegangen). |
| S11 | Niedrig | Mikrofon-/MIDI-Rechte ohne Prüfung, welche Seite fragt. |
| S12 | Niedrig | `app:info` gab den vollständigen Programmpfad an die Oberfläche (enthält unter Windows den Benutzernamen). |
| S13 | Niedrig (Datenschutz) | Versteckte Verbindung der Desktop-App zu Google (`redirector.gvt1.com`, Rechtschreib-Wörterbücher) – im Test gemessen. |
| S14 | Niedrig | Electron-Fuses nicht gesetzt (`ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect` wirksam; keine ASAR-Integritätsprüfung). |
| S15 | Niedrig | Debug-Objekt `window.goofy` auch in Release-Builds. |
| S16 | Info | PNG-Dateien enthielten Erstellungszeitstempel; Build-Artefakt `tsconfig.tsbuildinfo` war versioniert; Diagnose-Hinweis versprach „keine persönlichen Daten“, obwohl Kanalnamen vorkommen können. |

Zusätzlich (Stabilität, keine Sicherheitslücke): AudioWorklet-Effekte (Autotune, Voice, Gate) wurden bei jedem
Projektwechsel nie freigegeben – gemessen 5 Worklets + rund 30 weitere Audio-Knoten pro 10 Öffnungen.

## 3. Behobene Probleme

| # | Behebung | Nachweis |
| --- | --- | --- |
| S1 | Nur Dateien, die der Hauptprozess in dieser Sitzung selbst heruntergeladen hat, dürfen gestartet werden. | Electron-Test: `install(beliebige.exe)` → `false`, `install(C:\Windows\…\calc.exe)` → `false` |
| S2 | Upload nur von echten `.exe`-Dateien (MZ-Kopf, Größenlimit), nur mit Release-Dateinamen, nur ins eigene Repo. | Electron-Test: Textdatei → abgelehnt; fremdes Repo → abgelehnt; `version.dll` → abgelehnt |
| S3 | `will-navigate`/`will-redirect` blockiert, keine `<webview>`, neue Fenster nur als https-Link im System-Browser; **jeder** IPC-Aufruf prüft, dass er vom App-eigenen Fenster und Ursprung `app://goofy` kommt. | Electron-Test: Navigation zu example.com → bleibt auf `app://goofy/index.html`; `window.open` → kein neues Fenster |
| S4 | Nur Pfade unter `/repos/NeptixTV/horrorsiuu`, keine `..`, nur GET/POST/PUT/PATCH, Größenlimit. | Electron-Test: fremdes Repo, `/user`, `../`, `DELETE` → abgelehnt; eigenes Repo → 200 |
| S5 | Nur `github.com/NeptixTV/horrorsiuu/releases/download/…`, nur `GoofyStudio-*.exe`, eigener privater Temp-Ordner, **SHA-256-Prüfung** gegen den Feed (der Admin-Upload schreibt die Prüfsumme jetzt automatisch in den Feed), beschädigte Downloads werden gelöscht. Releases aus der CI bekommen zusätzlich `SHA256SUMS.txt`. | Electron-Test: fremdes Repo / DLL → abgelehnt |
| S6 | CSP für die Web-Version (Skripte/Worker nur aus der App, Netzwerk nur App + GitHub-Feed, `object-src 'none'` …); Desktop-CSP verschärft (Oberfläche darf gar nicht mehr ins Netz, alles über den Hauptprozess); Feed-Parser lässt nur `https:`-Links, gültige Versionen und begrenzte Texte durch. | Browser-Test: Worklets, Worker, Feed funktionieren, `fetch(example.com)` blockiert, 0 CSP-Verstöße; Unit-Test mit `javascript:`/`file:`-Links |
| S7 | Web-Token nur noch im `sessionStorage` (weg beim Schließen des Tabs); alte Kopie im `localStorage` wird gelöscht. | Code |
| S8 | MIDI-Import: max. 1000 Takte, 48 Spuren, 200 000 Noten; Dateien > 16 MB abgelehnt. | Unit-Tests mit präparierten Dateien (Note bei Takt 600 000, 120 Spuren) |
| S9 | Build-Job nur Lesezugriff; nur der separate Release-Job bei `v*`-Tags darf schreiben. `ci.yml` explizit nur lesend. | Workflow-Dateien |
| S10 | Pfadprüfung mit Trennzeichen, Host-Prüfung, 400/403/404 statt Absturz. | Electron-Test: `%2e%2e%2f…` → 403, unbekannte Hosts blockiert |
| S11 | Rechte nur für `app://goofy`. | Electron-Test: Mikrofon-/MIDI-Anfrage der App weiterhin erlaubt (Fehler nur „kein Gerät“ im Container) |
| S12 | Programmpfad wird nicht mehr herausgegeben. | Electron-Test: `info()` ohne Pfad |
| S13 | Rechtschreibprüfung in der Desktop-App abgeschaltet. | Proxy-Messung: danach keine Verbindung zu Google mehr |
| S14 | Fuses gesetzt: RunAsNode aus, NODE_OPTIONS aus, `--inspect` aus, **ASAR-Integritätsprüfung an**, App nur aus ASAR, keine `file://`-Sonderrechte, Cookie-Verschlüsselung an. | Windows-Build hier erzeugt und geprüft: Integritäts-Ressource vorhanden und passt zum ASAR-Hash; Fuse-Werte ausgelesen |
| S15 | `window.goofy` nur im Entwicklungsmodus oder nach bewusstem Setzen von `localStorage['goofy-debug']`. | Code |
| S16 | PNG-Metadaten entfernt (Pixel identisch), `tsbuildinfo` aus Git entfernt, Diagnose-Hinweis ehrlich formuliert. | `compare`: 0 abweichende Pixel |
| Leck | Alle Worklet-Prozessoren beenden sich auf eine `dispose`-Nachricht; Effekte und Recorder senden sie beim Entfernen. | 40 Projektöffnungen: Audio-Knoten konstant 321 |

## 4. Noch offene Punkte

| Stufe | Punkt | Empfehlung |
| --- | --- | --- |
| Mittel | **Keine Code-Signatur.** Windows SmartScreen warnt, und Nutzer können nicht prüfen, ob die .exe wirklich von dir ist. | Code-Signing-Zertifikat (OV/EV), Azure Trusted Signing oder (für Open Source) SignPath. Danach `signAndEditExecutable` aktivieren und vor dem Update-Start die Signatur prüfen. |
| Mittel | **Update-Vertrauen hängt an deinem GitHub-Konto.** Wer Konto oder Token übernimmt, kann ein schädliches Update samt passender Prüfsumme an alle verteilen. | 2-Faktor-Anmeldung bei GitHub, Fine-grained Token nur für dieses Repo (nur „Contents: Read and write“), kurze Laufzeit, Token nur auf deinem eigenen PC. Langfristig: signierte Updates (siehe oben). |
| Mittel | **Electron 44.7.0** – es gibt bereits 44.8/44.9 mit Chromium-Korrekturen; diese sind aber erst wenige Tage alt (Lieferketten-Vorsicht: nichts unter 2 Wochen ungeprüft einspielen). | Kurz vor der Veröffentlichung auf den dann aktuellen 44.x-Patch aktualisieren und neu testen. |
| Niedrig | `npm audit`: 8 × moderat (electron-builder-Kette → `@electron/get` → `global-agent` → `roarr` → `sprintf-js`) und 3 × hoch (`braces`/`micromatch` über `vite-plugin-singlefile`). **Nur Build-Werkzeuge**, nichts davon steckt im ausgelieferten Programm; die Angriffe bräuchten von außen gesteuerte Muster/Formatstrings im Build. | `npm audit fix` würde mehrere 0–5 Tage alte Pakete einspielen (u. a. `pkijs` vom Prüftag) – bewusst zurückgestellt. Ab ca. 31.10.2026 aktualisieren und Build erneut prüfen. |
| Niedrig | Unter Linux ohne Schlüsselbund liegt der Admin-Token nur dateigeschützt (0600) statt verschlüsselt. Windows nutzt DPAPI. | Admin-Funktionen nur unter Windows/macOS nutzen. |
| Niedrig | Die CSP erlaubt `style-src 'unsafe-inline'` (React-Inline-Styles). Keine Skript-Ausführung möglich, nur CSS. | Akzeptabel. |
| Niedrig | Das Admin-Fenster („187“) kann jeder öffnen. Schreiben geht nur mit deinem Token – die Sicherheit hängt am Token, nicht am Code. | Akzeptabel; nie einen Token in der App anderer Leute eingeben. |
| Niedrig | Dein GitHub-Name **NeptixTV** und der Repo-Name stehen in der App und in den Paketdaten (nötig für Updates). | Wenn du anonymer veröffentlichen willst: eigene GitHub-Organisation für die App anlegen und Feed/Repo dorthin umziehen. |
| Info | CI-Aktionen sind über Versions-Tags (`@v4`) statt Commit-SHAs eingebunden. | Für maximale Lieferketten-Sicherheit auf SHAs festnageln. |
| Info | Das Projekt hat **keine eigene Lizenzdatei** – rechtlich heißt das „alle Rechte vorbehalten“. | Bewusst eine Lizenz wählen (z. B. MIT, GPL oder proprietär) und `LICENSE` anlegen. Für eine öffentlich erreichbare Web-Version in Deutschland ggf. Impressum/Datenschutzerklärung prüfen (keine Rechtsberatung). |

**Keine bekannten kritischen oder hohen Sicherheitsprobleme sind offen.**

## 5. Persönliche Informationen in Release-Dateien

**Gefunden: keine.** Geprüft wurden alle versionierten Dateien, die komplette Git-Historie aller Branches, die
Commit-Metadaten (alle Commits: `Claude <noreply@anthropic.com>`, keine private E-Mail), `dist/`, das gepackte
`app.asar` und die Bild-Metadaten. Keine E-Mail-Adressen, keine Windows-Benutzerordner, keine absoluten Pfade, keine
internen Server, keine Sourcemaps, keine Debug-Logs. Sichtbar und gewollt: der GitHub-Name `NeptixTV` (Update-Quelle).
Einziger Metadaten-Rest waren Zeitstempel in PNG-Dateien – entfernt. **Nicht lokal geprüft:** die fertige NSIS-Setup.exe
und die portable .exe aus der Windows-CI (sie enthalten dasselbe `app.asar`, der Installer-Rahmen kommt von
electron-builder).

## 6. Abhängigkeiten mit Sicherheitsrisiken

- **Im Programm gebündelt:** react, react-dom, scheduler, zustand, immer (MIT), Schriften Inter und JetBrains Mono
  (SIL OFL 1.1), Electron/Chromium (MIT bzw. BSD u. a.). Für diese meldet `npm audit` **keine** Lücken. Alle Lizenzen
  erlauben die Weitergabe; die vollständigen Texte liegen jetzt automatisch als `THIRD_PARTY_NOTICES.txt` bei
  (Electron/Chromium liefern `LICENSE.electron.txt` und `LICENSES.chromium.html` mit).
- **Nur Build-Werkzeuge:** siehe Abschnitt 4 (11 Meldungen, nicht im Programm).
- Keine verdächtigen oder unnötigen Pakete gefunden: Es gibt keine Laufzeit-`node_modules` im Paket, und die
  Entwicklungsabhängigkeiten sind wenige, bekannte Projekte.

## 7. Tatsächlich durchgeführte Tests

- TypeScript-Typprüfung (strikt) und **72 Unit-Tests** in 13 Dateien, darunter Feed-Bereinigung, präparierte MIDI-Dateien,
  Projekt-Reparatur, Kompatibilität mit einem echten 1.1-Projekt.
- Produktions-Build, Single-File-Build, **Windows-Build** (hier erzeugt) mit Prüfung von Fuses und ASAR-Integrität;
  Inhalt von `app.asar` geprüft.
- **Electron-Angriffstest** gegen jeden IPC-Kanal (16 Fälle), Navigation, `window.open`, Pfad-Traversal,
  Berechtigungen.
- Netzwerkmessung über den Proxy für Browser- und Desktop-App; CSP-Test im Browser und in Electron.
- Geheimnis- und Personendaten-Scan über Dateien und komplette Historie; Bild-Metadaten-Analyse.
- `npm audit`, `npm outdated`, Veröffentlichungsdaten neuer Versionen.
- End-to-End-Tests der Funktionen (Studio, Effekte, Presets, DreamChord, Ideen-Würfel, Notizen, Capture), 8-Minuten-
  Dauertest, 40 bzw. 100 Projektöffnungen, Engine-Neustart, Schutzstufe (Spitzen, Runaway, NaN).
- CI auf GitHub (Linux-CI und Windows-.exe-Build) für alle Pushes: erfolgreich.

**Nicht durchführbar in dieser Umgebung:** die .exe auf einem echten Windows-PC starten (Fuses/Integritätsprüfung zur
Laufzeit, SmartScreen, Installer), echte Audio-Hardware (Kopfhörer, Bluetooth, Gerätewechsel – nur simuliert), ein
echter Update-Durchlauf mit veröffentlichtem Release, macOS.

## 8. Schritte vor einer öffentlichen Veröffentlichung

1. Windows-Build aus der CI auf einem echten PC testen: Installation **ohne** Admin-Rechte, Start, Audio mit Kopfhörern,
   Mikrofon, Projekt speichern/öffnen, Update-Benachrichtigung.
2. Electron auf den dann aktuellen 44.x-Patch heben (Version mindestens 2 Wochen alt), danach Schritt 1 wiederholen.
3. Lizenz für dein Projekt festlegen (`LICENSE`), ggf. Impressum/Datenschutzerklärung für die Web-Version.
4. GitHub absichern: 2-Faktor-Anmeldung, Fine-grained Token nur für dieses Repo, Ablaufdatum setzen.
5. Code-Signatur einrichten (empfohlen; ohne sie warnt Windows).
6. Ab Ende Oktober die Build-Werkzeuge aktualisieren (`npm audit fix`), Build und Tests wiederholen.
7. Ein Release erst über einen Versions-Tag (jetzt `v1.3.0`) erstellen, wenn 1–4 erledigt sind – die App wurde **nicht** veröffentlicht,
   und es wurden keine Tags oder Feed-Einträge erstellt.

**Einschätzung:** Es sind keine bekannten kritischen oder hohen Probleme offen, und alle hier möglichen Prüfungen waren
erfolgreich. Weil der Test auf einem echten Windows-PC (Schritt 1) noch fehlt, ist die App **noch nicht als
veröffentlichungsbereit freigegeben** – nach den Schritten 1–4 ist sie es aus Sicht dieser Prüfung.


---

## Nachtrag 1.3.0 (24.10.2026)

Geprüft wurden alle Änderungen dieser Version (Pro Sounds, eigene Sounds, Beat-Starter, neue Effekte, Titelleiste).
Auch dieser Nachtrag ist **kein Beweis vollständiger Sicherheit**.

**Neue Angriffsfläche und wie sie abgesichert ist**
- **Neuer IPC-Kanal `window:titleBar`** (Farbe der Fenster-Knöpfe): läuft über denselben Absender-Check wie alle
  anderen Kanäle (nur die eigene Seite `app://goofy` im Hauptfenster), nimmt nur zwei Farben im Format `#rrggbb` an
  und wirkt nur unter Windows. Kein Dateizugriff, keine Befehle. Risiko: **Niedrig**.
- **Fensterzustand** (`window-state.json` im App-Datenordner): enthält nur Position, Größe und „maximiert“. Beim
  Laden werden die Werte geprüft (Zahlen, auf einem vorhandenen Bildschirm). Keine persönlichen Daten.
- **Pro Sounds**: werden von der eigenen Herkunft geladen (`app://goofy/sounds/…` bzw. dieselbe Website), es gibt
  **keine neuen Netzwerkverbindungen**; die Content-Security-Policy ist unverändert.
- **Eigene Sounds / Ordner-Import / Drag & Drop**: Dateien kommen nur über den Dateidialog oder Drag & Drop, also
  durch eine Handlung des Nutzers. Die App bekommt dabei keinen Zugriff auf andere Dateien des Ordners als die
  gewählten. Dekodiert wird mit dem Audio-Decoder von Chromium; Grenzen: 80 MB pro Datei, 500 Dateien pro Import.
  Gespeichert wird nur lokal (IndexedDB). Ein Datei-Drop außerhalb eines Ziels öffnet die Datei **nicht** im Fenster
  (Navigation bleibt gesperrt). Risiko: **Niedrig** (Decoder-Fehler in Chromium betreffen alle Browser; Electron
  aktuell halten, siehe Schritt 2 oben).
- **Samples von Dritten**: VS Chamber Orchestra: Community Edition, Lizenz **CC0 1.0** (gemeinfrei). Es wurden nur
  Audiodateien übernommen, kein Code. Quelle (mit Commit), Mitwirkende und der Lizenztext liegen in
  `public/sounds/CREDITS.txt` und `LICENSE-VSCO-2-CE.txt` und stehen zusätzlich in `THIRD_PARTY_NOTICES.txt`. Alle
  anderen Sounds sind mit eigenem Code erzeugt (`scripts/sounds/`). Das Build-Skript nutzt das lokale `ffmpeg`, das
  nicht mit der App ausgeliefert wird.
- **Keine neuen npm-Abhängigkeiten.** `package-lock.json` hat sich nur bei der Versionsnummer geändert.

**Tatsächlich durchgeführt**: Typprüfung, 101 Unit-Tests (u. a. Katalog ↔ Dateien, Zonen, Hi-Hat-Rolls, Projekt-
Doktor für Pro-Kanäle, Beat-Starter für alle Genres, Sound-Erkennung), Browser-Tests (Beat-Starter, Drum Machine,
Roll-Pinsel, eigene Auswahllisten, Tooltips, Kontextmenü, Datei-Drop, Export aller Genres ohne NaN und ohne
Übersteuern, CPU-Last), Electron-Start unter Linux (Pro Sounds über `app://`, dunkles System-Theme, Fensterzustand).

**Nicht geprüft werden konnte**: die neue Titelleiste auf einem **echten Windows-PC** (die Windows-Knöpfe werden vom
System über die App gelegt; falls dort Platz fehlt, ist rechts ein Rand von 140 px reserviert) und der Klang auf
echten Lautsprechern/Kopfhörern – die Sounds wurden über Messwerte (Pegel, Spektrum, Loop-Übergänge) geprüft, nicht
durch Anhören.

**Einschätzung**: keine bekannten kritischen oder hohen Probleme. Die Freigabe für eine Veröffentlichung hängt
weiterhin an Schritt 1–4 oben (vor allem dem Test auf einem echten Windows-PC).

## Nachtrag 1.3.1 (30.10.2026)

Neu ist nur der **Papierkorb für Projekte**. Auch dieser Nachtrag ist **kein Beweis vollständiger Sicherheit**.

- Alles bleibt lokal in derselben IndexedDB (neuer Speicherbereich `trash`, Datenbank-Version 3). Keine neuen
  Netzwerkverbindungen, keine neuen IPC-Kanäle, keine neuen npm-Abhängigkeiten.
- **Datenaufbewahrung**: Gelöschte Projekte bleiben 30 Tage im Papierkorb und werden danach zusammen mit ihren
  Backups entfernt. Das ist eine bewusste Änderung: Vorher war „Delete“ für das Projekt sofort endgültig (die Backups
  blieben allerdings unbegrenzt liegen). Wer etwas sofort entfernen will, nutzt „Delete for good“ oder „Empty trash“.
- Projekte, die vor 1.3.1 gelöscht wurden und noch Backups hatten, erscheinen beim ersten Start wieder im Papierkorb.
- Ein beschädigtes Datum im Papierkorb löscht nie etwas (es wird dann einfach behalten).

**Tatsächlich durchgeführt**: Typprüfung, 106 Unit-Tests (5 neue für die Papierkorb-Regeln), Browser-Test des
Updates von der 1.3.0-Datenbank (gelöschtes Projekt aus Backups gefunden, wiederhergestellt und geöffnet; Projekt in
den Papierkorb verschoben; Eintrag nach 31 Tagen samt Backups entfernt; nach Neustart kommt nichts zurück; keine
Fehler in der Konsole). **Nicht geprüft**: das Update auf einem echten Windows-PC mit echten Daten.

## Nachtrag 1.3.2 (07.11.2026)

Neu: Fade-Punkte an Clips und Leistungsverbesserungen der Oberfläche. Keine neuen Netzwerkverbindungen, keine neuen
IPC-Kanäle, keine neuen Abhängigkeiten, kein neuer Speicher. Fades werden beim Laden weiterhin geprüft (0–600 s).
Auch dieser Nachtrag ist **kein Beweis vollständiger Sicherheit**.

**Tatsächlich durchgeführt**: Typprüfung, Unit-Tests (neu: Fades von Pattern-Clips), Browser-Tests (Fade-Punkte
ziehen, Rückgängig/Wiederholen, Doppelklick, Begrenzung auf die Clip-Länge, Export mit Fades für Audio- und
Pattern-Clips), Leistungsmessung beim Abspielen. **Nicht geprüft**: auf einem echten Windows-PC.

## Nachtrag 1.3.3 (08.11.2026)

Änderungen gegen Stottern. Auch dieser Nachtrag ist **kein Beweis vollständiger Sicherheit**.
- **Neue Chromium-Schalter** in der Desktop-App: `disable-renderer-backgrounding`,
  `disable-background-timer-throttling`, `disable-backgrounding-occluded-windows`,
  `disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling`. Sie betreffen nur Zeitsteuerung und
  Priorität, keine Sicherheitsfunktionen (Sandbox, Kontext-Isolation, CSP bleiben unverändert).
- **Prozess-Priorität (nur Windows):** Die Seite mit der Audio-Engine und Chromiums Audio-Dienst bekommen
  „höher als normal“ (`PRIORITY_ABOVE_NORMAL`, keine Echtzeit-Priorität, keine Adminrechte). Schlägt das fehl,
  bleibt die normale Priorität. Andere Programme werden dadurch nicht ausgebremst, nur bevorzugt behandelt.
- Keine neuen IPC-Kanäle, keine neuen Netzwerkverbindungen, keine neuen Abhängigkeiten.

**Tatsächlich durchgeführt**: Typprüfung, Unit-Tests, 10-Minuten-Dauertest, Test mit gebremster CPU, Migrationstest
der Puffer-Einstellung, Start der Desktop-App unter Linux (Schalter aktiv, Abspielen ohne Fehler). **Nicht geprüft**:
Windows (Priorität und Verhalten mit verdecktem Fenster).

## Nachtrag 1.4.0 (03.12.2026)

Neu: Sample Lab, Pro Sampler, Stotter-Check. Auch dieser Nachtrag ist **kein Beweis vollständiger Sicherheit**.
- **Sample Lab** verarbeitet Audiodaten nur lokal; die Berechnung läuft in einem Web-Worker, der aus einer
  `blob:`-URL geladen wird (wie schon der Song Splitter – die CSP erlaubt `worker-src 'self' blob:`). Keine neuen
  Netzwerkverbindungen, keine neuen Abhängigkeiten, keine neuen IPC-Kanäle.
- Dateien kommen weiterhin nur über Dateidialog oder Drag & Drop in die App (gleiche Grenzen wie beim Import).
- Neue Sampler-Felder werden beim Laden geprüft (Bereiche, Slices nur Zahlen zwischen 0 und 1, höchstens 127).
- **Stotter-Check / Bericht:** bleibt lokal; „Copy report“ legt nur Text in die Zwischenablage. Neu im Bericht:
  Anzahl CPU-Kerne, ungefährer Arbeitsspeicher (vom Browser gerundet), Puffer-Einstellung und Stotter-Momente mit
  Umständen (Anzahl Stimmen/Kanäle/Effekte, ob das Fenster vorne war). Keine Datei- oder Gerätenamen.

**Tatsächlich durchgeführt**: Typprüfung, Unit-Tests (u. a. Strecken/Tonhöhe mit Frequenzmessung, Schlag- und
Tempo-Erkennung, Magic-Enhance-Entscheidungen, Sampler-Bereiche und Reparatur alter Einstellungen), Browser-Tests
(Sample Lab komplett mit Datei-Dialog, Ziehen zum Strecken, Chops → Pads/Tasten mit Export, alle Enhance-Presets,
Stotter-Check). **Nicht geprüft**: auf einem echten Windows-PC.

## Nachtrag 1.4.1 (03.12.2026)

Audio-Test und einfache Engine. Auch dieser Nachtrag ist **kein Beweis vollständiger Sicherheit**.
- Zusätzliche Chromium-Schalter: `disable-features=…,UseEcoQoSForBackgroundProcess` und
  `enable-features=AudioWorkletThreadRealtimePriority` – nur Zeitsteuerung/Priorität, keine Sicherheitsfunktion
  betroffen. Unbekannte Funktionsnamen ignoriert Chromium.
- Einfache Engine: ohne AudioWorklets fehlt beim Live-Ton der Schutz-Worklet (NaN-/Feedback-Erkennung, Limiter);
  stattdessen arbeitet wie bisher ohne Worklets ein schneller Kompressor als Limiter. Die Lautstärke-Grenze der
  Ausgabe bleibt, die automatische Stummschaltung bei Rückkopplung entfällt in diesem Modus.
- Keine neuen Netzwerkverbindungen, IPC-Kanäle oder Abhängigkeiten.

**Tatsächlich durchgeführt**: Typprüfung, Unit-Tests (Auswahlregel des Audio-Tests), Browser-Test (einfache
Engine spielt und exportiert, Aufnahme schaltet die volle Engine ein, Audio-Test mit allen 8 Varianten, Ergebnis
im Bericht). **Nicht geprüft**: auf dem Windows-PC mit den Aussetzern – genau dafür ist der Test da.

## Nachtrag 1.4.2 (04.12.2026) – erste Veröffentlichung

- **Veröffentlichung:** Auf ausdrücklichen Wunsch des Eigentümers wird diese Version als GitHub-Release `v1.4.2`
  veröffentlicht und in den Update-Feed eingetragen (künftige Versionen ebenfalls, so vom Eigentümer freigegeben).
  Das Repository ist öffentlich – die .exe-Dateien sind damit für jeden herunterladbar.
- **Electron 44.7.0 → 44.11.5** (Patch-Version, 15 Tage alt). Schritt 2 aus Abschnitt 8 erledigt.
- **Update-Weg:** Feed nur über HTTPS von GitHub; Download nur von `https://github.com/NeptixTV/horrorsiuu/releases/download/…`,
  Dateiname nach festem Muster, Größe begrenzt, SHA-256 aus dem Feed wird geprüft (bei Abweichung wird die Datei
  gelöscht), gestartet wird nur eine Datei, die die App in derselben Sitzung selbst geladen hat.
- **Offen (vom Eigentümer bewusst in Kauf genommen):** keine Code-Signatur (Windows-SmartScreen warnt beim Start der
  .exe), keine `LICENSE`-Datei (ohne Lizenz gilt: alle Rechte vorbehalten), ein vollständiger Update-Durchlauf auf
  einem echten Windows-PC ist noch nicht getestet (er passiert beim ersten Update der Nutzer).
- Keine bekannten kritischen oder hohen Sicherheitsprobleme offen. **Kein Beweis vollständiger Sicherheit.**

## Nachtrag 1.4.3 (04.12.2026)

Ausgabegerät wird beim Start direkt geöffnet statt umgeschaltet; der Audio-Test vergleicht auch das
Windows-Standardgerät. Der Bericht nennt nur die Art des Ausgabegeräts (Standard, gewählt, Bluetooth, USB,
„Headset im Anrufmodus“), keinen Gerätenamen. Keine neuen Netzwerkverbindungen, IPC-Kanäle oder Abhängigkeiten.
**Kein Beweis vollständiger Sicherheit.** Nicht geprüft: auf dem betroffenen Windows-PC.

## Nachtrag 1.4.4 (04.12.2026)

Die in 1.3.3/1.4.1 hinzugefügten Chromium-Schalter (`disable-renderer-backgrounding`,
`disable-background-timer-throttling`, `disable-backgrounding-occluded-windows`, `disable-features=…`,
`enable-features=AudioWorkletThreadRealtimePriority`) und das Anheben der Prozess-Priorität unter Windows sind
wieder entfernt – sie haben das Stottern verursacht, nicht behoben. Keine davon war eine Sicherheitsfunktion;
die Sicherheitseinstellungen (Sandbox, Kontext-Isolation, CSP, Navigations- und Berechtigungs-Sperren) sind
unverändert. Keine neuen Netzwerkverbindungen, IPC-Kanäle oder Abhängigkeiten. **Kein Beweis vollständiger
Sicherheit.** Nicht geprüft: die fertige 1.4.4 auf dem betroffenen Windows-PC.

## Nachtrag 1.5.0 (07.12.2026)

Sample Flip und Beat Extend arbeiten **nur lokal**: Analyse (Tempo, Tonart, Chops), Strecken, Stem-Trennung und
Umordnen laufen in Web-Workern bzw. im Browser-Prozess der App; es gibt keine neuen Netzwerkverbindungen,
IPC-Kanäle, Berechtigungen oder Abhängigkeiten. Neue Klänge (gestrecktes Sample, Varianten, Melodie-Stems) werden
wie andere Projekt-Sounds nur in der lokalen Projektdatenbank gespeichert. Die Worker werden wie bisher als
`blob:`-Worker geladen (bereits von der CSP erlaubt). **Kein Beweis vollständiger Sicherheit.**
**Tatsächlich durchgeführt:** Typprüfung, Unit-Tests (Tonart, Chops, Flip-Planer, gültige Projekte in allen 7 Genres,
Variation, Intro/Fill/Outro/Song, Audio-Varianten), Browser-Tests (Flip einer Soul-Phrase, eines Drum-Loops und eines
ganzen Beats, Öffnen als neuer Beat, Speichern, Hinzufügen zum Projekt; Beat Extend per Rechtsklick für Pattern- und
Audio-Teile, Rückgängig). **Nicht geprüft:** auf einem echten Windows-PC und mit echten Samples des Nutzers.

## Nachtrag 1.5.1 (07.12.2026)

Nur eine einmalige Rücksetzung lokaler Ton-Einstellungen (Ausgabegerät, Puffer, Abtastrate, Engine, Vorlauf,
Limiter/Schutz, Meter-Rate) auf Standardwerte und ein Hinweistext. Keine neuen Netzwerkverbindungen, IPC-Kanäle,
Berechtigungen oder Abhängigkeiten. **Kein Beweis vollständiger Sicherheit.** Nicht geprüft: auf dem betroffenen PC.

## Nachtrag 1.5.2 (07.12.2026)

Eigene Sounds werden nur noch bei Bedarf aus der lokalen Datenbank gelesen; die Info-Tabelle (`assetMeta`) speichert
zusätzlich Länge und Kategorie. Der Diagnose-Bericht enthält neu nur Zahlen (Anzahl/Größe der eigenen Sounds,
Audio im Speicher, Kanäle/Clips/Patterns/Effekte des Projekts) – keine Datei- oder Sound-Namen. Keine neuen
Netzwerkverbindungen, IPC-Kanäle, Berechtigungen oder Abhängigkeiten. **Kein Beweis vollständiger Sicherheit.**

