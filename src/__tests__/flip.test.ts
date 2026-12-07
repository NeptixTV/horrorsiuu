import { describe, expect, it } from 'vitest';
import { bestRoot, chroma, detectKey, scalePcs } from '../audio/sampleLab/key';
import { chooseTempo, describeChops, flipCuts, prepareFlip, type FlipChop, type FlipInfo } from '../audio/sampleLab/flip';
import { beatShuffle, stutterEnd } from '../audio/sampleLab/vary';
import { createFlipProject, FLIP_ROOT, planFlip, rankChops } from '../project/flip';
import { normalizeProject } from '../state/normalize';
import { TICKS_PER_STEP } from '../state/types';

const SR = 44100;
const BAR = 16 * TICKS_PER_STEP;

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** Chords (MIDI notes) one after another, each `sec` long, with a few overtones and a soft attack. */
function chords(list: number[][], sec: number): Float32Array {
  const n = Math.round(sec * SR);
  const x = new Float32Array(n * list.length);
  list.forEach((notes, c) => {
    for (const m of notes) {
      const f = hz(m);
      for (let i = 0; i < n; i++) {
        const env = Math.min(1, i / 400) * Math.exp(-i / (SR * 1.5));
        const t = i / SR;
        x[c * n + i] += (0.18 * Math.sin(2 * Math.PI * f * t) + 0.06 * Math.sin(4 * Math.PI * f * t) + 0.03 * Math.sin(6 * Math.PI * f * t)) * env;
      }
    }
  });
  return x;
}

/** A drum-like loop: noise hits every 1/8 at `bpm`, louder on the beat. */
function drumLoop(bpm: number, bars: number, seed = 3): Float32Array {
  const eighth = Math.round((60 / bpm / 2) * SR);
  const x = new Float32Array(eighth * 8 * bars);
  let s = seed;
  const noise = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 * 2 - 1; };
  for (let k = 0; k < 8 * bars; k++) {
    const amp = k % 2 === 0 ? 0.8 : 0.35;
    for (let i = 0; i < eighth; i++) x[k * eighth + i] = amp * noise() * Math.exp(-i / (SR * 0.03));
  }
  return x;
}

describe('key detection', () => {
  it('finds C major in I – IV – V – I', () => {
    const x = chords([[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67, 48]], 0.8);
    const k = detectKey(chroma(x, SR));
    expect(k).toMatchObject({ key: 0, mode: 'major' });
  });

  it('finds A minor in i – iv – V – i', () => {
    const x = chords([[57, 60, 64, 45], [62, 65, 69], [64, 68, 71], [57, 60, 64, 45]], 0.8);
    const k = detectKey(chroma(x, SR));
    expect(k).toMatchObject({ key: 9, mode: 'minor' });
  });

  it('moved up a whole tone it finds D major', () => {
    const x = chords([[62, 66, 69], [67, 71, 74], [69, 73, 76], [62, 66, 69, 50]], 0.8);
    expect(detectKey(chroma(x, SR))).toMatchObject({ key: 2, mode: 'major' });
  });

  it('noise and drums have no clear key', () => {
    let s = 7;
    const noise = new Float32Array(SR * 2).map(() => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 4294967296) * 2 - 1; });
    expect(detectKey(chroma(noise, SR)).confidence).toBeLessThan(0.15);
    expect(detectKey(chroma(drumLoop(100, 2), SR)).confidence).toBeLessThan(0.15);
    const tonal = detectKey(chroma(chords([[57, 60, 64, 45], [62, 65, 69], [64, 68, 71]], 0.8), SR));
    expect(tonal.confidence).toBeGreaterThan(0.3);
  });

  it('the bass root follows the chord of a part', () => {
    const f = chords([[65, 69, 72, 53]], 1); // F major in C
    expect(bestRoot(chroma(f, SR), 0, 'major')).toBe(5);
    const g = chords([[67, 71, 74, 55]], 1);
    expect(bestRoot(chroma(g, SR), 0, 'major')).toBe(7);
    expect(scalePcs(9, 'minor')).toEqual([9, 11, 0, 2, 4, 5, 7]);
  });
});

describe('flip tempo and chops', () => {
  it('keeps a close tempo, uses half / double time, stretches only moderately', () => {
    expect(chooseTempo(138, 0.8, 140)).toEqual({ bpm: 138, ratio: 1 });
    expect(chooseTempo(70, 0.8, 140)).toEqual({ bpm: 140, ratio: 1 });
    const r = chooseTempo(120, 0.8, 140);
    expect(r.bpm).toBe(140);
    expect(r.ratio).toBeCloseTo(120 / 140, 5);
    expect(chooseTempo(null, 0, 90)).toEqual({ bpm: 90, ratio: 1 });
    expect(chooseTempo(100, 0.05, 90)).toEqual({ bpm: 90, ratio: 1 });
    expect(chooseTempo(200, 0.9, 82).ratio).toBeCloseTo(100 / 82, 5); // half time, stretched a little
    // too far away: the sample's tempo wins (no stretch that would sound processed)
    expect(chooseTempo(100, 0.9, 140)).toEqual({ bpm: 100, ratio: 1 });
    // a melody is stretched only a little, otherwise it keeps the genre tempo unstretched
    expect(chooseTempo(90, 0.9, 140, 1.12, true)).toEqual({ bpm: 140, ratio: 1 });
    expect(chooseTempo(132, 0.9, 140, 1.12, true)).toEqual({ bpm: 132, ratio: 1 }); // close: its own tempo
    expect(chooseTempo(126, 0.9, 140, 1.12, true).ratio).toBeCloseTo(126 / 140, 5);
  });

  it('cuts a chord progression at its chords, not inside them', () => {
    const x = chords([[57, 60, 64], [62, 65, 69], [64, 68, 71], [57, 60, 64]], 0.85);
    const cuts = flipCuts(x, SR, 140, 'auto');
    expect(cuts.length).toBeGreaterThanOrEqual(4);
    expect(cuts.length).toBeLessThanOrEqual(16);
    const n = Math.round(0.85 * SR);
    for (const c of [1, 2, 3]) expect(cuts.some((p) => Math.abs(p - c * n) < SR * 0.03)).toBe(true);
    // never closer than half a beat
    for (let i = 1; i < cuts.length; i++) expect(cuts[i] - cuts[i - 1]).toBeGreaterThanOrEqual(Math.floor((60 / 140 / 2) * SR) - 1);
    const chops = describeChops(x, SR, cuts);
    expect(chops).toHaveLength(cuts.length);
    expect(chops.every((c) => c.chroma.length === 12 && Number.isFinite(c.level))).toBe(true);
    // "long" makes fewer, "short" more
    expect(flipCuts(x, SR, 140, 'long').length).toBeLessThanOrEqual(cuts.length);
    expect(flipCuts(x, SR, 140, 'short').length).toBeGreaterThanOrEqual(cuts.length);
  });

  it('prepares a drum loop: tempo matched, chops in time', () => {
    const loop = drumLoop(100, 2);
    const { channels, info } = prepareFlip([loop], SR, { genreBpm: 90, density: 'auto', nameBpm: 100 });
    expect(info.sampleBpm).toBe(100);
    expect(info.bpm).toBe(90);
    expect(info.ratio).toBeCloseTo(100 / 90, 3);
    expect(channels[0].length).toBeGreaterThan(loop.length * 1.08);
    expect(info.length).toBe(channels[0].length);
    expect(info.chops.length).toBeGreaterThanOrEqual(4);
    expect(info.melodic).toBe(false);
  });

  it('a melody far from the genre tempo is not stretched', () => {
    const x = chords([[57, 60, 64], [62, 65, 69], [64, 68, 71], [57, 60, 64]], 0.6);
    const { channels, info } = prepareFlip([x], SR, { genreBpm: 140, density: 'auto', nameBpm: 90 });
    expect(info.melodic).toBe(true);
    expect(info).toMatchObject({ bpm: 140, ratio: 1 });
    expect(channels[0].length).toBe(x.length);
  });
});

function fakeInfo(): FlipInfo {
  // 8 chops of a sample in A minor: chops 0, 2, 5 are loud and in key, 7 is almost silent
  const unit = SR / 2;
  const c = (pcs: number[]) => Array.from({ length: 12 }, (_, i) => (pcs.includes(i) ? 1 : 0.05));
  const chops: FlipChop[] = [
    { start: 0, end: unit, level: -12, chroma: c([9, 0, 4]) },
    { start: unit, end: 2 * unit, level: -20, chroma: c([1, 6]) },
    { start: 2 * unit, end: 3 * unit, level: -13, chroma: c([2, 5, 9]) },
    { start: 3 * unit, end: 4 * unit, level: -18, chroma: c([4, 8, 11]) },
    { start: 4 * unit, end: 5 * unit, level: -19, chroma: c([0, 4, 7]) },
    { start: 5 * unit, end: 6 * unit, level: -12, chroma: c([5, 9, 0]) },
    { start: 6 * unit, end: 7 * unit, level: -22, chroma: c([7, 11, 2]) },
    { start: 7 * unit, end: 8 * unit, level: -60, chroma: c([3]) },
  ];
  return { bpm: 140, ratio: 1, sampleBpm: null, key: 9, mode: 'minor', keyConfidence: 0.6, keyTonality: 0.6, chroma: c([9, 0, 4, 2, 5, 7, 11]), melodic: true, chops, sampleRate: SR, length: 8 * unit };
}

describe('flip plan', () => {
  it('ranks loud chops in key first, leaves out silence', () => {
    const info = fakeInfo();
    const r = rankChops(info.chops, SR, 9, 'minor', true);
    expect(r.slice(0, 2).sort()).toEqual([0, 5]);
    expect(r).not.toContain(7);
  });

  it('builds two 4-bar phrases on the chop keys: call, answer, call again, ending', () => {
    const info = fakeInfo();
    const plan = planFlip(info, { genre: 'trap', pitch: 0, density: 'auto', seed: 42 });
    for (const hook of [plan.hookA, plan.hookB]) {
      expect(hook[0].start).toBe(0);
      expect(hook.every((n) => n.start >= 0 && n.start + n.length <= 4 * BAR)).toBe(true);
      expect(hook.every((n) => n.pitch >= FLIP_ROOT && n.pitch < FLIP_ROOT + 8)).toBe(true);
      expect(hook.every((n) => n.velocity > 0.5 && n.velocity <= 1)).toBe(true);
      // bar 3 repeats bar 1
      const bar = (b: number) => hook.filter((n) => n.start >= b * BAR && n.start < (b + 1) * BAR).map((n) => [n.start - b * BAR, n.pitch, n.length]);
      expect(bar(2)).toEqual(bar(0));
      expect(hook.some((n) => n.pitch === FLIP_ROOT + 7)).toBe(false); // the silent chop is never played
    }
    // the 808 roots are in A minor
    const scale = new Set([9, 11, 0, 2, 4, 5, 7]);
    expect([...plan.rootsA, ...plan.rootsB].every((r) => scale.has(r))).toBe(true);
    expect(plan.slices).toHaveLength(7);
    // same seed → same beat, another seed → another one
    expect(planFlip(info, { genre: 'trap', pitch: 0, density: 'auto', seed: 42 })).toEqual(plan);
    const other = [1, 2, 3, 4, 5].map((s) => planFlip(info, { genre: 'trap', pitch: 0, density: 'auto', seed: s }).hookA);
    expect(other.some((h) => JSON.stringify(h) !== JSON.stringify(plan.hookA))).toBe(true);
  });

  it('a drum loop without notes gets the genre key', () => {
    const info = { ...fakeInfo(), melodic: false, keyConfidence: 0.05, key: 2, mode: 'major' as const, chroma: new Array(12).fill(0) };
    // one held tone (a tuned kick): the genre's mode on that tone
    const kick = new Array(12).fill(0);
    kick[6] = 1;
    expect(planFlip({ ...info, chroma: kick }, { genre: 'trap', pitch: 0, density: 'auto', seed: 1 })).toMatchObject({ key: 6, mode: 'minor', rootsA: [6, 6, 6, 6] });
    // a whole beat (many hits, but chords in it) keeps its own key
    expect(planFlip({ ...fakeInfo(), melodic: false, keyConfidence: 0.5 }, { genre: 'trap', pitch: 0, density: 'auto', seed: 1 }).key).toBe(9);
    expect(planFlip({ ...info, keyConfidence: 0.5 }, { genre: 'trap', pitch: 0, density: 'auto', seed: 1 })).toMatchObject({ key: 2, mode: 'major' });
    expect(planFlip(info, { genre: 'trap', pitch: 0, density: 'auto', seed: 1 })).toMatchObject({ key: 9, mode: 'minor', rootsA: [9, 9, 9, 9] });
    expect(planFlip(info, { genre: 'house', pitch: 0, density: 'auto', seed: 1 })).toMatchObject({ key: 0, mode: 'major' });
  });

  it('pitch moves the key and the 808 with it', () => {
    const info = fakeInfo();
    const a = planFlip(info, { genre: 'boombap', pitch: 0, density: 'long', seed: 7 });
    const b = planFlip(info, { genre: 'boombap', pitch: -2, density: 'long', seed: 7 });
    expect(b.key).toBe(7);
    expect(b.rootsA).toEqual(a.rootsA.map((r) => (r + 10) % 12));
    // "long" chops play longer notes
    const avg = (h: { length: number }[]) => h.reduce((s, n) => s + n.length, 0) / h.length;
    const auto = planFlip(info, { genre: 'boombap', pitch: 0, density: 'auto', seed: 7 });
    expect(avg(a.hookA)).toBeGreaterThan(avg(auto.hookA));
  });

  it('makes a complete, valid beat project', () => {
    const info = fakeInfo();
    for (const genre of ['trap', 'drill', 'boombap', 'lofi', 'house', 'phonk', 'afro']) {
      const o = { genre, pitch: -1, density: 'auto' as const, seed: 5 };
      const plan = planFlip(info, o);
      const p = createFlipProject(info, plan, o, { id: 'au_flip', name: 'Soul Sample', duration: 2, sampleRate: SR, channels: 2 });
      const rep = normalizeProject(JSON.parse(JSON.stringify(p)));
      expect(rep.fixes).toEqual([]);
      const sampler = p.channels.find((c) => c.kind === 'sampler')!;
      expect(sampler.sampler).toMatchObject({ assetId: 'au_flip', sliceMode: true, tune: -1, rootNote: FLIP_ROOT });
      expect(sampler.sampler!.slices).toEqual(plan.slices);
      expect(p.assets.au_flip).toBeTruthy();
      expect(p.key).toBe(8);
      expect(p.markers!.map((m) => m.name)).toEqual(['Intro', 'Drop', 'Break', 'Drop 2', 'Outro']);
      const ids = new Set(p.patterns.map((x) => x.id));
      expect(p.clips.every((c) => c.patternId && ids.has(c.patternId))).toBe(true);
      // the song is 28 bars long and the drop has drums, 808 and the flip
      expect(Math.max(...p.clips.map((c) => c.start + c.length))).toBe(28 * BAR);
      const atDrop = p.clips.filter((c) => c.start === 4 * BAR).map((c) => p.patterns.find((x) => x.id === c.patternId)!.name);
      expect(atDrop).toEqual(expect.arrayContaining(['Flip A', 'Drums', 'Impact']));
      expect(atDrop.some((n) => /808|Bass/.test(n))).toBe(true);
      const bass = p.patterns.find((x) => /^(808|Bass) A$/.test(x.name))!;
      expect(Object.values(bass.notes)[0].length).toBeGreaterThan(2);
    }
  });
});

describe('beat variations (audio)', () => {
  it('shuffles the 1/8 pieces but keeps beats 1 and 3 and the length', () => {
    const loop = drumLoop(120, 2, 9);
    const [out] = beatShuffle([loop], SR, 120, 11);
    expect(out.length).toBe(loop.length);
    const eighth = Math.round((60 / 120 / 2) * SR);
    const same = (k: number) => {
      let d = 0;
      for (let i = 200; i < eighth - 200; i++) d += Math.abs(out[k * eighth + i] - loop[k * eighth + i]);
      return d < 1e-3;
    };
    for (const k of [0, 4, 8, 12]) expect(same(k)).toBe(true);
    let changed = 0;
    for (let k = 0; k < 16; k++) if (!same(k)) changed++;
    expect(changed).toBeGreaterThan(0);
    // another seed, another order
    const [o2] = beatShuffle([loop], SR, 120, 12);
    expect(o2.some((v, i) => v !== out[i])).toBe(true);
  });

  it('stutter fill repeats the start of the last two beats, getting louder', () => {
    const loop = drumLoop(120, 1, 4);
    const [out] = stutterEnd([loop], SR, 120);
    expect(out.length).toBe(loop.length);
    const beat = Math.round(0.5 * SR);
    const piece = Math.round(beat / 4);
    const start = loop.length - 2 * beat;
    // before the fill nothing changed
    expect(out.subarray(0, start - 10).every((v, i) => v === loop[i])).toBe(true);
    const peak = (a: number) => { let p = 0; for (let i = a; i < Math.min(out.length, a + piece); i++) p = Math.max(p, Math.abs(out[i])); return p; };
    expect(peak(start + 7 * piece)).toBeGreaterThan(peak(start));
  });
});
