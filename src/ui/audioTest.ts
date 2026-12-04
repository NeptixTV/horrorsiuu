// "Find the best audio setting": restarts the sound with several engine
// variants on THIS computer, counts the sound card's dropouts for a few
// seconds each and keeps the variant without (or with the fewest) dropouts.
// Needed because stutter can come from how the browser engine and Windows
// deliver the sound – not only from a busy computer.
import { create } from 'zustand';
import { engine, type EngineConfig } from '../audio/engine';
import { diagnostics } from '../audio/diagnostics';
import { setUI, ui, type UIState } from '../state/ui';

export interface TestCase {
  label: string;
  config: EngineConfig;
  setting: Pick<UIState, 'latencyHint' | 'latencyMs' | 'audioEngine'>;
  /** 'default': this variant plays through the Windows default device instead of the chosen one */
  output?: 'chosen' | 'default';
}

export interface TestResult {
  label: string;
  dropouts: number;
  lostMs: number;
  latencyMs: number;
  setting: TestCase['setting'];
  output?: TestCase['output'];
}

const full = (latencyHint: UIState['latencyHint'], latencyMs = 0): TestCase => ({
  label: `Full engine · ${latencyMs ? `${latencyMs} ms` : latencyHint}`,
  config: { latencyHint, latencyMs, sampleRate: 0, worklets: true },
  setting: { latencyHint, latencyMs, audioEngine: 'full' },
});
const simple = (latencyHint: UIState['latencyHint'], latencyMs = 0): TestCase => ({
  label: `Simple engine · ${latencyMs ? `${latencyMs} ms` : latencyHint}`,
  config: { latencyHint, latencyMs, sampleRate: 0, worklets: false },
  setting: { latencyHint, latencyMs, audioEngine: 'simple' },
});

/** The variants, from most direct to safest; both engines with each buffer. */
export const TEST_CASES: TestCase[] = [
  full('interactive'), full('balanced'), full('playback'),
  simple('interactive'), simple('balanced'), simple('playback'),
  full('playback', 120), simple('playback', 120),
];

const onDefault = (c: TestCase): TestCase => ({ ...c, label: `${c.label} · Windows default device`, output: 'default' });

/** With a chosen output device, a few variants also play through the Windows default device. */
export function testCases(chosenOutput: boolean): TestCase[] {
  return chosenOutput
    ? [...TEST_CASES, onDefault(full('balanced')), onDefault(full('playback')), onDefault(simple('balanced')), onDefault(simple('playback'))]
    : TEST_CASES;
}

/**
 * The winner: fewest lost milliseconds; on a tie the full engine (all
 * features), then the latency closest to 100 ms – enough room for busy
 * moments without feeling sluggish.
 */
export function pickBest(results: TestResult[]): TestResult | null {
  if (!results.length) return null;
  return [...results].sort((a, b) => {
    const lost = Math.round(a.lostMs / 5) - Math.round(b.lostMs / 5);
    if (lost) return lost;
    if (a.setting.audioEngine !== b.setting.audioEngine) return a.setting.audioEngine === 'full' ? -1 : 1;
    return Math.abs(a.latencyMs - 100) - Math.abs(b.latencyMs - 100);
  })[0];
}

interface TestState {
  running: boolean;
  step: number;
  results: TestResult[];
  best: TestResult | null;
  cases: TestCase[];
}
export const useAudioTest = create<TestState>(() => ({ running: false, step: 0, results: [], best: null, cases: TEST_CASES }));

/** true while the test switches engines (the auto-stabilizer keeps still). */
export const audioTestRunning = () => useAudioTest.getState().running;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function stats() {
  const s = (engine.ctx as AudioContext & { playbackStats?: { underrunEvents: number; underrunDuration: number } }).playbackStats;
  return s ? { events: s.underrunEvents, seconds: s.underrunDuration } : null;
}

export async function runAudioTest(secondsEach = 5): Promise<TestResult | null> {
  if (useAudioTest.getState().running || !engine.initialized) return null;
  if (!engine.canCountDropouts) throw new Error('This engine cannot count dropouts (needs the desktop app or a current Chrome / Edge).');
  engine.transport?.stop();
  const chosen = ui().outputDeviceId && ui().outputDeviceId !== 'default' ? ui().outputDeviceId : '';
  const cases = testCases(!!chosen);
  useAudioTest.setState({ running: true, step: 0, results: [], best: null, cases });
  const results: TestResult[] = [];
  try {
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      useAudioTest.setState({ step: i });
      engine.preferredOutput = c.output === 'default' ? '' : chosen;
      await engine.restart(`audio test: ${c.label}`, c.config);
      await engine.resume();
      await wait(1500); // the device settles
      const a = stats();
      await wait(secondsEach * 1000);
      const b = stats();
      if (!a || !b) continue;
      const r: TestResult = {
        label: c.label,
        dropouts: b.events - a.events,
        lostMs: Math.max(0, (b.seconds - a.seconds) * 1000),
        latencyMs: Math.round(((engine.ctx.baseLatency || 0) + (engine.ctx.outputLatency || 0)) * 1000),
        setting: c.setting,
        output: c.output,
      };
      results.push(r);
      useAudioTest.setState({ results: [...results] });
      diagnostics.log('info', 'audio-test', `${r.label}: ${r.dropouts} dropouts (${Math.round(r.lostMs)} ms lost), ${r.latencyMs} ms latency`);
    }
  } finally {
    const best = pickBest(results);
    const s = ui();
    const keep = best?.setting ?? { latencyHint: s.latencyHint, latencyMs: s.latencyMs, audioEngine: s.audioEngine };
    setUI(keep);
    // the Windows default device was clearly better: use it from now on
    if (best?.output === 'default') {
      setUI({ outputDeviceId: '' });
      engine.preferredOutput = '';
      diagnostics.log('info', 'audio-test', 'The Windows default output device had fewer dropouts – Goofy Studio uses it from now on');
    } else {
      engine.preferredOutput = chosen;
    }
    await engine.restart('audio test finished', { latencyHint: keep.latencyHint, latencyMs: keep.latencyMs, sampleRate: s.sampleRate, worklets: keep.audioEngine !== 'simple' });
    if (best) diagnostics.log('info', 'audio-test', `Best setting kept: ${best.label} (${best.dropouts} dropouts in the test)`);
    useAudioTest.setState({ running: false, best });
  }
  return useAudioTest.getState().best;
}
