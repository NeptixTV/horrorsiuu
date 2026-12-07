// Sample Lab → Flip: one click turns the sample into a finished beat. Pick a
// genre, a pitch (like a record) and how long the chops are; "Flip it"
// listens to the sample, cuts it, builds the phrase, 808, drums and
// arrangement and plays the drop as a preview. "Another flip" rolls a new
// version of the same chops in a second. Then open it as a new beat or put
// just the flip (sampler + two phrases) into the open project.
import { useEffect, useRef, useState } from 'react';
import { assets } from '../../audio/assets';
import { engine } from '../../audio/engine';
import { renderProject } from '../../audio/render';
import { ensureProjectSounds } from '../../audio/pro/loader';
import { PRO_KITS } from '../../audio/pro/catalog';
import { labFlip, type FlipInfo } from '../../audio/sampleLab';
import { keyLabel } from '../../audio/sampleLab/key';
import { BEAT_GENRES } from '../../project/beatStarter';
import { createFlipProject, FLIP_ROOT, keySource, planFlip, type FlipDensity, type FlipOptions, type FlipPlan } from '../../project/flip';
import { loadNewProject, markAssetPending, registerAsset } from '../../project/manager';
import { addChannel, updateSampler } from '../../state/actions';
import { makePattern } from '../../state/defaults';
import { getProject, update, useProject } from '../../state/store';
import { TICKS_PER_STEP, type Project } from '../../state/types';
import { setUI, toast } from '../../state/ui';
import { uid } from '../../state/utils';
import { Icon } from '../components/Icon';
import { diagnostics } from '../../audio/diagnostics';

interface Prepared {
  id: string;
  buffer: AudioBuffer;
  info: FlipInfo;
}

interface Result {
  opts: FlipOptions;
  prep: Prepared;
  plan: FlipPlan;
  project: Project;
  preview: AudioBuffer;
}

const BAR = 16 * TICKS_PER_STEP;
const PITCHES = [-3, -2, -1, 0, 1, 2];
const DENSITIES: [FlipDensity, string, string][] = [
  ['auto', 'Auto', 'Chops at the hits of the sample, 1/8 or longer'],
  ['long', 'Long phrases', 'Fewer, longer chops – soulful loops, vocals'],
  ['short', 'Short stabs', 'Many short chops – choppy, bouncy flips'],
];
const newSeed = () => (Math.random() * 0xffffffff) >>> 0;

export function FlipPanel({ buffer, name, nameBpm, busy, setBusy }: {
  buffer: AudioBuffer;
  name: string;
  /** tempo of the sample if known (file name / typed in) */
  nameBpm: number | null;
  busy: boolean;
  setBusy: (b: { label: string; p: number } | null) => void;
}) {
  const [genre, setGenre] = useState('trap');
  const [pitch, setPitch] = useState(0);
  const [density, setDensity] = useState<FlipDensity>('auto');
  const [result, setResult] = useState<Result | null>(null);
  const [playing, setPlaying] = useState(false);
  const cache = useRef(new Map<string, Prepared>());
  const src = useRef<AudioBufferSourceNode | null>(null);

  const stopPreview = () => {
    try { src.current?.stop(); } catch { /* ended */ }
    src.current = null;
    setPlaying(false);
  };
  const playPreview = (b: AudioBuffer) => {
    if (!engine.initialized) return;
    stopPreview();
    void engine.resume();
    const node = engine.ctx.createBufferSource();
    node.buffer = b;
    node.loop = true;
    node.loopEnd = Math.max(0.1, b.duration - 0.6); // without the tail
    node.connect(engine.masterOut);
    node.start(engine.ctx.currentTime + 0.03);
    src.current = node;
    setPlaying(true);
  };
  useEffect(() => () => { try { src.current?.stop(); } catch { /* ended */ } }, []);
  // a new sound (edited in the lab): prepare again
  useEffect(() => { cache.current.clear(); setResult(null); }, [buffer]);

  /** Tempo-matched sound and its chops (kept, so re-rolls are instant). */
  const prepare = async (bpm: number, d: FlipDensity, progress: (p: number) => void): Promise<Prepared> => {
    const key = `${bpm}|${d}|${nameBpm ?? ''}`;
    const hit = cache.current.get(key);
    if (hit) {
      if (!assets.has(hit.id)) assets.add(hit.id, hit.buffer, `${name} (flip)`);
      return hit;
    }
    const r = await labFlip(buffer, { genreBpm: bpm, density: d, nameBpm }, progress);
    const prep = { id: uid('au'), buffer: r.buffer, info: r.info };
    const i = r.info;
    diagnostics.log('info', 'flip', `Flip analysis: ${keyLabel(i.key, i.mode)} (sure ${i.keyConfidence.toFixed(2)}, tonality ${i.keyTonality.toFixed(2)}), ${i.melodic ? 'melodic' : 'hits'}, sample ${i.sampleBpm ?? '?'} BPM → ${i.bpm} BPM ×${i.ratio.toFixed(3)}, ${i.chops.length} chops`);
    assets.add(prep.id, prep.buffer, `${name} (flip)`);
    cache.current.set(key, prep);
    return prep;
  };

  const flip = async (seed: number) => {
    if (busy) return;
    stopPreview();
    const label = 'Flipping';
    setBusy({ label, p: 0 });
    try {
      const g = BEAT_GENRES.find((x) => x.id === genre) ?? BEAT_GENRES[0];
      const kit = PRO_KITS.find((k) => k.id === g.kit) ?? PRO_KITS[0];
      const prep = await prepare(kit.bpm, density, (p) => setBusy({ label: 'Listening to the sample', p: p * 0.6 }));
      if (prep.info.chops.length < 2) {
        toast('The sample is too short or too quiet to flip – try a longer sample (a loop or a phrase)', 'error', true);
        return;
      }
      const opts: FlipOptions = { genre, pitch, density, seed };
      const plan = planFlip(prep.info, opts);
      const project = createFlipProject(prep.info, plan, opts, { id: prep.id, name, duration: prep.buffer.duration, sampleRate: prep.buffer.sampleRate, channels: prep.buffer.numberOfChannels });
      const preview = await renderProject({ ...project, loop: { enabled: true, start: 4 * BAR, end: 8 * BAR } }, {
        mode: 'song', range: 'loop', tail: 0.6, onProgress: (p) => setBusy({ label: 'Building the beat', p: 0.6 + p * 0.4 }),
      });
      setResult({ opts, prep, plan, project, preview });
      playPreview(preview);
    } catch (err) {
      toast(`Flip failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const openBeat = async () => {
    if (!result) return;
    if (useProject.getState().dirty && !confirm('Open the flip as a new beat? Unsaved changes of the current project are discarded (Ctrl+S saves first).')) return;
    stopPreview();
    const { prep, project } = result;
    if (!assets.has(prep.id)) assets.add(prep.id, prep.buffer, `${name} (flip)`);
    markAssetPending(prep.id);
    loadNewProject(project, '✨ Flip ready – the song plays (Space stops)');
    const p = getProject();
    const sampler = p.channels.find((c) => c.kind === 'sampler');
    setUI({ dockOpen: true, dockTab: 'piano', selectedPatternId: p.patterns[0]?.id ?? null, pianoChannelId: sampler?.id ?? null, selectedChannelId: sampler?.id ?? null });
    engine.transport?.setMode('song');
    await ensureProjectSounds(p, 8000);
    void engine.resume().then(() => engine.transport?.play(0));
  };

  /** Only the flip – sampler with the chops and both phrases – into the open project (its tempo). */
  const addHere = async () => {
    if (busy) return;
    stopPreview();
    setBusy({ label: 'Flipping', p: 0 });
    try {
      const proj = getProject();
      const prep = await prepare(proj.bpm, density, (p) => setBusy({ label: 'Listening to the sample', p }));
      if (prep.info.chops.length < 2) {
        toast('The sample is too short or too quiet to flip', 'error');
        return;
      }
      const opts: FlipOptions = { genre, pitch, density, seed: result?.opts.seed ?? newSeed() };
      const plan = planFlip(prep.info, opts);
      markAssetPending(prep.id);
      registerAsset(prep.id, `${name} (flip)`);
      const ch = addChannel('sampler', { assetId: prep.id, name: `${name} flip`.slice(0, 40), rootNote: FLIP_ROOT });
      updateSampler(ch, { slices: plan.slices, sliceMode: true, rootNote: FLIP_ROOT, tune: pitch, attack: 0.002, release: 0.05, velocity: 0.35 });
      const count = getProject().patterns.length;
      const a = makePattern(count + 1, 64);
      a.name = `Flip A · ${name}`.slice(0, 40);
      a.notes[ch] = plan.hookA.map((n) => ({ ...n, id: uid('n') }));
      const b = makePattern(count + 2, 64);
      b.name = `Flip B · ${name}`.slice(0, 40);
      b.notes[ch] = plan.hookB.map((n) => ({ ...n, id: uid('n') }));
      update('Add sample flip', (d) => { d.patterns.push(a, b); });
      setUI({ selectedPatternId: a.id, pianoChannelId: ch, selectedChannelId: ch, dockOpen: true, dockTab: 'piano' });
      toast(`Flip added: “${name} flip” sampler with the patterns Flip A and Flip B (${keyLabel(plan.key, plan.mode)}) – paint them into the playlist`, 'ok', true);
    } catch (err) {
      toast(`Flip failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const info = result?.prep.info;
  return (
    <div className="lab-panel flip-panel">
      <div className="lab-row">
        <div className="lab-col">
          <span className="label">Style of the beat</span>
          <div className="se-toolbar flip-genres">
            {BEAT_GENRES.map((g) => (
              <button key={g.id} className={`btn small ${genre === g.id ? 'on' : ''}`} title={g.description} onClick={() => setGenre(g.id)}>
                {g.emoji} {g.name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="lab-row">
        <div className="lab-col">
          <span className="label" title="Played like a record: lower is slower and darker">Pitch (like a record)</span>
          <div className="se-toolbar">
            {PITCHES.map((v) => <button key={v} className={`btn small ${pitch === v ? 'on' : ''}`} onClick={() => setPitch(v)}>{v > 0 ? `+${v}` : v}</button>)}
          </div>
        </div>
        <div className="lab-col">
          <span className="label">Chops</span>
          <div className="se-toolbar">
            {DENSITIES.map(([v, l, t]) => <button key={v} className={`btn small ${density === v ? 'on' : ''}`} title={t} onClick={() => setDensity(v)}>{l}</button>)}
          </div>
        </div>
      </div>
      <div className="se-toolbar">
        <button className="btn primary" disabled={busy} onClick={() => void flip(newSeed())} title="Listens to the sample and builds a whole beat from its chops – the drop plays as a preview">
          <Icon name="wand" size={12} /> Flip it
        </button>
        <button className="btn" disabled={busy || !result} onClick={() => void flip(newSeed())} title="Same chops, a new phrase and 808 line">
          <Icon name="dice" size={12} /> Another flip
        </button>
        {result && (
          <button className="btn" disabled={busy} onClick={() => (playing ? stopPreview() : playPreview(result.preview))}>
            <Icon name={playing ? 'stop' : 'play'} size={11} /> {playing ? 'Stop' : 'Play the drop'}
          </button>
        )}
      </div>
      {result && info && (
        <div className="flip-result">
          <div className="flip-facts">
            <span><b>{keyLabel(result.plan.key, result.plan.mode)}</b>{{ sample: '', tone: ' (drums – on the note of the kick)', genre: ' (no clear key – the genre’s key)' }[keySource(info)]}</span>
            <span><b>{result.plan.bpm}</b> BPM{Math.abs(info.ratio - 1) > 0.005 ? ` · sample ${info.sampleBpm} BPM stretched ×${info.ratio.toFixed(2)}` : ''}</span>
            <span><b>{info.chops.length}</b> chops · {result.plan.palette.length} in the phrase</span>
            <span>{keySource(info) === 'sample' ? '808 follows the notes of the sample' : '808 on the key'}</span>
          </div>
          <div className="se-toolbar">
            <button className="btn primary" disabled={busy} onClick={() => void openBeat()} title="A new project: intro, drop, break, drop 2, outro – everything editable">
              <Icon name="play" size={11} /> Open as new beat
            </button>
            <button className="btn" disabled={busy} onClick={() => void addHere()} title="Adds a sampler with the chops and the phrases Flip A / Flip B to the open project (in its tempo)">
              <Icon name="plus" size={11} /> Add flip to this project
            </button>
          </div>
        </div>
      )}
      <p className="set-hint">
        Works with loops, soul / piano / guitar phrases, vocals and whole beats. The flip finds the key and tempo, picks the
        best chops, plays them as a catchy phrase (the hook comes back), adds an 808 that follows the sample, drums, a riser
        into the drop and a mix. Not your taste? <b>Another flip</b> – or change the style.
      </p>
    </div>
  );
}
