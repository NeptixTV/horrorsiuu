// Settings → Diagnostics: live engine status, counters, event log and the
// repair tools (restart audio, rebuild mixer, panic, report).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';
import { diagnostics } from '../../audio/diagnostics';
import { APP_VERSION } from '../../admin/feed';
import { toast } from '../../state/ui';
import { Icon } from '../components/Icon';
import { Row, Section, Stat } from './controls';
import { STUTTER_LABEL, useStutter } from '../stutterWatch';
import { runAudioTest, testCases, useAudioTest } from '../audioTest';
import { AudioInput, isBluetoothCallDevice } from '../../audio/input';
import { ui } from '../../state/ui';
import { assets } from '../../audio/assets';
import { storage } from '../../project/storage';
import { getProject } from '../../state/store';

function useDiag() {
  return useSyncExternalStore((cb) => diagnostics.subscribe(cb), () => diagnostics.version);
}

const COUNTER_LABELS: Record<keyof typeof diagnostics.counters, string> = {
  lateCallbacks: 'Scheduler running late',
  skippedEvents: 'Skipped events',
  scheduleErrors: 'Scheduling errors',
  nanDetections: 'Broken signals blocked',
  runaways: 'Runaway signals stopped',
  limiterHits: 'Peaks caught by the limiter',
  graphResets: 'Mixer rebuilds',
  engineRestarts: 'Audio engine restarts',
  deviceChanges: 'Device changes',
  repairedProjects: 'Projects repaired',
  underruns: 'Dropouts of the sound card (crackles)',
};

/** Which output plays – without the device's name. */
async function outputDescription(): Promise<string> {
  const id = ui().outputDeviceId;
  if (!id || id === 'default') return 'Windows default device';
  const label = (await AudioInput.listDevices().catch(() => ({ outputs: [] as { deviceId: string; label: string }[] }))).outputs.find((o) => o.deviceId === id)?.label ?? '';
  const kind = isBluetoothCallDevice(label) ? ' (Bluetooth headset in call mode!)' : /bluetooth|airpods|buds|wh-|wf-/i.test(label) ? ' (Bluetooth)' : /usb/i.test(label) ? ' (USB)' : '';
  return `chosen device${kind}${engine.currentSink === id ? '' : ' – not found, default used'}`;
}

export function DiagnosticsSection() {
  useDiag();
  const [status, setStatus] = useState(engine.status());
  const [guard, setGuard] = useState(engine.guardStats);
  useEffect(() => {
    const id = setInterval(() => { setStatus(engine.status()); setGuard({ ...engine.guardStats }); }, 400);
    return () => clearInterval(id);
  }, []);
  const c = diagnostics.counters;
  const stutters = useStutter((s) => s.events);
  const test = useAudioTest();
  const chosenOut = !!ui().outputDeviceId && ui().outputDeviceId !== 'default';
  const cases = test.running || test.results.length ? test.cases : testCases(chosenOut);
  const startTest = async () => {
    try {
      const best = await runAudioTest();
      if (best) toast(best.dropouts === 0 ? `Found it: “${best.label}” had no dropouts – it is used from now on` : `Best was “${best.label}” (${best.dropouts} dropouts) – it is used from now on`, best.dropouts === 0 ? 'ok' : 'info', true);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };
  const healthy = status.state === 'running' && c.scheduleErrors === 0 && c.nanDetections === 0 && c.runaways === 0;

  /** How much audio is stored and held in memory – a full memory makes the whole PC (and the sound) stutter. */
  const memoryFacts = async (): Promise<Record<string, string | number>> => {
    const mb = (b: number) => `${Math.round(b / 1e6)} MB`;
    const meta = await storage.listAssetMeta().catch(() => []);
    const lib = meta.filter((m) => m.library);
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const p = getProject();
    return {
      mySounds: `${lib.length} (${mb(lib.reduce((n, m) => n + m.bytes, 0))} stored)`,
      storedAudio: mb(meta.reduce((n, m) => n + m.bytes, 0)),
      audioInMemory: mb(assets.bytes()),
      ...(heap ? { pageMemory: mb(heap) } : {}),
      project: `${p.channels.length} channels, ${p.clips.length} clips, ${p.patterns.length} patterns, ${p.mixer.reduce((n, m) => n + m.inserts.length, 0)} effects`,
    };
  };

  const copyReport = async () => {
    const text = diagnostics.report({
      version: APP_VERSION,
      platform: navigator.platform || 'unknown',
      state: status.state,
      sampleRate: status.sampleRate,
      baseLatencyMs: status.baseLatencyMs.toFixed(1),
      outputLatencyMs: status.outputLatencyMs.toFixed(1),
      worklets: status.worklets,
      guard: status.guard,
      inputOpen: status.inputOpen,
      buffer: ui().latencyMs > 0 ? `${ui().latencyMs} ms` : ui().latencyHint,
      engine: engine.worklets ? 'full' : 'simple',
      output: await outputDescription(),
      lookaheadMs: Math.round(ui().lookahead * 1000),
      cpuCores: navigator.hardwareConcurrency || 'unknown',
      memoryGB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 'unknown',
      stutters: stutters.length,
      ...(await memoryFacts()),
    });
    try {
      await navigator.clipboard.writeText(text);
      toast('Report copied – no device names or file paths; channel names from your project can appear in the events', 'ok');
    } catch {
      toast('Could not access the clipboard', 'error');
    }
  };

  const byKind = (k: keyof typeof STUTTER_LABEL) => stutters.filter((s) => s.kind === k).length;
  return (
    <>
      <Section title="Stutter check" hint="While a song plays, every dropout, late note or frozen window is noted here together with what was going on at that moment. If the studio stutters, press “Copy report” and send it – it shows exactly where it comes from.">
        <div className={`sc-health ${stutters.length ? 'warn' : 'ok'}`}>
          <Icon name={stutters.length ? 'info' : 'shield'} size={16} />
          {stutters.length
            ? `${stutters.length} stutter moment${stutters.length === 1 ? '' : 's'} since the start: ${byKind('dropout')} dropout${byKind('dropout') === 1 ? '' : 's'} of the sound card, ${byKind('late')}× notes too late, ${byKind('freeze')}× window frozen.`
            : 'No stutter noticed since the app started.'}
        </div>
        {stutters.length > 0 && (
          <div className="sc-list">
            {stutters.slice(-8).reverse().map((s) => (
              <div key={s.time + s.kind} className="sc-list-row">
                <Icon name="info" size={12} />
                <div className="sc-list-main">
                  <div>{new Date(s.time).toLocaleTimeString()} · {STUTTER_LABEL[s.kind]} ({Math.round(s.ms)} ms)</div>
                  <div className="sc-row-desc">{s.context}</div>
                </div>
              </div>
            ))}
          </div>
        )}
        <Row label="Find the best audio setting" desc={`Plays nothing and listens to the sound card: tries ${cases.length} engine / buffer${chosenOut ? ' / output device' : ''} variants for a few seconds each (about ${Math.round(cases.length * 6.5)} s) and keeps the one without dropouts. Leave this window in front while it runs.`}>
          <button className="btn primary" disabled={test.running} onClick={() => void startTest()}>{test.running ? `Testing ${test.step + 1} / ${cases.length}…` : 'Start the test'}</button>
        </Row>
        {(test.running || test.results.length > 0) && (
          <div className="sc-list">
            {cases.map((tc, i) => {
              const r = test.results.find((x) => x.label === tc.label);
              const now = test.running && i === test.step;
              return (
                <div key={tc.label} className={`sc-list-row ${test.best?.label === tc.label ? 'best' : ''}`}>
                  <Icon name={r ? (r.dropouts === 0 ? 'shield' : 'info') : now ? 'play' : 'history'} size={12} />
                  <div className="sc-list-main">
                    <div>{tc.label}{test.best?.label === tc.label ? ' – used now' : ''}</div>
                    <div className="sc-row-desc">{r ? `${r.dropouts} dropouts (${Math.round(r.lostMs)} ms missing) · ${r.latencyMs} ms latency` : now ? 'listening…' : 'waiting'}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="sc-inline">
          <button className="btn small" onClick={() => void copyReport()}><Icon name="copy" size={11} /> Copy report</button>
        </div>
      </Section>
      <Section title="Status">
        <div className={`sc-health ${healthy ? 'ok' : 'warn'}`}>
          <Icon name={healthy ? 'shield' : 'info'} size={16} />
          {healthy ? 'Audio is running normally.' : status.state !== 'running' ? `Audio is ${status.state} – click anywhere in the app or press “Restart audio engine”.` : 'Problems were detected and repaired automatically – see the log below.'}
        </div>
        <div className="sc-stats">
          <Stat label="Engine" value={status.state} warn={status.state !== 'running'} />
          <Stat label="Sample rate" value={`${status.sampleRate} Hz`} />
          <Stat label="Base latency" value={`${status.baseLatencyMs.toFixed(1)} ms`} />
          <Stat label="Output latency" value={`${status.outputLatencyMs.toFixed(1)} ms`} />
          <Stat label="Voices" value={status.voices} />
          <Stat label="Mixer strips / instruments" value={`${status.strips} / ${status.channels}`} />
          <Stat label="AudioWorklet" value={status.worklets ? 'yes' : 'no'} warn={!status.worklets} />
          <Stat label="Output guard" value={status.guard} />
          <Stat label="Limiter now" value={guard.reductionDb < -0.1 ? `${guard.reductionDb.toFixed(1)} dB` : 'idle'} warn={guard.reductionDb < -3} />
          <Stat label="Output muted" value={guard.muted ? 'yes (protection)' : 'no'} warn={guard.muted} />
          <Stat label="Microphone" value={status.inputOpen ? 'open' : 'closed'} />
          <Stat label="Worst scheduler delay" value={`${diagnostics.worstLateMs.toFixed(0)} ms`} warn={diagnostics.worstLateMs > 100} />
        </div>
      </Section>
      <Section title="Repair tools" hint="Use these if the sound is stuck, distorted or silent. Your project is not changed.">
        <Row label="Restart audio engine" desc="Closes and re-opens the audio device and rebuilds everything. Fixes most device problems (headphones changed, sound gone).">
          <button className="btn primary" onClick={() => void engine.restart('restart button').then(() => toast('Audio engine restarted', 'ok'))}>Restart</button>
        </Row>
        <Row label="Rebuild mixer" desc="Recreates all mixer and instrument nodes (clears stuck effects and echoes).">
          <button className="btn" onClick={() => engine.resetGraph('rebuild button')}>Rebuild</button>
        </Row>
        <Row label="Panic" desc="Stops all sounding notes, echoes and reverb tails immediately.">
          <button className="btn danger" onClick={() => engine.panic()}>Panic</button>
        </Row>
      </Section>
      <Section title="Counters">
        <div className="sc-stats">
          {(Object.keys(COUNTER_LABELS) as (keyof typeof c)[]).map((k) => <Stat key={k} label={COUNTER_LABELS[k]} value={c[k]} warn={(k === 'scheduleErrors' || k === 'nanDetections' || k === 'runaways') && c[k] > 0} />)}
        </div>
      </Section>
      <Section title="Event log" hint="Stays on this computer. “Copy report” puts a summary on the clipboard – without device names or file names – so you can send it along with a bug report.">
        <div className="sc-inline">
          <button className="btn small" onClick={() => void copyReport()}><Icon name="copy" size={11} /> Copy report</button>
          <button className="btn small ghost" onClick={() => diagnostics.clear()}>Clear</button>
        </div>
        <div className="sc-log">
          {diagnostics.entries.length === 0 && <div className="sc-log-empty">No events yet.</div>}
          {[...diagnostics.entries].reverse().slice(0, 120).map((e, i) => (
            <div key={`${e.time}-${i}`} className={`sc-log-row ${e.level}`}>
              <span className="sc-log-time">{new Date(e.time).toLocaleTimeString()}</span>
              <span className="sc-log-code">{e.code}</span>
              <span className="sc-log-text">{e.text}</span>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
