import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { LIBRARY } from '../../audio/library';
import { EFFECTS, EFFECT_PRESETS, EFFECT_TYPES } from '../../audio/effects/descriptors';
import { DRUM_LABELS, SYNTH_PRESETS, defaultSampler } from '../../state/defaults';
import { setUI, toast, ui, useUI, type DragPayload } from '../../state/ui';
import { useProject } from '../../state/store';
import { addChannel, addInsert, updateChannel } from '../../state/actions';
import type { DrumType, EffectType } from '../../state/types';
import { assets } from '../../audio/assets';
import { engine } from '../../audio/engine';
import { getProject } from '../../state/store';
import { placeAudioClip } from '../../project/manager';
import { showMenu, type MenuItem } from '../components/ContextMenu';
import { askText } from '../dialogs/askText';
import { deleteLibrarySample, importSounds, loadLibrary, renameLibrarySample, setSampleCategory, useLibrary, type LibrarySampleInfo } from '../library/libraryStore';
import { DRUM_CATEGORIES, SOUND_CATEGORIES, type SoundCategory } from '../../audio/soundAnalysis';
import { FX_CATEGORIES, FX_CHAINS } from '../../audio/effects/fxPresets';
import { fxApplyChain } from '../../state/actions';
import { openWindow } from '../../state/ui';
import { addDreamChord, openSampleLab } from '../commands';
import { DREAM_PRESETS } from '../../audio/instruments/dreamPresets';
import { Icon } from '../components/Icon';
import { pickFiles, pickFolder } from '../dialogs/filePick';
import { applyVocalChain, VOCAL_CHAINS } from './vocalChains';
import { PRO_GROUPS, PRO_KITS, PRO_SOUNDS } from '../../audio/pro/catalog';
import { addProChannel, loadKit, loadProIntoChannel, previewPro } from '../proSounds';
import './browser.css';

interface Item {
  key: string;
  label: string;
  icon: string;
  color?: string;
  payload: DragPayload;
  sub?: string;
  onActivate: () => void;
  onClick?: () => void;
  menu?: () => MenuItem[];
  noDrag?: boolean;
  /** extra words the search matches */
  tags?: string;
}

interface Category {
  key: string;
  label: string;
  icon: string;
  color: string;
  items: Item[];
  groups?: { label: string; items: Item[] }[];
}

export const DRAG_MIME = 'application/x-goofy';

export function setDragPayload(e: DragEvent, payload: DragPayload) {
  // load the sound while it is being dragged (My Sounds are loaded only when used)
  if (payload.type === 'sample') void assets.ensure(payload.assetId);
  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
  e.dataTransfer.setData('text/plain', 'goofy');
  e.dataTransfer.effectAllowed = 'copy';
  setUI({ dragPayload: payload });
}

export function readDragPayload(e: DragEvent): DragPayload | null {
  try {
    const raw = e.dataTransfer.getData(DRAG_MIME);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return ui().dragPayload;
}

let previewSrc: AudioBufferSourceNode | null = null;
export function previewSample(assetId: string) {
  const b = assets.get(assetId);
  if (!b) {
    void assets.ensure(assetId).then((x) => { if (x) previewSample(assetId); });
    return;
  }
  if (!engine.initialized) return;
  void engine.resume();
  try { previewSrc?.stop(); } catch { /* ignore */ }
  const src = engine.ctx.createBufferSource();
  src.buffer = b;
  const g = engine.ctx.createGain();
  g.gain.value = 0.8;
  src.connect(g).connect(engine.masterOut);
  src.start();
  previewSrc = src;
}

function addEffectToSelected(type: EffectType, presetName?: string) {
  const trackId = ui().selectedMixerId;
  const preset = EFFECT_PRESETS.find((p) => p.name === presetName);
  addInsert(trackId, type, preset?.params);
  setUI({ dockTab: 'mixer', dockOpen: true });
  toast(`${presetName ?? EFFECTS[type].name} added to selected mixer insert`, 'ok');
}

/** Double-click on a Sound FX: selected audio clip first, otherwise the selected mixer insert. */
export function applyFxChainToSelection(name: string) {
  const chain = FX_CHAINS.find((c) => c.name === name);
  if (!chain) return;
  const p = getProject();
  const clip = p.clips.find((c) => ui().selectedClipIds.includes(c.id) && c.kind === 'audio');
  if (clip) {
    fxApplyChain({ kind: 'clip', id: clip.id }, chain.effects, 'replace', chain.name);
    toast(`${chain.icon} ${chain.name} → selected clip`, 'ok');
  } else {
    fxApplyChain({ kind: 'mixer', id: ui().selectedMixerId }, chain.effects, 'add', chain.name);
    toast(`${chain.icon} ${chain.name} → mixer insert “${p.mixer.find((m) => m.id === ui().selectedMixerId)?.name}”`, 'ok');
  }
}

const DRUM_KIT: DrumType[] = ['kick', 'snare', 'clap', 'hihat', 'openhat', 'tom', 'perc'];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteLabel = (m: number) => `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;

/** A sampler channel for one of My Sounds: drums play as they are, melodic sounds on their root note. */
function addAsChannel(x: LibrarySampleInfo) {
  const drum = DRUM_CATEGORIES.has(x.category);
  const root = !drum && x.root !== undefined ? x.root : 60;
  const id = addChannel('sampler', { assetId: x.id, name: x.name, rootNote: root });
  setUI({ selectedChannelId: id, ...(drum ? {} : { pianoChannelId: id }) });
  toast(drum ? `“${x.name}” is a new drum pad` : `“${x.name}” added – play it on the piano roll`, 'ok');
  return id;
}

function loadIntoSelected(x: LibrarySampleInfo) {
  const id = ui().selectedChannelId;
  const ch = getProject().channels.find((c) => c.id === id);
  if (!ch) return;
  const root = !DRUM_CATEGORIES.has(x.category) && x.root !== undefined ? x.root : 60;
  updateChannel(ch.id, { kind: 'sampler', sampler: { ...defaultSampler(x.id), rootNote: root, attack: 0.001, release: 0.08 }, name: x.name }, 'Load sound');
  toast(`Loaded “${x.name}” into ${ch.name}`, 'ok');
}

/** Double-click on one of My Sounds: loops go to the playlist, everything else becomes a channel. */
function activateMySound(x: LibrarySampleInfo) {
  if (x.category === 'Loops') {
    const p = getProject();
    const trackId = ui().selectedTrackId ?? p.tracks[0].id;
    placeAudioClip(x.id, trackId, Math.round(engine.transport?.getTick() ?? 0));
    toast(`Loop “${x.name}” added to the playlist at the playhead`, 'ok');
    return;
  }
  addAsChannel(x);
}

export function addDrumKit() {
  let first: string | null = null;
  for (const d of DRUM_KIT) {
    const id = addChannel('drum', { drum: d });
    first ??= id;
  }
  setUI({ selectedChannelId: first, dockTab: 'drums', dockOpen: true });
  toast('Drum kit added (7 channels)', 'ok');
}

export function Browser() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({ kits: true, pro: true });
  const userSamples = useLibrary((s) => s.samples);
  const patterns = useProject((s) => s.project.patterns);
  const projectAssets = useProject((s) => s.project.assets);
  const selectedPatternId = useUI((s) => s.selectedPatternId);

  useEffect(() => { void loadLibrary(); }, []);
  // new sounds (also dropped somewhere else in the app) open My Sounds
  const soundCount = userSamples.length;
  const lastCount = useRef(soundCount);
  useEffect(() => {
    if (soundCount > lastCount.current) setOpen((o) => ({ ...o, library: true }));
    lastCount.current = soundCount;
  }, [soundCount]);

  const [dropping, setDropping] = useState(false);
  const doImport = async (files: File[]) => {
    const ids = await importSounds(files);
    if (ids.length) setOpen((o) => ({ ...o, library: true }));
  };
  const importSamples = () => pickFiles('audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aif,.aiff', (f) => void doImport(f));
  const importFolder = () => pickFolder((f) => void doImport(f));

  const categories = useMemo<Category[]>(() => {
    const toPlaylist = (id: string) => {
      const p = getProject();
      const trackId = ui().selectedTrackId ?? p.tracks[0].id;
      placeAudioClip(id, trackId, Math.round(engine.transport?.getTick() ?? 0));
      toast('Added to the playlist at the playhead', 'ok');
    };
    const sampleItem = (id: string, name: string, color: string, sub?: string, own = false): Item => ({
      key: id, label: name, icon: 'wave', color, sub, payload: { type: 'sample', assetId: id, name },
      onClick: () => previewSample(id),
      onActivate: () => {
        const s = LIBRARY.find((x) => x.id === id);
        setUI({ selectedChannelId: addChannel('sampler', { assetId: id, name, rootNote: s?.root ?? 60 }) });
        toast(`Sampler channel “${name}” added`, 'ok');
      },
      menu: () => [
        { label: '▶ Preview', onClick: () => previewSample(id) },
        { label: own ? 'Open in Sample Lab (stretch, chop, enhance)…' : 'Open a copy in Sample Lab…', onClick: () => openWindow({ kind: 'sampleEditor', assetId: id }) },
        { label: 'Add to playlist (at playhead)', onClick: () => toPlaylist(id) },
        { label: 'New sampler channel', onClick: () => setUI({ selectedChannelId: addChannel('sampler', { assetId: id, name, rootNote: LIBRARY.find((x) => x.id === id)?.root ?? 60 }) }) },
        ...(own ? [
          { separator: true },
          { label: 'Rename…', onClick: () => { void askText('Sample name', name).then((n) => { if (n) void renameLibrarySample(id, n); }); } },
          { label: 'Delete from My Library', danger: true, onClick: () => { if (confirm(`Delete “${name}”?`)) void deleteLibrarySample(id); } },
        ] as MenuItem[] : []),
      ],
    });
    const mySoundItem = (x: LibrarySampleInfo): Item => {
      const base = sampleItem(x.id, x.name, '#9be15d', x.root !== undefined ? noteLabel(x.root) : x.bpm ? `${x.bpm} BPM` : `${x.duration.toFixed(1)}s`, true);
      return {
        ...base,
        icon: DRUM_CATEGORIES.has(x.category) ? 'drums' : x.category === 'Loops' ? 'loop' : x.category === 'Vocals' ? 'mic' : 'wave',
        tags: x.category,
        onActivate: () => activateMySound(x),
        menu: () => [
          { label: '▶ Preview', onClick: () => previewSample(x.id) },
          { label: DRUM_CATEGORIES.has(x.category) ? 'Add as drum pad' : 'Add as instrument (plays on all keys)', onClick: () => addAsChannel(x) },
          { label: 'Add to playlist (at playhead)', onClick: () => toPlaylist(x.id) },
          ...(ui().selectedChannelId ? [{ label: 'Load into the selected channel', onClick: () => loadIntoSelected(x) }] : []),
          { separator: true },
          { label: 'Category', submenu: SOUND_CATEGORIES.map((c) => ({ label: c, checked: c === x.category, onClick: () => void setSampleCategory(x.id, c as SoundCategory) })) },
          { label: 'Open in Sample Lab (stretch, chop, enhance)…', onClick: () => openWindow({ kind: 'sampleEditor', assetId: x.id }) },
          { label: 'Rename…', onClick: () => { void askText('Sound name', x.name).then((n) => { if (n) void renameLibrarySample(x.id, n); }); } },
          { label: 'Delete from My Sounds', danger: true, onClick: () => { if (confirm(`Delete “${x.name}” from My Sounds?`)) void deleteLibrarySample(x.id); } },
        ],
      };
    };
    const libGroup = (cat: string) => LIBRARY.filter((s) => s.category === cat).map((s) => sampleItem(s.id, s.name, '#56ccf2', cat));
    const libCats = ['Drums', 'Percussion', 'Bass', 'Melodic', 'FX', 'Funny', 'Game', 'Loops'];
    const action = (key: string, label: string, icon: string, fn: () => void): Item => ({ key, label, icon, color: 'var(--accent)', payload: { type: 'instrument', kind: 'synth' }, onActivate: fn, onClick: fn, noDrag: true });
    const proItem = (id: string): Item => {
      const s = PRO_SOUNDS.find((x) => x.id === id)!;
      return {
        key: `pro-${id}`, label: s.name, icon: s.oneShot ? 'drums' : s.group === '808s & Bass' ? 'wave' : 'piano', color: s.real ? '#ffd36b' : '#ff9a3d',
        sub: s.real ? 'real' : undefined, payload: { type: 'pro', sound: id, name: s.name }, tags: `${s.group} ${s.tags ?? ''}`,
        onClick: () => void previewPro(id),
        onActivate: () => { addProChannel(id); toast(`“${s.name}” added to the Channel Rack`, 'ok'); },
        menu: () => {
          const sel = ui().selectedChannelId;
          const selCh = getProject().channels.find((c) => c.id === sel);
          return [
            { label: '▶ Preview', onClick: () => void previewPro(id) },
            { label: 'Add as new channel', onClick: () => addProChannel(id) },
            ...(selCh ? [{ label: `Load into “${selCh.name}”`, onClick: () => loadProIntoChannel(selCh.id, id) }] : []),
          ];
        },
      };
    };
    return [
      {
        key: 'kits', label: 'Drum Kits', icon: 'drums', color: '#ffbe3d',
        items: PRO_KITS.map((k) => ({
          key: `kit-${k.id}`, label: k.name, icon: 'drums', color: k.color, sub: `${k.genre} · ${k.bpm}`, payload: { type: 'kit', kit: k.id } as DragPayload,
          onClick: () => void previewPro(k.slots[0].sound),
          onActivate: () => { loadKit(k.id); setUI({ dockTab: 'drums', dockOpen: true }); },
          menu: () => [
            { label: 'Load kit with starter beat', onClick: () => { loadKit(k.id); setUI({ dockTab: 'drums', dockOpen: true }); } },
            { label: 'Load sounds only', onClick: () => loadKit(k.id, { pattern: false, bass: false }) },
          ],
        })),
      },
      {
        key: 'pro', label: 'Pro Sounds', icon: 'crown', color: '#ffd36b', items: [],
        groups: PRO_GROUPS.map((g) => ({ label: g, items: PRO_SOUNDS.filter((x) => x.group === g).map((x) => proItem(x.id)) })),
      },
      {
        key: 'library', label: 'My Sounds', icon: 'star', color: '#9be15d',
        items: [
          action('lib-import', 'Add sound files…', 'upload', importSamples),
          action('lib-folder', 'Add a whole folder (sample pack)…', 'folder', importFolder),
          action('lib-lab', 'Sample Lab (stretch, chop, enhance)…', 'sparkle', () => openSampleLab()),
          action('lib-split', 'Song Splitter (vocals / beat)…', 'scissors', () => openWindow({ kind: 'stems' })),
        ],
        groups: SOUND_CATEGORIES.map((cat) => ({
          label: cat,
          items: userSamples.filter((x) => x.category === cat).sort((a, b) => a.name.localeCompare(b.name)).map(mySoundItem),
        })).filter((g) => g.items.length),
      },
      {
        key: 'soundfx', label: 'Sound FX', icon: 'fx', color: '#ff6bb3', items: [],
        groups: FX_CATEGORIES.map((cat) => ({
          label: cat,
          items: FX_CHAINS.filter((c) => c.category === cat).map((c) => ({
            key: `sfx-${c.name}`, label: `${c.icon} ${c.name}`, icon: 'fx', color: '#ff6bb3', sub: cat, payload: { type: 'fxchain', name: c.name } as DragPayload,
            onActivate: () => applyFxChainToSelection(c.name),
          })),
        })),
      },
      {
        key: 'instruments', label: 'Instruments', icon: 'synth', color: '#f28c28',
        items: [
          { key: 'i-synth', label: 'Goofy Synth', icon: 'synth', color: '#f28c28', payload: { type: 'instrument', kind: 'synth' }, onActivate: () => setUI({ selectedChannelId: addChannel('synth') }) },
          { key: 'i-sampler', label: 'Goofy Sampler', icon: 'sample', color: '#56ccf2', payload: { type: 'instrument', kind: 'sampler' }, onActivate: () => setUI({ selectedChannelId: addChannel('sampler') }) },
          { key: 'i-kit', label: 'Goofy Drum Kit (7 pads)', icon: 'drums', color: '#ff5c5c', payload: { type: 'drum', drum: 'kit' }, onActivate: addDrumKit },
          { key: 'i-dream', label: 'DreamChord (chord synth)', icon: 'dream', color: '#3fc7e8', payload: { type: 'instrument', kind: 'dream' }, onActivate: () => addDreamChord() },
        ],
      },
      {
        key: 'dreamchord', label: 'DreamChord', icon: 'dream', color: '#3fc7e8', items: [],
        groups: [...new Set(DREAM_PRESETS.map((p) => p.category))].map((g) => ({
          label: g,
          items: DREAM_PRESETS.filter((p) => p.category === g).map((p) => ({
            key: `dc-${p.name}`, label: p.name, icon: 'dream', color: p.color, sub: g, payload: { type: 'instrument', kind: 'dream', preset: p.name },
            onActivate: () => addDreamChord(p.name),
          })),
        })),
      },
      {
        key: 'synths', label: 'Synthesizers', icon: 'piano', color: '#5b8cff', items: [],
        groups: ['Bass', 'Lead', 'Pad', 'Pluck', 'Keys', 'FX'].map((g) => ({
          label: g,
          items: SYNTH_PRESETS.filter((p) => p.category === g).map((p) => ({
            key: `sp-${p.name}`, label: p.name, icon: 'preset', color: '#5b8cff', sub: g, payload: { type: 'synthPreset', preset: p.name },
            onActivate: () => setUI({ selectedChannelId: addChannel('synth', { synthPreset: p.name }) }),
          })),
        })),
      },
      {
        key: 'drums', label: 'Drums', icon: 'drums', color: '#ff5c5c',
        items: (Object.keys(DRUM_LABELS) as DrumType[]).map((d) => ({
          key: `d-${d}`, label: DRUM_LABELS[d], icon: 'drums', color: '#ff5c5c', payload: { type: 'drum', drum: d },
          onActivate: () => setUI({ selectedChannelId: addChannel('drum', { drum: d }) }),
        })),
      },
      {
        key: 'samples', label: 'Samples', icon: 'sample', color: '#56ccf2', items: [],
        groups: libCats.filter((c) => c !== 'Vocals').map((c) => ({ label: c, items: libGroup(c) })),
      },
      {
        key: 'vocals', label: 'Vocals', icon: 'vocal', color: '#f28c28', items: [],
        groups: [
          { label: 'Vocal Samples', items: libGroup('Vocals') },
          {
            label: 'Vocal Chains',
            items: VOCAL_CHAINS.map((c) => ({
              key: `vc-${c.name}`, label: c.name, icon: 'mic', color: '#f28c28', sub: 'Chain', payload: { type: 'effect', effect: 'pitch', preset: `chain:${c.name}` } as DragPayload,
              onActivate: () => applyVocalChain(c.name),
            })),
          },
          {
            label: 'Recordings',
            items: Object.values(projectAssets).filter((a) => !a.builtin).map((a) => sampleItem(a.id, a.name, '#ff6bb3', 'Project')),
          },
        ],
      },
      {
        key: 'effects', label: 'Effects', icon: 'fx', color: '#8f6bff',
        items: EFFECT_TYPES.map((t) => ({
          key: `fx-${t}`, label: EFFECTS[t].name, icon: 'fx', color: EFFECTS[t].color, sub: EFFECTS[t].category, payload: { type: 'effect', effect: t },
          onActivate: () => addEffectToSelected(t),
        })),
      },
      {
        key: 'presets', label: 'Presets', icon: 'preset', color: '#ffbe3d', items: [],
        groups: EFFECT_TYPES.map((t) => ({
          label: EFFECTS[t].name,
          items: EFFECT_PRESETS.filter((p) => p.type === t).map((p) => ({
            key: `pr-${p.name}`, label: p.name, icon: 'preset', color: EFFECTS[t].color, sub: EFFECTS[t].short, payload: { type: 'effect', effect: t, preset: p.name } as DragPayload,
            onActivate: () => addEffectToSelected(t, p.name),
          })),
        })).filter((g) => g.items.length),
      },
      {
        key: 'project', label: 'Current Project', icon: 'folder', color: '#9be15d',
        items: patterns.map((p) => ({
          key: `pt-${p.id}`, label: p.name, icon: 'rack', color: p.color, sub: p.id === selectedPatternId ? 'selected' : undefined, payload: { type: 'pattern', patternId: p.id },
          onActivate: () => setUI({ selectedPatternId: p.id }),
        })),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userSamples, patterns, projectAssets, selectedPatternId]);

  const q = query.trim().toLowerCase();
  const match = (it: Item) => !q || it.label.toLowerCase().includes(q) || (it.sub ?? '').toLowerCase().includes(q) || (it.tags ?? '').toLowerCase().includes(q);

  const renderItem = (it: Item) => (
    <div
      key={it.key}
      className={`br-item ${it.noDrag ? 'br-action' : ''}`}
      draggable={!it.noDrag}
      onContextMenu={(e) => { if (it.menu) { e.preventDefault(); showMenu(e.clientX, e.clientY, it.menu()); } }}
      onDragStart={(e) => setDragPayload(e, it.payload)}
      onDragEnd={() => setUI({ dragPayload: null })}
      onClick={it.onClick}
      onDoubleClick={it.onActivate}
      title={`${it.label} – double-click to add, drag into the project`}
    >
      <Icon name={it.icon} size={12} style={{ color: it.color }} />
      <span className="br-item-label">{it.label}</span>
      {it.sub && <span className="br-item-sub">{it.sub}</span>}
    </div>
  );

  return (
    <div
      className={`browser ${dropping ? 'dropping' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer.files ?? []);
        setDropping(false);
        if (!files.length) return;
        e.preventDefault();
        void doImport(files);
      }}
    >
      <div className="panel-title">
        <Icon name="browser" size={13} /> Browser
        <span className="spacer" />
        <button className="btn ghost icon small" title="Add your own sounds (files) to My Sounds" onClick={importSamples}><Icon name="upload" size={12} /></button>
        <button className="btn ghost icon small" title="Add a whole folder (sample pack) to My Sounds" onClick={importFolder}><Icon name="folder" size={12} /></button>
      </div>
      {userSamples.length === 0 && (
        <button className="br-dropzone" onClick={importSamples} title="Click to choose files, or drag audio files / folders here">
          <Icon name="upload" size={16} />
          <span><b>Add your own sounds</b><br />Drag WAV / MP3 files or a sample-pack folder here – they are sorted into kicks, snares, 808s, loops … automatically.</span>
        </button>
      )}
      <div className="br-search">
        <Icon name="search" size={12} />
        <input placeholder="Search sounds, presets, effects…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        {query && <button className="btn ghost icon small" onClick={() => setQuery('')}><Icon name="close" size={10} /></button>}
      </div>
      <div className="br-tree scroll-y">
        {categories.map((c) => {
          const items = c.items.filter(match);
          const groups = (c.groups ?? []).map((g) => ({ ...g, items: g.items.filter(match) })).filter((g) => g.items.length);
          const count = items.length + groups.reduce((n, g) => n + g.items.length, 0);
          if (q && count === 0) return null;
          const isOpen = q ? true : !!open[c.key];
          return (
            <div key={c.key} className="br-cat">
              <div className={`br-cat-head ${isOpen ? 'open' : ''}`} onClick={() => setOpen((o) => ({ ...o, [c.key]: !o[c.key] }))}>
                <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={11} />
                <Icon name={c.icon} size={13} style={{ color: c.color }} />
                <span>{c.label}</span>
                <span className="br-count">{count}</span>
              </div>
              {isOpen && (
                <div className="br-cat-body">
                  {items.map(renderItem)}
                  {groups.map((g) => (
                    <div key={g.label} className="br-group">
                      <div className="br-group-head">{g.label}</div>
                      {g.items.map(renderItem)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {dropping && <div className="br-drop-overlay"><Icon name="upload" size={22} /> Drop to add to My Sounds</div>}
      <div className="br-hint">Click to preview · double-click to add · drag into the project · right-click for more · drop your own audio files here</div>
    </div>
  );
}
