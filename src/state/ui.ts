// Non-undoable UI state: selection, editors, layout, theme and transport flags.
import { create } from 'zustand';
import type { EffectType, Id } from './types';
import { PPQ } from './types';

export type DockTab = 'rack' | 'piano' | 'mixer' | 'drums' | 'vocal' | 'analyzer';
export type Focus = 'playlist' | 'piano' | 'rack' | 'mixer' | 'dream' | 'other';
export type ThemeName = 'dark' | 'darkblue' | 'purple' | 'neon' | 'custom';
export type PlaylistTool = 'draw' | 'select' | 'slice';

export interface CustomTheme {
  accent: string;
  bg: string;
  panel: string;
  grid: string;
  text: string;
}

export type WindowKind =
  | { kind: 'channel'; channelId: Id }
  | { kind: 'dreamchord'; channelId: Id }
  | { kind: 'automation'; clipId: Id }
  | { kind: 'history' }
  | { kind: 'ideas' }
  | { kind: 'notes' }
  | { kind: 'whatsnew' }
  | { kind: 'effect'; trackId: Id; effectId: Id }
  | { kind: 'clipEffect'; clipId: Id; effectId: Id }
  | { kind: 'clip'; clipId: Id }
  | { kind: 'track'; trackId: Id }
  | { kind: 'sampleEditor'; assetId: Id }
  | { kind: 'stems' }
  | { kind: 'admin' }
  | { kind: 'settings' }
  | { kind: 'projects'; tab?: 'trash' }
  | { kind: 'export' }
  | { kind: 'shortcuts' }
  | { kind: 'about' }
  | { kind: 'beatStarter' };

export interface FloatingWindow {
  id: string;
  win: WindowKind;
  x: number;
  y: number;
  z: number;
}

export interface UIState {
  // selection
  selectedChannelId: Id | null;
  selectedPatternId: Id | null;
  selectedClipIds: Id[];
  selectedNoteIds: Id[];
  selectedMixerId: Id;
  selectedTrackId: Id | null;
  focus: Focus;
  // editors
  playlistTool: PlaylistTool;
  playlistSnap: number; // ticks
  /** Playlist placement: off = exactly at the mouse (default), grid = hard grid snap */
  snapMode: 'grid' | 'off';
  playlistZoom: number; // px per beat
  trackHeight: number;
  pianoSnap: number;
  pianoZoomX: number; // px per beat
  pianoZoomY: number; // px per key
  pianoChannelId: Id | null;
  lastNoteLength: number;
  followPlayhead: boolean;
  // layout
  dockTab: DockTab;
  browserWidth: number;
  dockHeight: number;
  browserOpen: boolean;
  dockOpen: boolean;
  windows: FloatingWindow[];
  // transport mirror (set from the engine)
  playing: boolean;
  recording: boolean;
  mode: 'pattern' | 'song';
  metronome: boolean;
  typingKeyboard: boolean;
  // settings
  theme: ThemeName;
  accent: string | null;
  custom: CustomTheme;
  autosave: boolean;
  latencyHint: 'interactive' | 'balanced' | 'playback';
  inputDeviceId: string;
  outputDeviceId: string;
  inputGain: number;
  monitoring: boolean;
  setupDone: boolean;
  // ---- audio settings ----
  /** custom output buffer in ms (0 = use latencyHint) */
  latencyMs: number;
  /** 0 = device default */
  sampleRate: number;
  limiter: boolean;
  ceilingDb: number;
  protect: boolean;
  outputVolume: number;
  /** scheduler look-ahead in seconds */
  lookahead: number;
  /** step up the buffer / scheduling window by itself when dropouts are detected */
  autoStabilize: boolean;
  /** version of the audio defaults the settings were migrated to */
  audioProfile: number;
  /** 'simple': no AudioWorklets on the live sound (see EngineConfig.worklets) */
  audioEngine: 'full' | 'simple';
  metronomeVolume: number;
  countInBars: number;
  autoFallbackOutput: boolean;
  releaseMic: boolean;
  // ---- design ----
  uiScale: number;
  reduceMotion: boolean;
  meterFps: number;
  showSplash: boolean;
  // ---- projects ----
  autosaveInterval: number; // seconds
  backups: boolean;
  backupCount: number;
  backupInterval: number; // minutes between automatic backups
  openLastProject: boolean;
  historyLimit: number;
  // ---- general ----
  notifyLevel: 'all' | 'important' | 'errors';
  checkUpdates: boolean;
  showNews: boolean;
  showHints: boolean;
  /** desktop app on Windows: the app draws its own title bar with the menus (not saved) */
  titleBar: boolean;
  /** tooltips when hovering buttons and knobs */
  showTooltips: boolean;
  confirmDeletes: boolean;
  midiInput: string; // '' = all devices, 'off' = disabled
  recQuantize: boolean;
  lyricsOnRecord: boolean;
  exportBits: 16 | 24 | 32;
  exportRate: number;
  exportNormalize: boolean;
  exportTail: number;
  seenWhatsNew: string;
  toast: { text: string; kind: 'info' | 'error' | 'ok'; id: number } | null;
  dragPayload: DragPayload | null;
}

export type DragPayload =
  | { type: 'instrument'; kind: 'synth' | 'sampler' | 'dream'; preset?: string }
  | { type: 'drum'; drum: string }
  | { type: 'sample'; assetId: string; name: string }
  | { type: 'effect'; effect: EffectType; preset?: string }
  | { type: 'synthPreset'; preset: string }
  | { type: 'pattern'; patternId: string }
  | { type: 'fxchain'; name: string }
  | { type: 'pro'; sound: string; name: string }
  | { type: 'kit'; kit: string };

const PERSIST_KEY = 'goofy-studio-ui';
const PERSISTED: (keyof UIState)[] = [
  'playlistSnap', 'snapMode', 'playlistZoom', 'trackHeight', 'pianoSnap', 'pianoZoomX', 'pianoZoomY', 'followPlayhead', 'dockTab',
  'browserWidth', 'dockHeight', 'browserOpen', 'dockOpen', 'theme', 'accent', 'custom', 'autosave', 'latencyHint',
  'inputDeviceId', 'outputDeviceId', 'inputGain', 'setupDone', 'metronome', 'lastNoteLength',
  'latencyMs', 'sampleRate', 'limiter', 'ceilingDb', 'protect', 'outputVolume', 'lookahead', 'autoStabilize', 'audioProfile', 'audioEngine', 'metronomeVolume', 'countInBars',
  'autoFallbackOutput', 'releaseMic', 'uiScale', 'reduceMotion', 'meterFps', 'showSplash', 'autosaveInterval', 'backups',
  'backupCount', 'backupInterval', 'openLastProject', 'historyLimit', 'notifyLevel', 'checkUpdates', 'showNews', 'showHints', 'showTooltips',
  'confirmDeletes', 'midiInput', 'recQuantize', 'lyricsOnRecord', 'exportBits', 'exportRate', 'exportNormalize', 'exportTail', 'seenWhatsNew',
];

/** Defaults of every persisted setting (Settings → "Reset to defaults" uses these). */
export const SETTING_DEFAULTS = {
  latencyHint: 'playback' as UIState['latencyHint'],
  latencyMs: 0,
  sampleRate: 0,
  limiter: true,
  ceilingDb: -0.3,
  protect: true,
  outputVolume: 1,
  lookahead: 0.2,
  autoStabilize: true,
  audioProfile: 5,
  audioEngine: 'full' as UIState['audioEngine'],
  metronomeVolume: 0.7,
  countInBars: 0,
  autoFallbackOutput: true,
  releaseMic: true,
  uiScale: 1,
  reduceMotion: false,
  meterFps: 60,
  showSplash: true,
  autosave: true,
  autosaveInterval: 45,
  backups: true,
  backupCount: 10,
  backupInterval: 10,
  openLastProject: true,
  historyLimit: 150,
  notifyLevel: 'all' as UIState['notifyLevel'],
  checkUpdates: true,
  showNews: true,
  showHints: true,
  titleBar: false,
  showTooltips: true,
  confirmDeletes: true,
  midiInput: '',
  recQuantize: true,
  lyricsOnRecord: true,
  exportBits: 24 as 16 | 24 | 32,
  exportRate: 44100,
  exportNormalize: false,
  exportTail: 2.5,
  followPlayhead: true,
};

/** Reads the saved settings; values of the wrong type are ignored (defaults win). */
export function loadPersisted(): Partial<UIState> {
  try {
    const raw = localStorage.getItem(PERSIST_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== 'object' || parsed === null) return {};
    const p = parsed as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const base = DEFAULT_STATE as unknown as Record<string, unknown>;
    for (const k of PERSISTED) {
      if (!(k in p)) continue;
      const v = p[k];
      const d = base[k];
      if (d === null || typeof v === typeof d) {
        if (typeof v === 'number' && !Number.isFinite(v)) continue;
        out[k] = v;
      }
    }
    if (out.snapMode !== 'grid') out.snapMode = 'off'; // the old "magnet" mode was removed in 1.1.1
    // 1.2: more robust audio defaults – the old defaults (smallest buffer,
    // 120 ms scheduling) crackled on many Windows laptops
    if (typeof p.audioProfile !== 'number' || p.audioProfile < 2) {
      if (out.latencyHint === 'interactive' && !out.latencyMs) out.latencyHint = 'balanced';
      if (out.lookahead === 0.12) out.lookahead = 0.2;
    }
    // 1.3.3: "most stable" output buffer as the default – beats still
    // stuttered now and then with "balanced" on some Windows PCs. Only the old
    // default is changed; a buffer someone picked themselves stays.
    if (typeof p.audioProfile !== 'number' || p.audioProfile < 3) {
      if ((out.latencyHint === 'balanced' || out.latencyHint === undefined) && !out.latencyMs) out.latencyHint = 'playback';
    }
    // 1.4.4: the dropouts of 1.3.3 – 1.4.3 came from Chromium switches /
    // process priorities in the desktop app (removed again). The automatic
    // fix had raised buffer and scheduling to the maximum and the audio test
    // may have picked the simple engine because of them – back to the
    // defaults that played cleanly in the test build. The output device stays.
    if (typeof p.audioProfile !== 'number' || p.audioProfile < 4) {
      out.latencyHint = 'playback';
      out.latencyMs = 0;
      out.audioEngine = 'full';
      out.lookahead = 0.2;
    }
    // 1.5.1: the test build that played cleanly on the stuttering PC started
    // with fresh settings (it had its own name), the normal app kept the old
    // ones – above all a chosen output device. Every setting of the sound
    // path goes back to exactly the test build's values once (Windows default
    // output device). Projects, look and other settings stay.
    if (typeof p.audioProfile !== 'number' || p.audioProfile < 5) {
      out.outputDeviceId = '';
      out.latencyHint = 'playback';
      out.latencyMs = 0;
      out.sampleRate = 0;
      out.audioEngine = 'full';
      out.lookahead = 0.2;
      out.autoStabilize = true;
      out.autoFallbackOutput = true;
      out.limiter = true;
      out.ceilingDb = -0.3;
      out.protect = true;
      out.meterFps = 60;
    }
    out.audioProfile = 5;
    return out as Partial<UIState>;
  } catch {
    return {};
  }
}

const DEFAULT_STATE: UIState = {
  selectedChannelId: null,
  selectedPatternId: null,
  selectedClipIds: [],
  selectedNoteIds: [],
  selectedMixerId: 'master',
  selectedTrackId: null,
  focus: 'playlist',
  playlistTool: 'draw',
  playlistSnap: PPQ,
  snapMode: 'off',
  playlistZoom: 22,
  trackHeight: 44,
  pianoSnap: PPQ / 4,
  pianoZoomX: 80,
  pianoZoomY: 16,
  pianoChannelId: null,
  lastNoteLength: PPQ / 4,
  dockTab: 'rack',
  browserWidth: 230,
  dockHeight: 330,
  browserOpen: true,
  dockOpen: true,
  windows: [],
  playing: false,
  recording: false,
  mode: 'pattern',
  metronome: false,
  typingKeyboard: false,
  theme: 'dark',
  accent: null,
  custom: { accent: '#f28c28', bg: '#16191d', panel: '#22272d', grid: '#2c343c', text: '#d7dde3' },
  inputDeviceId: '',
  outputDeviceId: '',
  inputGain: 1,
  monitoring: false,
  setupDone: false,
  ...SETTING_DEFAULTS,
  seenWhatsNew: '',
  toast: null,
  dragPayload: null,
};

export const useUI = create<UIState>(() => ({ ...DEFAULT_STATE, ...loadPersisted() }));

let persistTimer: ReturnType<typeof setTimeout> | null = null;
useUI.subscribe((s) => {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const out: Record<string, unknown> = {};
    for (const k of PERSISTED) out[k] = s[k];
    try { localStorage.setItem(PERSIST_KEY, JSON.stringify(out)); } catch { /* private mode */ }
  }, 300);
});

export const ui = () => useUI.getState();
export const setUI = (p: Partial<UIState> | ((s: UIState) => Partial<UIState>)) => useUI.setState(p);

let toastId = 0;
/**
 * Shows a short message. `important` info messages survive the "important only"
 * notification level; errors are always shown.
 */
export function toast(text: string, kind: 'info' | 'error' | 'ok' = 'info', important = false) {
  const level = useUI.getState().notifyLevel;
  if (kind !== 'error' && !important && (level === 'errors' || (level === 'important' && kind === 'info'))) return;
  const id = ++toastId;
  setUI({ toast: { text, kind, id } });
  setTimeout(() => {
    if (useUI.getState().toast?.id === id) setUI({ toast: null });
  }, kind === 'error' ? 5000 : 2600);
}

let zTop = 10;
export function openWindow(win: WindowKind) {
  const key = JSON.stringify(win);
  const s = useUI.getState();
  const existing = s.windows.find((w) => JSON.stringify(w.win) === key);
  zTop++;
  if (existing) {
    setUI({ windows: s.windows.map((w) => (w.id === existing.id ? { ...w, z: zTop } : w)) });
    return;
  }
  const n = s.windows.length;
  setUI({
    windows: [...s.windows, { id: `w${Date.now()}${n}`, win, x: 260 + (n % 6) * 28, y: 110 + (n % 6) * 28, z: zTop }],
  });
}

export function closeWindow(id: string) {
  setUI((s) => ({ windows: s.windows.filter((w) => w.id !== id) }));
}

export function focusWindow(id: string) {
  zTop++;
  setUI((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, z: zTop } : w)) }));
}

export function moveWindow(id: string, x: number, y: number) {
  setUI((s) => ({ windows: s.windows.map((w) => (w.id === id ? { ...w, x, y } : w)) }));
}
