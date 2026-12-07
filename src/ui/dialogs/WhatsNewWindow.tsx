// "What's new" tour: shown once after an update (Settings → General can show
// it again via Help → What's new). Every entry has a button that opens the
// feature right away.
import { useEffect } from 'react';
import { APP_VERSION } from '../../admin/feed';
import { closeWindow, openWindow, setUI, type FloatingWindow } from '../../state/ui';
import { openProjectsWindow, openSampleLab, showDock } from '../commands';
import { openSettingsPage } from './SettingsWindow';
import { Window } from '../components/Window';
import { Icon } from '../components/Icon';
import './dialogs.css';

interface Item {
  icon: string;
  title: string;
  text: string;
  action?: [string, () => void];
  mine?: boolean;
}

const ITEMS: Item[] = [
  { icon: 'wand', title: 'Sample Flip', text: 'Open a loop, a soul / piano phrase, a vocal or a whole beat in the Sample Lab → Flip: pick a style and press “Flip it”. The studio finds the key and tempo, picks the best chops, plays them as a catchy phrase, adds an 808 that follows the sample, drums, a riser into the drop and a mix – and plays you the drop. “Another flip” rolls a new version; open it as a new beat or add it to your song.', action: ['Flip a sound', () => openSampleLab()], mine: true },
  { icon: 'dice', title: 'Beat Extend', text: 'Only have a short part of a beat? Right-click it in the playlist → ✨ Beat Extend: a similar part after it, a clean intro before it (melody only, riser into the beat), a fill, an outro – or a whole song (intro, parts, variations, break, outro). Works with beat patterns and with audio. Ctrl+Z undoes it.', mine: true },
  { icon: 'bolt', title: 'Lighter start', text: 'Your own sounds (My Sounds, sample packs) are no longer all loaded into memory when the studio starts – each one is loaded when you use it. With a big sound collection that saves gigabytes of memory, and a full memory makes the whole PC – and the sound – stutter.' },
  { icon: 'bolt', title: 'Stutter fixed', text: 'The desktop app plays its sound like version 1.0 again: the extra Windows tweaks of 1.3.3 – 1.4.3 that should have helped against stutter caused it on some PCs and are gone. Your sound settings were set back once to the ones that played cleanly in the test version (output: System default) – your projects are untouched.', action: ['Audio settings', () => openSettingsPage('audio')] },
  { icon: 'import', title: 'Updates come to you', text: 'From now on Goofy Studio tells you when a new version is out and installs it with one click (“Download & update” → “Install & restart”). The download is checked with a checksum before it runs. Settings → Privacy & updates can switch the check off.' },
  { icon: 'shield', title: 'Find the best audio setting', text: 'If the sound stutters: Settings → Diagnostics → “Start the test”. The studio tries 8 audio engine variants on your PC (about 50 s), counts the dropouts of each and keeps the one without any.', action: ['Open the test', () => openSettingsPage('diagnostics')], mine: true },
  { icon: 'sparkle', title: 'Sample Lab', text: 'Load any sample and make it yours: drag it longer or shorter without changing the pitch, change the pitch without changing the speed, sync it to your song tempo, chop it to pads or keys (MPC style), flip it, or make it better with one click – Magic Enhance listens first and fixes what it hears.', action: ['Open a sound', () => openSampleLab()], mine: true },
  { icon: 'sample', title: 'Pro Sampler', text: 'Drag start, end and loop points right on the waveform, ADSR, tone, glide, one-shot – and auto-chop: every key plays the next chop.' },
  { icon: 'shield', title: 'Stutter check', text: 'If the sound ever stutters, the studio notes what was going on at that moment (status bar: “Stutter noted”). Settings → Diagnostics → Copy report shows exactly where it comes from.' },
  { icon: 'bolt', title: 'Steadier sound', text: 'The sound gets more time by default ("Most stable"), the studio steps in after the first stutters by itself, and knob and fader changes no longer keep the sound engine busy.' },
  { icon: 'wave', title: 'Fade dots on clips', text: 'Every sound and beat clip in the playlist has a dot at its top left and top right corner: drag it to fade in or out. Double-click a dot to remove the fade. Beat (pattern) clips fade by playing their notes softer.', mine: true },
  { icon: 'bolt', title: 'Smoother with long beats', text: 'While a song plays the studio no longer redraws the whole window 60 times a second – the playhead just slides. Much less work for your computer, especially on big screens and long songs.' },
  { icon: 'trash', title: 'Trash for projects', text: 'Deleted a song by mistake? Deleted projects now go to the trash and can be restored for 30 days. Projects you deleted before this update are back in there too, as long as their automatic backup still exists.', action: ['Open the trash', () => openProjectsWindow('trash')], mine: true },
  { icon: 'bolt', title: 'New Beat in one click', text: 'Pick a genre – Trap, Drill, Boom Bap, Lo-Fi, House, Phonk or Afrobeats – and get a finished, mixed beat: drums, 808, chords, melody, intro, drop and break. Ctrl+B.', action: ['Make a beat', () => openWindow({ kind: 'beatStarter' })], mine: true },
  { icon: 'crown', title: 'Pro Sounds', text: '73 new sounds: a real upright piano with three velocity layers, strings, flute, horns, organ, bells and percussion recorded from real instruments – plus hard 808s, kicks, snares and hats made for beats. The old sounds are still there.', action: ['Open the browser', () => setUI({ browserOpen: true })] },
  { icon: 'drums', title: 'Drum kits & hi-hat rolls', text: '7 ready kits with a starter groove. Hi-hat rolls (×2 … ×8 per step) with the roll brush, Alt+click on a step or the 🎲 on a hat row. Swap a pad\'s sound with ◀ ▶.', action: ['Drum Machine', () => showDock('drums')] },
  { icon: 'upload', title: 'Your own sounds', text: 'Drag WAV / MP3 files or a whole sample-pack folder anywhere into the studio. They are trimmed and sorted into kicks, snares, 808s, loops … in My Sounds – for every project.', action: ['My Sounds', () => setUI({ browserOpen: true })], mine: true },
  { icon: 'wave', title: '808 slides', text: 'Pro 808s play mono with glide: let two notes overlap in the piano roll and the 808 slides into the next note.' },
  { icon: 'sparkle', title: 'Beat effects', text: 'Clipper, Sidechain Pump (ducks under the kick), Multiband "OTT", Punch (transient shaper) and Lo-Fi Crusher – plus one-click chains like Hard Trap Master, Drum Bus Punch and 808 Grit.' },
  { icon: 'maximize', title: 'Feels like a real program', text: 'Dark title bar with a menu bar in the desktop app, drop-down lists and tooltips in the studio\'s own style, no browser menus or page zoom, and the window remembers its size.' },
];

export function WhatsNewWindow({ w }: { w: FloatingWindow }) {
  // seen as soon as it was shown once
  useEffect(() => { setUI({ seenWhatsNew: APP_VERSION }); }, []);
  const run = (fn: () => void) => { closeWindow(w.id); fn(); };
  return (
    <Window w={w} width={520} title={<><Icon name="sparkle" size={12} /> <b>What's new in Goofy Studio {APP_VERSION}</b></>}>
      <div className="dlg whatsnew">
        <div className="wn-list">
          {ITEMS.map((it) => (
            <div key={it.title} className="wn-item">
              <span className="wn-icon"><Icon name={it.icon} size={16} /></span>
              <div className="wn-main">
                <div className="wn-title">{it.title}{it.mine && <span className="wn-tag" title="Invented for this version">new idea</span>}</div>
                <div className="wn-text">{it.text}</div>
              </div>
              {it.action && <button className="btn small" onClick={() => run(it.action![1])}>{it.action[0]}</button>}
            </div>
          ))}
        </div>
        <div className="dlg-row" style={{ justifyContent: 'flex-end' }}>
          <span className="crumb" style={{ marginRight: 'auto', alignSelf: 'center' }}>Help → What's new shows this again.</span>
          <button className="btn primary" onClick={() => closeWindow(w.id)}>Let's go</button>
        </div>
      </div>
    </Window>
  );
}
