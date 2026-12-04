// Stutter check: whenever the sound drops out, the scheduler comes too late or
// the window freezes while a song plays, a short note with what was going on
// at that moment is kept (and shown in the status bar). The report in
// Settings → Diagnostics then tells exactly where the stutter comes from.
import { create } from 'zustand';
import { engine } from '../audio/engine';
import { diagnostics } from '../audio/diagnostics';
import { uiLoad } from './components/frameLoop';
import { getProject } from '../state/store';
import { ui } from '../state/ui';
import { audioTestRunning } from './audioTest';

export type StutterKind = 'dropout' | 'late' | 'freeze';

export interface StutterEvent {
  time: number;
  kind: StutterKind;
  /** ms of sound missing / ms too late / ms the window was frozen */
  ms: number;
  context: string;
}

export const STUTTER_LABEL: Record<StutterKind, string> = {
  dropout: 'Sound card ran out of audio',
  late: 'Notes prepared too late (app was busy)',
  freeze: 'Window froze while playing',
};

export const useStutter = create<{ events: StutterEvent[] }>(() => ({ events: [] }));

/** What was going on – in plain words, without file or device names. */
export function stutterContext(): string {
  const s = ui();
  const p = getProject();
  const parts = [
    engine.transport?.playing ? 'playing' : 'stopped',
    `${engine.initialized ? engine.graph.voiceCount() : 0} voices`,
    `${p.channels.length} channels`,
    `${p.mixer.reduce((n, m) => n + m.inserts.filter((e) => !e.bypass).length, 0)} effects`,
    `buffer ${s.latencyMs > 0 ? `${s.latencyMs} ms` : s.latencyHint}`,
    `${engine.worklets ? 'full' : 'simple'} engine`,
    engine.currentSink ? 'chosen output device' : 'default output device',
    `look-ahead ${Math.round(s.lookahead * 1000)} ms`,
    `UI load ${Math.round(Math.min(1, uiLoad()) * 100)} %`,
    document.hasFocus() ? 'window in front' : 'other window in front',
  ];
  if (document.hidden) parts.push('window minimized');
  if (s.windows.length) parts.push(`${s.windows.length} windows open`);
  return parts.join(', ');
}

function add(kind: StutterKind, ms: number) {
  // the audio test causes and measures dropouts on purpose
  if (audioTestRunning()) return;
  const ev: StutterEvent = { time: Date.now(), kind, ms, context: stutterContext() };
  useStutter.setState((st) => ({ events: [...st.events, ev].slice(-50) }));
  diagnostics.log('warn', `stutter-${kind}`, `${STUTTER_LABEL[kind]} (${Math.round(ms)} ms) – ${ev.context}`);
}

let installed = false;

export function installStutterWatch() {
  if (installed) return;
  installed = true;
  // dropouts reported by the sound card
  engine.onEvent((e) => { if (e.type === 'glitch') add('dropout', e.seconds * 1000); });
  // the scheduler: notes that came too late
  let seen = diagnostics.counters.lateCallbacks;
  setInterval(() => {
    const late = diagnostics.counters.lateCallbacks;
    if (late > seen && engine.transport?.playing) add('late', diagnostics.worstLateMs);
    seen = late;
  }, 1000);
  // long freezes of the window while a song plays (the scheduler has 200+ ms
  // of notes ready, so these only stutter when they are very long – but they
  // show what keeps the computer busy)
  try {
    let last = 0;
    new PerformanceObserver((list) => {
      if (!engine.transport?.playing) return;
      for (const e of list.getEntries()) {
        if (e.duration < 150 || Date.now() - last < 5000) continue;
        last = Date.now();
        add('freeze', e.duration);
      }
    }).observe({ type: 'longtask', buffered: false });
  } catch { /* long tasks are not reported by this engine */ }
}
