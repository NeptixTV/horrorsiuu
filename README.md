<p align="center">
  <img src="public/icons/icon-192.png" width="120" alt="Goofy Studio Logo" />
</p>

<h1 align="center">Goofy Studio</h1>
<p align="center"><b>Eine vollständige Digital Audio Workstation (DAW) im Browser</b><br/>
Step-Sequencer · Playlist · Piano Roll · Mixer · Effekte · Synthesizer · Drum Machine · Mikrofon-Aufnahme · Pitch Correction</p>

---

## Neu in Version 1.5.2

**„My Sounds“ werden erst geladen, wenn man sie benutzt.** Bis 1.5.1 hat Goofy Studio beim Start **jeden** eigenen
Sound (importierte Samples und Sample-Packs) komplett entpackt in den Arbeitsspeicher geladen – beim Lesen sogar
kurz dreifach. Mit einer großen Sound-Sammlung sind das Gigabytes; dann wird der Speicher knapp, Windows lagert aus
und der Ton bricht ab – auch ohne Abspielen. Die Test-Version „ohne Tricks“ hatte eine leere Sammlung (eigene Daten)
und lief deshalb sauber. Jetzt lädt der Start nur Namen, Längen und Kategorien; der Klang selbst wird beim
Vorhören, Ziehen, im Sampler, im Sample Lab oder beim Export geladen (in etwa 0,1 s). Einträge älterer Versionen
werden einmalig ergänzt (ein Sound nach dem anderen, nie alle zugleich).
Der Diagnose-Bericht nennt jetzt Anzahl und Größe der eigenen Sounds, das Audio im Speicher und die Größe des
Projekts. **Nicht geprüft:** auf dem betroffenen PC – ob dort wirklich die Sound-Sammlung die Ursache war.

## Neu in Version 1.5.1

**Ton wie in der sauberen Test-Version.** Der Ton-Code von 1.5.0 ist identisch mit der Test-Version „1.4.3 ohne
Tricks“, die auf dem stotternden PC sauber lief – nur die zwei neuen Funktionen kamen dazu. Der verbleibende
Unterschied: Die Test-Version hatte einen eigenen Namen und startete mit **frischen Einstellungen**, das normale
Goofy Studio übernahm die alten (vor allem ein ausgewähltes Ausgabegerät). 1.5.1 setzt deshalb einmalig alle
Einstellungen des Ton-Wegs auf genau die Werte der Test-Version zurück: Ausgabegerät „System default“, Puffer
„Most stable“, Abtastrate automatisch, volle Engine, Vorlauf 200 ms, Auto-Stabilisierung, Limiter/Schutz an,
Meter 60 fps. Projekte, Aussehen und alle anderen Einstellungen bleiben. In den Audio-Einstellungen steht jetzt ein
Hinweis, dass „System default“ empfohlen ist. **Nicht geprüft:** auf dem betroffenen PC.

## Neu in Version 1.5.0

**Sample Flip – aus einem Sample wird ein fertiger Beat.** Sample Lab → Tab **Flip ✨** (Loops und Phrasen öffnen
direkt dort): Stil wählen (Trap, Drill, Boom Bap, Lo-Fi, House, Phonk, Afrobeats), Tonhöhe wie bei einer Platte,
Chop-Länge – **Flip it**. Goofy Studio
- erkennt Tempo und **Tonart** (Chromagramm + Krumhansl-Profile; ein Klang ohne klare Töne – reine Drums – bekommt
  die typische Tonart des Genres, ein ganzer gesampelter Beat behält seine eigene),
- passt Drum-Loops ans Tempo an (höchstens ±30 %), Melodien nur, wenn das Tempo nah ist (sonst werden die Chops
  einzeln gespielt, ohne Klangverlust durch Strecken),
- schneidet an den Anschlägen, wählt die lautesten und tonartpassenden Chops und baut daraus zwei eingängige
  4-Takt-Phrasen (Frage – Antwort – Frage – Schluss mit Stutter),
- legt eine 808 / Bass darunter, deren Grundton Takt für Takt den Akkorden des Samples folgt, dazu Drum-Kit und
  Groove des Genres, Riser + Snare-Roll in die Drops, Impacts, Mixer-Ketten (Low-Cut fürs Sample, Pump unter der Kick)
  und ein Arrangement: Intro · Drop · Break · Drop 2 · Outro.
Der Drop läuft sofort als Vorschau; **Another flip** würfelt aus denselben Chops eine neue Version. Danach **Open as
new beat** (neues Projekt) oder **Add flip to this project** (Sampler mit den Chops + Patterns „Flip A / B“ im Tempo
des Songs).

**Beat Extend – aus einem kurzen Teil wird mehr.** Rechtsklick auf einen Clip in der Playlist → **✨ Beat Extend**.
Der „Teil“ ist alles, was in diesem Zeitraum auf allen Spuren läuft:
- **Similar part after it:** Variation – Kick-Auftakte und verschobene Off-Beat-Kicks, Snare-Ghost-Notes, Hi-Hat-Rolls
  und Akzente, Melodie innerhalb der Tonart verändert (Taktanfänge bleiben), 808-Slides; Akkorde bleiben gleich.
- **Clean intro before it:** 4 Takte nur Melodie/Akkorde (einblendend), Riser, der genau auf dem Beat endet,
  Snare-Roll und Impact. Der Rest des Songs rückt nach hinten.
- **Fill at the end:** letzter Takt mit Snare-Roll, Hat-Rolls, Kick und 808 setzen auf dem letzten Schlag aus.
- **Outro after it:** 4 Takte Melodie, die ausblendet.
- **Make a whole song from it:** Intro · Teil A · Variation B · Break · A · B (mit Fill) · Outro, mit Markern.
Funktioniert auch mit **Audio**: Variation durch Umordnen der 1/8-Stücke (Schläge 1 und 3 bleiben), Intro/Outro aus
der Melodie ohne Drums (Stem-Trennung), Stutter-Fill. Alles in **einem** Rückgängig-Schritt (Strg+Z).

## Neu in Version 1.4.4

**Stottern behoben – die „Anti-Stotter“-Tricks waren der Grund.** Mit Test-Versionen (alte Versionen als
getrennte Programme mit eigenen Daten) wurde auf dem betroffenen Windows-PC gesucht, ab wann es stottert. Eine
1.4.3 **ohne** die Chromium-Schalter und die erhöhte Prozess-Priorität aus 1.3.3 spielte dort sauber. Deshalb läuft
die Desktop-App jetzt wieder wie 1.0 – 1.3.2: keine zusätzlichen Chromium-Schalter (außer Autoplay), keine
geänderten Prozess-Prioritäten. Alle Features bleiben.
Puffer, Vorlauf und Engine, die die automatische Stotter-Reparatur hochgedreht hatte, werden einmalig auf die
Standardwerte zurückgesetzt (die in der Test-Version sauber liefen); das gewählte Ausgabegerät bleibt.
**Nicht geprüft:** die fertige 1.4.4 auf dem betroffenen PC mit dem dort gewählten Ausgabegerät (die Test-Version lief
mit frischen Einstellungen).

## Neu in Version 1.4.3

**Ausgabegerät ohne Umschalten:** Der zweite Stotter-Bericht zeigte Aussetzer in **allen 8** Test-Varianten (volle
und einfache Engine, jede Puffergröße) – also nicht an der Engine, sondern an etwas, das alle gemeinsam hatten:
Ein in Goofy Studio ausgewähltes Ausgabegerät wurde bisher erst nach dem Start per `setSinkId` auf den laufenden
Ton umgeschaltet (Start auf dem Windows-Standardgerät, dann Wechsel; bei anderer Abtastrate des Geräts mit
Umrechnung). Jetzt wird der Ton **direkt auf dem gewählten Gerät** geöffnet (`new AudioContext({ sinkId })`);
ein Gerätewechsel startet den Ton neu, statt ihn umzuleiten. Fehlt das Gerät, spielt die App über den Standard.
Der Audio-Test probiert zusätzlich das **Windows-Standardgerät** aus und nimmt es, wenn es besser ist. Bericht und
Stotter-Notizen nennen die Art des Ausgabegeräts (Standard / gewählt / Bluetooth / USB) – ohne Gerätenamen.

## Neu in Version 1.4.2

**Updates direkt in der App:** Ab dieser Version werden neue Versionen als GitHub-Release veröffentlicht und in den
Update-Feed (Branch `goofy-feed`) eingetragen. Jede installierte Goofy-Studio-App (ab 1.2) prüft beim Start den
Feed, zeigt „Update verfügbar“ mit den Neuerungen und lädt mit „Download & update“ die passende Datei (Installer oder
portable .exe). Vor dem Start wird die Datei per SHA-256-Prüfsumme kontrolliert; nur Release-Dateien dieses
Repositorys werden angenommen. Abschalten: Einstellungen → Privacy & updates.
Außerdem: Electron 44.7.0 → 44.11.5 (Sicherheits-Updates von Chromium).

## Neu in Version 1.4.1

**Stottern – Audio-Test statt Raten.** Ein Stotter-Bericht von einem Windows-PC (12 Kerne, 16 GB) zeigte
Aussetzer der Soundkarte im Sekundentakt – auch bei **gestopptem** Song, 0 Stimmen, 0 Effekten und fast keiner
Last, mehr davon, wenn ein anderes Fenster vorne war, und unverändert mit dem größten Puffer (250 ms). Die
Ursache liegt also nicht an zu wenig Rechenleistung, sondern daran, wie Chromium/Windows den Ton ausliefern.
- **Einfache Audio-Engine** (Einstellungen → Performance → Engine → „Simple“): ohne AudioWorklets auf dem
  Live-Ton, Chromium rechnet den Ton dann direkt im Takt der Soundkarte statt in einem zweiten Thread. Punch,
  Lo-Fi, Autotune, Gate und True-Peak sind beim Abspielen aus (Exporte behalten sie), Aufnehmen schaltet die
  volle Engine von selbst ein.
- **„Find the best audio setting“** (Einstellungen → Diagnostics): probiert 8 Varianten (volle/einfache Engine ×
  Puffergrößen) je ein paar Sekunden aus, zählt die Aussetzer und behält die beste. Die Ergebnisse stehen im Bericht.
- Desktop-App: Windows-Effizienzmodus (EcoQoS) für Hintergrundprozesse aus, AudioWorklet-Thread mit
  Echtzeit-Priorität. *(In 1.4.4 wieder entfernt – siehe oben.)*
- Die Auto-Stabilisierung schlägt den Test vor, wenn selbst der größte Puffer nicht hilft.

## Neu in Version 1.4.0

**Sample Lab** (File → „Sample Lab…“, in „My Sounds“, Rechtsklick auf einen Audio-Clip oder im Sampler):
- **Strecken & Tonhöhe:** Sample am ⇔-Griff länger/kürzer ziehen, ohne dass sich die Tonhöhe ändert; Tonhöhe
  ändern, ohne dass sich die Länge ändert; „1/2/4/8 Takte“ und „Sync to song tempo“ (Tempo wird erkannt).
  Drei Verfahren: *Beats* (WSOLA, Drums bleiben knackig), *Melodic* (Phase-Vocoder mit Phase-Locking, für Vocals,
  Keys, 808), *Ambient* (Paulstretch, ×4–×8 endlose Flächen); *Auto* hört vorher hin.
- **Chop:** nach Schlägen (Transienten-Erkennung), in gleiche Teile, im Beat-Raster oder von Hand; Chops →
  Drum-Pads (mit Pattern, das den Original-Groove nachbaut), Chops → Tasten (ein Sampler, C3 = Chop 1 …, mit
  Pattern), „Flip“ (Chops neu mischen), Chops → My Sounds.
- **Enhance:** *Magic Enhance* analysiert den Sound (Wummern, Matsch, dumpfe/scharfe Höhen, Punch, Stereo,
  Lautstärke) und korrigiert nur, was es findet – und sagt, was es gemacht hat. Dazu Hit harder, Warm & thick,
  Bright & clear, Wide, Dark & moody, Lo-Fi vinyl, Telephone, Big space, Slowed + reverb, Reverse swell, Ambient
  stretch, Stutter, Clean up. Alles mit Rückgängig/Wiederholen und A/B-Vergleich; das Original bleibt unverändert,
  bis man speichert.
- Die rechenintensiven Schritte laufen in einem Hintergrund-Thread (die App friert nicht ein).

**Pro Sampler:** Start-, End- und Loop-Marker direkt in der Wellenform ziehen, ADSR, Tone, Velocity, Mono/Glide,
One-shot, Auto-chop (jede Taste spielt den nächsten Chop). Alte Projekte klingen unverändert.

**Stotter-Check:** Jeder Aussetzer der Soundkarte, jede verspätete Note und jedes Einfrieren des Fensters beim
Abspielen wird mit Umständen notiert (Statusleiste „Stutter noted“, Einstellungen → Diagnostics → Stutter check,
„Copy report“).

## Neu in Version 1.3.3

**Gegen Stottern** (gemessen und behoben, nicht nur vermutet):
- **Regler-Glättung hielt die Audio-Engine dauerhaft beschäftigt:** Jede Lautstärke-/Pan-/Effekt-Änderung lief als
  „nie endende“ Annäherung (setTargetAtTime). Solange die läuft, rechnet Chromium den Wert für jedes einzelne Sample
  und alle Bausteine dahinter verlassen ihren schnellen Weg – im Test doppelte Arbeit für diese Stufen. Jetzt wird
  der Wert nach dem Übergang festgesetzt.
- **Stabilster Puffer als Standard:** „Most stable“ statt „Balanced“. Wer den alten Standard hatte, wird einmalig
  umgestellt; selbst gewählte Puffer bleiben. Wer live auf einem Keyboard spielt, kann in Einstellungen →
  Performance wieder „Balanced“ wählen.
- **Automatische Stabilisierung reagiert auch auf vereinzeltes Stottern:** vorher erst bei 3 Aussetzern in 20 s,
  jetzt auch bei 2 Aussetzern in 5 Minuten (bzw. 3 verspäteten Momenten in 3 Minuten beim Scheduler).
- **Desktop-App (Windows):** Chromium drosselt die App nicht mehr, wenn ein anderes Fenster davor ist (keine
  Hintergrund-Drosselung, keine Verdeckungs-Erkennung), und die Prozesse, die den Ton machen (Seite mit der
  Audio-Engine und Chromiums Audio-Dienst), laufen mit „höher als normal“-Priorität. *(In 1.4.4 wieder entfernt – siehe oben.)*

Getestet: 10 Minuten Dauer-Abspielen mit Bearbeiten (kein Anstieg von Speicher oder Audio-Bausteinen), langsamer PC
simuliert (6-fach gebremst: kein verspäteter Ton), Desktop-App unter Linux. Nicht getestet: echter Windows-PC.

## Neu in Version 1.3.2

**Fade-Punkte an Clips:** Jeder Sound- und Beat-Clip in der Playlist hat oben links und oben rechts einen Punkt.
Daran ziehen = einblenden bzw. ausblenden; Doppelklick auf den Punkt entfernt den Fade. Beide Fades zusammen sind nie
länger als der Clip. Audio-Clips blenden ihre Lautstärke, Beat-(Pattern-)Clips spielen ihre Noten zum Rand hin
leiser (lang gehaltene Töne werden dabei nicht mitten im Ton leiser). Die Fades stehen auch in den Clip-Einstellungen
und gelten beim Export genauso.

**Flüssiger bei langen Beats:** Beim Abspielen wurde bisher in jedem Bild das ganze Fenster neu gezeichnet (die
Zeitanzeige ersetzte 60-mal pro Sekunde ihren Text, die Playlist-Abspielmarke und das Lineal wurden ständig neu
gemalt, Einblend-Animationen hielten große Bereiche in Dauer-Neuzeichnung). Jetzt bewegt sich nur noch die
Abspielmarke; Anzeigen zeichnen nur, wenn sich wirklich etwas ändert. Gemessen mit einem 192-Takte-Beat und 4-fach
gebremster CPU: Hauptthread beim Abspielen ca. 20 % statt 83 % ausgelastet, Neuzeichnen ~30 statt ~960 ms pro
5 Sekunden.

## Neu in Version 1.3.1

**Papierkorb für Projekte:** Gelöschte Projekte landen nicht mehr sofort im Nichts, sondern im Papierkorb
(„Open project“ → Tab „Trash“ oder *File → Trash (deleted projects)…*). Dort kann man sie **30 Tage lang
wiederherstellen**; danach werden sie samt ihren Backups endgültig entfernt. „Delete for good“ bzw. „Empty trash“
löscht sofort. Projekte, die vor diesem Update gelöscht wurden, holt die App aus ihren automatischen Backups zurück
in den Papierkorb – das klappt nur, wenn für das Projekt mindestens ein Backup existiert (automatische Backups
sind standardmäßig an). Das gerade geöffnete Projekt lässt sich nicht löschen, weil es sonst beim nächsten
Autosave wieder auftauchen würde.

## Neu in Version 1.3.0

**Neuer Beat mit einem Klick** (Strg + B oder „New Beat“ oben): Genre wählen – Trap, Drill, Boom Bap, Lo-Fi, House,
Phonk oder Afrobeats – und es entsteht ein fertig abgemischter Beat: Pro-Drum-Kit mit Groove, 808 auf der Kick
(mit Slides), Akkorde und Melodie aus dem Ideen-Würfel, gemeinsamer Hall-Bus, Master-Kette und ein kleines
Arrangement (Intro, Drop, Break, Drop). Alles bleibt frei bearbeitbar.

**Pro Sounds** – 73 neue Sounds, die alten bleiben erhalten:
- **Echte Aufnahmen** (VS Chamber Orchestra: Community Edition, CC0): Upright Piano mit 3 Anschlagstufen,
  Kirchenorgel, Glockenspiel, Marimba, Harfe, Violinen und Celli (lang, staccato, pizzicato), Flöte, Trompete,
  Hörner und echte Percussion (Congas, Claves, Cowbell, Tamburin, Triangel, Shaker, Woodblock …).
- **Für Beats gebaut** (eigene Synthese, 4-fach überabgetastet): 9 Kicks, 6 Snares, Claps, Rims, Hi-Hats, Open Hats,
  Becken, 808-Toms und -Cowbells, 4 808-Bässe und Sub, E-Piano, Music Box, Supersaw-Pluck, Pad, FX.
- Neuer Kanaltyp **Pro Sound**: Velocity-Layer, Round Robin, nahtlose Sustain-Loops, Ton/Drive, **808 Mono + Glide**
  (überlappende Noten gleiten), Choke (geschlossene Hi-Hat stoppt die offene). Sounds laden erst, wenn sie gebraucht
  werden, und auch beim Export.

**Beats einfacher**
- 7 **Drum-Kits** mit Starter-Groove und 808-Linie – Doppelklick im Browser oder „Kits“ in der Drum Machine.
- **Hi-Hat-Rolls** (×2, ×3, ×4, ×6, ×8 pro Step): Roll-Pinsel in der Drum Machine, Alt + Klick auf einen Step,
  🎲 an der Hi-Hat-Zeile für zufällige Trap-Hats.
- Drum Machine mit 16 Pads: Sound pro Pad mit ◀ ▶ durchschalten, Sounds/Dateien auf Pads ziehen, eigene Sounds wählen.
- Neue Kanäle bekommen immer einen eigenen Mixer-Insert (es wird bei Bedarf einer angelegt).

**Neue Effekte**: Clipper, Sidechain Pump (duckt bei jeder Kick – exakt, auch beim Export), Multiband „OTT“,
Punch (Transient Shaper), Lo-Fi Crusher; Limiter mit „True Peak“-Modus (alte Projekte klingen unverändert).
Fertige Ketten: Hard Trap Master, Drum Bus Punch, 808 Grit, Sidechain Pump, Lo-Fi Beat/Keys, Sad Piano, Dark Bells,
Wide Pad, Phonk Cowbell, Telephone Melody.

**Eigene Sounds ganz einfach**: WAV/MP3/OGG/FLAC/M4A/AIFF-Dateien oder einen ganzen Sample-Pack-Ordner irgendwo
ins Programm ziehen (oder „Add sound files…“ / „Add a whole folder…“). Sie werden zugeschnitten, automatisch als
Kicks, Snares, 808s, Hi-Hats, Loops, Vocals … einsortiert (Dateiname, Ordnername oder Klang), bekommen Grundton
bzw. Tempo und stehen in **My Sounds** in jedem Projekt bereit. Doppelklick: Drums werden ein Pad, Melodisches ein
spielbares Instrument, Loops kommen in die Playlist.

**Wie ein richtiges Programm**: dunkle Titelleiste mit Menüleiste in der Windows-App (statt der weißen
Systemleiste), Auswahllisten und Tooltips im Stil der App, kein Browser-Kontextmenü (Textfelder haben ein eigenes),
kein versehentliches Seiten-Zoomen (Strg + / − / 0 ändern die Oberflächengröße), das Fenster merkt sich Größe und
Position, dunkle System-Dialoge.

## Neu in Version 1.2.0

**Audio-Stabilität (der große Fix)**
- Behoben: Knistern/Stottern, plötzliche starke Verzerrung, „kaputte“ Geräusche und Kopfhörer, die in der App
  verstummen. Ursachen waren u. a. ein Delay-Rückkopplungsfilter mit Resonanzspitze (Feedback konnte sich endlos
  aufschaukeln), Nachhol-Schübe des Schedulers nach Rucklern, ungültige Werte (NaN), die die Wiedergabe anhielten,
  ein offen gebliebenes Mikrofon (Bluetooth-Kopfhörer springen dann in den schlechten Telefonmodus) und Audiodaten,
  die beim Öffnen vieler Projekte nie freigegeben wurden.
- Neue **Schutzstufe vor dem Ausgang**: entfernt ungültige Samples, Brickwall-Limiter mit Look-ahead, schaltet bei
  Runaway-Signalen stumm und baut den betroffenen Teil automatisch neu auf. Watchdog bei Geräte- und Kopfhörerwechsel.
- **Diagnose** in den Einstellungen (Zähler, Ereignisprotokoll, sicherer Audio-Reset, Kopfhörer-Test).

**DreamChord** – Akkord-Instrument (inspiriert von Pocket-Akkordsynths): 7 Akkord-Pads, Live-Joystick (Septime, None,
sus, Dur/Moll-Tausch …), Display, Knöpfe, 14 verträumte Presets (Ocean Dream, Nostalgic Memories, Midnight Beach,
Warm Sunset, Dreamy Piano, Space Ambient, Retro Synth, Lo-Fi Cassette …), Arpeggiator, Strum, Hold, eigene
Klangerzeugung mit Chorus, Delay, Reverb, Filter, ADSR und Tape-Charakter. Gespieltes wird aufgenommen und ist
danach normal im Piano Roll bearbeitbar.

**Studio**
- Piano Roll: Akkord-Stempel, Skalen-Sperre, Werkzeuge (Transponieren, Humanize, Legato, Strum, Arpeggio,
  Umkehren, Spiegeln, Velocity-Verläufe), Kopieren/Einfügen, Pfeiltasten-Bearbeitung, Noten live einspielen.
- **Automation** für Lautstärke, Pan und jeden Effekt-Regler (live und beim Export).
- **Export**: WAV 16/24/32 Bit, Samplerate, Bereich, Ausklang, Normalisieren, **Stems als ZIP**, **MIDI** (Export & Import).
- Neue Effekte **Tape Machine**, **Stereo Width** (mit Goniometer) und **Noise Gate**; eigene Presets für jeden
  Effekt, Synth und DreamChord; Spitzenpegel-Anzeige im Mixer.
- Undo-Verlauf zum Springen, Marker in der Playlist, Spuren verschieben/einfügen/duplizieren, Clips kopieren/einfügen.

**Projekte**: automatische Backups mit Wiederherstellen, Projekt-Doktor repariert beschädigte Dateien beim Öffnen,
Speicherübersicht und Aufräumen, 1.1-Projekte öffnen unverändert.

**Einstellungen**: neues Einstellungs-Center mit 9 Seiten (Audio & Geräte, Performance, Diagnose, Aufnahme & MIDI,
Design, Projekte & Backups, Allgemein, Datenschutz & Updates, Über).

**Eigene Ideen in 1.2**
- 🎲 **Ideen-Würfel** (Alt+I): würfelt Akkorde, Bass, Melodie und Beat passend zu Tonart und Tempo – Teile sperren,
  den Rest neu würfeln, Strg+Z holt die vorige Idee zurück.
- ⏺ **Capture** (Alt+C): Die App merkt sich, was du in den letzten 3 Minuten gespielt hast – auch ohne Aufnahme –
  und macht daraus auf Knopfdruck ein Pattern.
- 📝 **Song-Notizen mit Teleprompter** (Alt+N): Lyrics im Projekt; beim Aufnehmen groß und mitlaufend, springt zu
  `[Chorus]`, wenn der Playhead einen Marker „Chorus“ erreicht.
- „Neu in 1.2“-Tour beim ersten Start nach dem Update.

## Neu in Version 1.1.0

- **Admin-Panel** (irgendwo in der App `187` tippen): Nachrichten an alle Nutzer schicken und Updates veröffentlichen.
  Beim nächsten Start sehen alle ein Popup – bei Updates mit „Download & update“ / „Not now“ und deinem Text, was neu ist.
- **Automatische Updates** ab 1.1.0: Die App lädt das neue Update selbst herunter und installiert es
  (Installer-Version) bzw. startet die neue portable .exe. *Die alte 1.0.0 hat noch keinen Update-Code – wer sie
  hat, muss 1.1.0 einmal selbst herunterladen.*
- **Rechtsklick auf einen Sound in der Playlist → Settings…**: Lautstärke exakt in dB, Pan, Speed, Reverse,
  Fade-in/out, Normalize und eigene Effektkette nur für diesen Clip – inkl. Ein-Klick-**Sound FX**
  (Unterwasser, Bass Boosted, Roboter, Chipmunk, Monster, Alien, Telefon, Radio, Megaphon, 8D-Audio, Höhle,
  Stadion, Lo-Fi, Vaporwave, Nightcore …) und Autotune-Varianten. Alles lässt sich **live beim Abspielen** ändern.
- **Jede Reihe hat ihren eigenen Mixer-Kanal** (Zahnrad oder Rechtsklick auf den Reihennamen → Settings): Lautstärke,
  Pan, Solo/Mute, Effekte. Reihen mit Sounds bekommen ihren Mixer-Kanal automatisch.
- **Sauberes Schneiden**: Das Schere-Werkzeug schneidet *genau* an der Mausposition (gestrichelte Vorschaulinie),
  Verschieben und Auf-/Zuziehen folgen exakt der Maus – nichts springt an die Kante eines anderen Clips (Modus *Free*,
  Standard). Wer im Takt bleiben will, stellt *Grid* ein (Alt = frei). Jeder Schnitt bekommt Mini-Fades, damit nichts knackt.
- **Song Splitter** (File-Menü oder *My Library*): Song reinziehen → **Vocals**, **Instrumental (ohne Stimme)**,
  **Beat/Drums** und **Melodie** trennen, anhören und als eigene Spuren in die Playlist legen.
- **My Library + Sample-Editor**: eigene Sounds importieren, umbenennen, löschen, bearbeiten (Bereich auswählen,
  Trim, Cut, Fade, Normalize, Reverse, Pitch) und Effekte vorhören & fest einrechnen.
- **Mikrofon-Live-FX**: Stimmverzerrer, Autotune-Varianten und alle Effekte live auf dem Mikrofon.
- **6 neue Effekte**: Voice Changer, Phaser, Flanger, Tremolo, 8D Auto-Pan, Limiter. Goofy Tune kann jetzt zusätzlich transponieren.
- **50 neue Sounds**: Trap-/House-Drums, Percussion, Piano, Gitarre, Glocke, Orgel, Chor, Sirene, Air Horn,
  Game-Sounds und lustige Sounds (Quack, Furz, Slide Whistle, Ba-Dum-Tss, Sad Trombone, Muh …).

## Admin-Panel: Nachrichten & Updates verschicken

Die App liest beim Start die Datei `feed.json` aus dem Branch **`goofy-feed`** dieses (öffentlichen) Repos.
Schreiben darf nur, wer deinen GitHub-Schlüssel hat – der Code `187` öffnet nur das Fenster.

**Einmalig: Schlüssel (Token) anlegen**
1. GitHub → *Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token*
   (oder im Admin-Panel unter 🔑 Access auf „Create token on GitHub“ klicken).
2. *Repository access*: „Only select repositories“ → `NeptixTV/horrorsiuu`.
3. *Permissions → Repository permissions → Contents*: **Read and write**.
4. Token kopieren, in Goofy Studio `187` tippen → 🔑 Access → einfügen → *Save & test*.
   Der Token wird verschlüsselt nur auf deinem PC gespeichert und ist nicht Teil der App, die du weitergibst.

**Nachricht senden:** 📢 Send news → Titel + Text → *Send to everyone*. Erscheint bei allen beim nächsten Start.

**Update veröffentlichen:**
1. In `package.json` die Version erhöhen (z. B. `1.2.0`), Änderungen pushen.
2. GitHub baut die neuen .exe-Dateien (Actions → „Build Windows .exe“ → *Artifacts*) – herunterladen und entpacken.
3. In der App `187` → ⬆️ Publish update → Version eintragen, „What's new“ schreiben,
   `Setup.exe` und/oder `portable.exe` reinziehen → *Publish update*.
   Die App legt dafür automatisch ein GitHub-Release an und lädt die Dateien hoch.
4. Alle mit Version 1.1.0 oder neuer bekommen beim nächsten Start das Update-Popup.

## Windows-Programm (.exe)

Goofy Studio gibt es als Windows-Programm – mit eigenem Chromium (Electron), daher funktionieren Audio,
AudioWorklets und Mikrofon genau wie getestet.

- **`GoofyStudio-<version>-portable.exe`** – Doppelklick und los, keine Installation nötig.
- **`GoofyStudio-<version>-Setup.exe`** – Installer mit Desktop- und Startmenü-Verknüpfung (empfohlen für automatische Updates).

Beide werden automatisch vom Workflow **„Build Windows .exe“** gebaut (GitHub → *Actions* → letzter Lauf →
*Artifacts* → `GoofyStudio-Windows`). Wird ein Tag wie `v1.0.0` gepusht, landen sie zusätzlich als Release auf GitHub.

Selbst bauen:

```bash
npm install
npm run dist:win      # → release/GoofyStudio-<version>-portable.exe (+ Setup.exe unter Windows)
npm run desktop       # Desktop-Version direkt starten (Windows, macOS, Linux)
```

> Hinweis: Die .exe ist nicht code-signiert. Windows SmartScreen zeigt beim ersten Start evtl.
> „Der Computer wurde durch Windows geschützt“ → *Weitere Informationen* → *Trotzdem ausführen*.
> Unter Linux/macOS gebaut entsteht nur die portable .exe; der Installer braucht Windows (oder Wine).

Projekte, Einstellungen und Aufnahmen speichert die Desktop-App im Benutzerprofil
(`%APPDATA%\Goofy Studio`).

## Web-Version (Entwicklung)

Voraussetzung: [Node.js](https://nodejs.org) 20 oder neuer.

```bash
npm install
npm run dev        # startet die App auf http://localhost:5173
```

Weitere Befehle:

| Befehl | Zweck |
| --- | --- |
| `npm run build` | Typecheck + Produktions-Build nach `dist/` |
| `npm run build:single` | **Eine einzige HTML-Datei** (`dist-single/index.html`), die man ohne Server öffnen/teilen kann |
| `npm run preview` | Den Build lokal testen |
| `npm test` | Unit-Tests (Sequencer, Undo/Redo, Routing, Musiktheorie) |

Die Web-Version ist außerdem als PWA installierbar (Chrome/Edge → „Installieren“).

**Online stellen (GitHub Pages):** In den Repo-Einstellungen *Settings → Pages → Source: GitHub Actions* wählen und
den Workflow „Deploy to GitHub Pages“ unter *Actions* starten.

Empfohlene Browser: aktuelles Chrome oder Edge (beste Web-Audio-Unterstützung, Ausgabegeräte-Auswahl).
Firefox und Safari funktionieren ebenfalls; die Auswahl des Audio-Ausgangs ist dort ggf. nicht verfügbar.

## Features

**Start & Oberfläche**
- Animierter Splash-Screen mit Logo (schwebt nach oben, Glow-Effekte, Ladefortschritt), danach Fade-/Slide-in der Oberfläche
- Einrichtungsassistent beim ersten Start: Audio-Eingang, Audio-Ausgang, Sample-Rate, Buffer-Size, Theme
- Dunkles Studio-Design mit Themes: **Dark, Dark Blue, Purple, Neon, Custom** – Akzentfarbe und alle Oberflächenfarben frei wählbar
- Verschiebbare Panels (Browser-Breite, Dock-Höhe), schwebende Plugin-Fenster, Kontextmenüs überall

**Toolbar / Transport**
- Play/Pause, Stop, Record, Pattern-/Song-Modus, BPM (ziehen, scrollen oder tippen), Taktart, Metronom
- Positionsanzeige (Takt:Beat:Step oder Zeit), Master-Volume, Master-Peakmeter, Mini-Oszilloskop
- Performance-Anzeige (UI-Last, aktive Stimmen, Speicher), Projektname & Speicherstatus, Undo/Redo, Speichern/Öffnen

**Channel Rack / Step Sequencer**
- Beliebig viele Kanäle (Synth, Drum, Sampler) mit Mute, Solo, Volume, Pan, Kanalfarbe, Mixer-Routing
- Klickbare, animierte Steps (malen per Ziehen, Rechtsklick löscht, Mausrad = Velocity), 8–64 Steps, Swing
- Lauflicht beim Abspielen, Mini-Piano-Roll-Vorschau, Fill/Shift/Clear, Patterns anlegen/klonen

**Playlist / Arrangement**
- Spuren mit Pattern-Clips und Audio-Clips (Waveform), Zeichnen, Verschieben (auch spurübergreifend),
  Länge ändern, links trimmen, Schneiden, Duplizieren (Shift-Drag), Marquee-Auswahl
- Snap-to-Grid (Alt umgeht Snap), Zoom (Strg + Mausrad), horizontales/vertikales Scrollen, Follow-Playhead
- Loop-Bereich (Shift/Rechts-Ziehen im Lineal), Klick ins Lineal setzt die Position
- Drag & Drop von Patterns, Samples und Audiodateien vom Desktop

**Piano Roll**
- Keyboard links (klickbar), Notengitter über 9 Oktaven, Noten setzen/verschieben/verlängern/löschen
- Velocity-Lane, Snap (bis 1/32 und Triolen), Quantisieren, Zoom horizontal/vertikal
- Tonart-/Skalen-Hervorhebung, Ghost-Notes anderer Kanäle, Playback-Cursor, Vorhören beim Bearbeiten

**Audio-Engine (Web Audio API + AudioWorklet)**
- Sample-genauer Look-Ahead-Scheduler (Timer in einem Web Worker), Pattern- und Song-Modus, Tempo-Änderungen live
- Mixer mit Insert-Ketten, Sends, freiem Routing (Feedback-Schleifen werden verhindert), Solo-Logik inkl. Busse
- Mikrofon: Geräteauswahl, Input-Gain, Input-Meter, Monitoring durch einen Mixer-Insert, Aufnahme per
  AudioWorklet mit Live-Waveform und Latenzkompensation – das Ergebnis landet als Audio-Clip in der Playlist
- **WAV-Export** (Song oder Pattern) per OfflineAudioContext

**Goofy Tune – Pitch Correction**
- Echtzeit-Tonhöhenerkennung (YIN) + Pitch-Shifting im AudioWorklet
- Key, Scale (12 Skalen), Correction-Amount, Retune Speed, Humanize, Formant, Wet/Dry, Bypass
- Live-Tuner (Note, Cent-Abweichung) und Verlaufsgrafik Eingang vs. korrigiert
- Fertige Vocal-Chains: *Hard Tune Rap, Natural Pop Vocal, Lo-Fi Radio Voice, Robot Monster*

**Effekte** – jeder mit eigener Oberfläche und Live-Visualisierung
- **EQ** (5 Bänder + Gain, ziehbare Kurve, Live-Spektrum) · **Compressor** (Threshold, Ratio, Attack, Release,
  Knee, Makeup, Kennlinie + Gain-Reduction) · **Reverb** (Room Size, Decay, Pre-Delay, Damping, Wet/Dry)
- **Delay** (Time/Tempo-Sync, Feedback, Tone, Ping-Pong, Mix) · **Filter** (LP/HP/BP, Cutoff, Resonance, LFO)
- **Distortion** (Soft/Hard/Fold/Bitcrush, Drive, Tone, Mix) · **Chorus** (Rate, Depth, Delay, Spread, Mix)
- 20 Effekt-Presets

**Instrumente & Sounds**
- **Goofy Synth**: 2 Oszillatoren (Sine/Saw/Square/Triangle, Oktave, Halbton, Detune), Unison, Filter
  (LP/HP/BP, Cutoff, Resonance, Envelope), ADSR, LFO (Pitch/Filter/Amp), Glide, 11 Presets
- **Goofy Drum (DM-7)**: Kick, Snare, Clap, Hi-Hat, Open Hat (mit Choke), Tom, Perc, Rim, Cowbell, Shaker, Crash –
  jeweils mit Tune, Decay, Tone, Snap; eigene Drum-Machine-Ansicht mit Pads und Lauflicht
- **Goofy Sampler**: spielt jedes Sample chromatisch (Root, Tune, Attack, Release, Reverse)
- Sample-Bibliothek mit 22 Sounds (Drums, 808, Reese, Pads, Plucks, Vocal-„Ooh/Aah“, Riser, Impact, Loops …).
  **Alle Sounds werden beim Start synthetisiert** – keine fremden Samples, keine Lizenzprobleme.
  Eigene Audiodateien lassen sich in „My Samples“ importieren.

**Visualisierung**: Spektrum-Analyzer, Spektrogramm, Oszilloskop, Goniometer (Stereobild), VU-Meter, Peak-Meter
pro Mixer-Kanal, Waveforms, Playback-Cursor.

**Projekte**: Neu, Speichern, Speichern unter, Öffnen, Autosave (alle 45 s), Undo/Redo (150 Schritte),
Projektdatei exportieren/importieren (`.goofy.json` inkl. Aufnahmen). Gespeichert wird lokal in IndexedDB.

**Eingabe**: Computer-Tastatur als Klavier (Z–M / Q–U), Web-MIDI-Keyboards werden automatisch erkannt.

## Tastenkürzel

| Taste | Aktion |
| --- | --- |
| Leertaste | Play / Pause |
| R | Aufnahme |
| L | Pattern-/Song-Modus |
| Strg/Cmd + S / Strg + Shift + S | Speichern / Speichern unter |
| Strg/Cmd + Z / Strg + Shift + Z (oder Strg + Y) | Undo / Redo |
| Strg/Cmd + A | Alles auswählen (Playlist oder Piano Roll) |
| Strg/Cmd + D | Auswahl duplizieren |
| Entf / Backspace | Auswahl löschen |
| M / S | Ausgewählten Kanal (bzw. Mixer-Insert) muten / solo |
| F6 / F7 / F9 / F10 / F11 / F12 | Channel Rack / Piano Roll / Mixer / Drum Machine / Aufnahme & Tune / Analyzer |
| Strg + Mausrad · Alt + Ziehen · Shift + Ziehen | Zoom · Snap umgehen · Kopieren |
| Alt + C / Alt + I / Alt + N | Capture / Ideen-Würfel / Song-Notizen |
| Strg/Cmd + B | Neuer Beat aus einem Genre (Beat-Starter) |
| Alt + Klick auf einen Step | Hi-Hat-Roll (2, 3, 4, 6, 8 Schläge pro Step) |
| Strg + Plus / Minus / 0 | Oberfläche größer / kleiner / normal |
| Strg + C / X / V (Playlist, Piano Roll) | Kopieren / Ausschneiden / Einfügen |
| Pfeiltasten (Piano Roll) | Auswahl transponieren / verschieben |

## Architektur

```
electron/             Desktop-Hülle: main.cjs (Fenster, app://-Protokoll, Mikrofon-Rechte), preload.cjs + ipc.cjs
                      (Admin-Token, GitHub-Upload, Update-Download/-Installation), afterPack.cjs (Icon in die .exe)
build/                App-Icons (icon.ico / icon.png)
public/sounds/        Pro-Sound-Dateien (Opus) + CREDITS.txt + Lizenz der Aufnahmen
scripts/sounds/       baut die Pro Sounds: `npm run sounds -- --vsco <VSCO-2-CE> --sfz <SFZ-Ordner> --kits`
src/
├── audio/            Audio-Engine (unabhängig von React)
│   ├── engine.ts       AudioContext, Master-Analyser, Aufnahme-Steuerung
│   ├── transport.ts    Look-Ahead-Scheduler (Web-Worker-Timer), Play/Pause/Stop/Loop
│   ├── sequencer.ts    reine Event-Berechnung aus Patterns & Playlist (getestet)
│   ├── mixgraph.ts     Mixer-Strips, Insert-Ketten, Sends, Routing, Kanäle → wird live UND offline genutzt
│   ├── input.ts        Mikrofon, Monitoring, Aufnahme
│   ├── render.ts       Offline-Mixdown, Stems, WAV-Encoder (16/24/32 Bit)
│   ├── automation.ts   Automation von Mixer- und Effektparametern (live + offline)
│   ├── safety.ts / diagnostics.ts  Wertebegrenzung, Fehler- und Ereignisprotokoll
│   ├── library.ts      synthetisierte Sample-Bibliothek
│   ├── effects/        EQ, Compressor, Reverb, Delay, Filter, Distortion, Chorus, Pitch, Voice Changer, Phaser,
│   │                   Flanger, Tremolo, 8D, Limiter + Presets und Sound-FX-Ketten (fxPresets.ts)
│   ├── stems/          Song-Trennung (Mitten-Extraktion + HPSS im Web Worker)
│   ├── clipPlayback.ts Abspielen eines Audio-Clips (Fades, Speed, Reverse, Clip-Effekte)
│   ├── instruments/    Synth, Drum-Voices, Sampler, DreamChord-Synth, Pro-Sound-Player (pro.ts)
│   ├── pro/            Pro Sounds: Katalog, Kits, Zonen (manifest.json, erzeugt), Nachlade-Logik
│   ├── soundAnalysis.ts  Einsortieren eigener Sounds (Name, Klang, Grundton, Tempo)
│   └── worklets/       AudioWorklet-Prozessoren (Recorder, Pitch Correction, Ausgangsschutz, Noise Gate,
│                       Transient Shaper, Lo-Fi)
├── state/            Datenmodell, Store mit Undo/Redo (zustand + immer), Aktionen, Routing-Logik
├── admin/            News-/Update-Feed (lesen für alle, schreiben per GitHub-API fürs Admin-Panel)
├── project/          IndexedDB-Speicher, Projekt-Lebenszyklus, Import/Export, Beat-Starter (beatStarter.ts)
├── midi/             Musiktheorie, Akkorde, Noten-Werkzeuge, MIDI-Dateien, Capture, Live-Aufnahme, Ideen-Würfel
├── ui/               React-Komponenten: toolbar, browser, playlist, channelrack, pianoroll, mixer, effects,
│                     instruments, drums, vocal, visualizers, dialogs, setup, splash, components
└── styles/           Theme-System und globale Styles
```

Designprinzipien:
- **Projekt = unveränderlicher Datenbaum.** Jede Änderung erzeugt per immer einen neuen Baum mit struktureller
  Teilung. Daraus ergeben sich billiges Undo/Redo, gezielte Re-Renders und ein schneller Abgleich mit der Audio-Engine
  (die Engine vergleicht nur Referenzen und baut ausschließlich geänderte Teile neu).
- **Keine Audio-Daten im React-State.** Playhead, Meter und Visualisierungen laufen über eine gemeinsame
  `requestAnimationFrame`-Schleife und zeichnen direkt auf Canvas bzw. ins DOM.
- **Playlist und Piano Roll sind Canvas-basiert** (statische Ebene + Overlay), dadurch bleiben auch viele Clips flüssig.
- **Kontinuierliche Gesten** (Knopf drehen, Clip ziehen) werden zu einem einzigen Undo-Schritt zusammengefasst.
- Die DSP-Klassen sind gekapselt (`Effect`, `Instrument`), sodass sich später leicht stärkere Engines (z. B. WASM)
  einsetzen lassen.

## Website

Die Produkt-Website liegt im Ordner [`website/`](website/) (eine einzige `index.html` plus Bilder und Schriften, keine
externen Server, keine Cookies). Der Workflow *Deploy to GitHub Pages* veröffentlicht sie zusammen mit der
Browser-Version der App (unter `/app/`) – aber nur, wenn du ihn startest oder auf `main` mergst.
Vor dem Veröffentlichen das Impressum unten auf der Seite ausfüllen.

## Sicherheit & Datenschutz

- [SECURITY.md](SECURITY.md) – Sicherheitsbericht zu 1.2.0: was geprüft wurde, was behoben ist, was vor einer
  Veröffentlichung noch zu tun ist.
- [PRIVACY.md](PRIVACY.md) – jede Netzwerkverbindung der App und alles, was lokal gespeichert wird.
- Kurzfassung: keine Telemetrie, kein Konto, keine Cloud; einzige Verbindung im Normalbetrieb ist die (abschaltbare)
  Update-/News-Prüfung bei GitHub.

## Ehrliche Hinweise zu Grenzen

- Die **Formant**-Regelung (Goofy Tune, Voice Changer) ist eine klangliche Annäherung (Spektral-Tilt), keine echte
  Formant-Verschiebung.
- Der **Song Splitter** arbeitet mit klassischer Signalverarbeitung, nicht mit einer KI. Er funktioniert am besten bei
  Stereo-Studiosongs mit mittig gemischter Stimme; zwischen den Spuren bleibt etwas „Übersprechen“. Mono-Songs lassen
  sich kaum trennen.
- Das Update-System nutzt GitHub: Ohne Internet gibt es keine News/Updates, die App funktioniert aber normal. Tonhöhenerkennung und -korrektur selbst sind echt (in Tests: 452 Hz → 440 Hz).
- Browser liefern keine echte CPU-Auslastung; die Anzeige zeigt die Auslastung der UI-Frames, aktive Stimmen und Speicher.
- Die Buffer-Size bestimmt letztlich der Browser bzw. das Betriebssystem; einstellbar sind Latenzmodus und eine
  Wunsch-Latenz in ms, die der Browser aber nur als Hinweis nimmt.
- Der **Ideen-Würfel** ist ein regelbasierter Generator (Musiktheorie + Zufall), keine KI.
- Die Noise Gate braucht AudioWorklets (alle aktuellen Browser und die Desktop-App haben sie); ohne sie lässt sie das
  Signal unverändert durch.
- Die Windows-.exe ist **nicht code-signiert** (dafür braucht es ein kostenpflichtiges Zertifikat); Windows
  SmartScreen kann deshalb beim ersten Start warnen.
- Projekte werden im Browser (IndexedDB) gespeichert. Zum Sichern oder Weitergeben: *File → Export project file*.
