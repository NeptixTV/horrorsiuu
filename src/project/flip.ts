// Sample Flip: turns the chops of a sample into a finished beat – a catchy
// 4-bar phrase from the best chops (call and response, the hook chop comes
// back), a second phrase for the second drop, an 808 / bass that follows the
// notes of the sample bar by bar, the genre's drum kit and groove, riser and
// impact into the drops, mixer chains and an arrangement
// (intro · drop · break · drop 2 · outro).
// Pure functions: the same analysis and options (seed) give the same beat.
import type { Channel, Clip, EffectType, MixerTrack, Note, ParamValue, Pattern, PlaylistTrack, Project } from '../state/types';
import { PPQ, TICKS_PER_STEP } from '../state/types';
import { defaultSampler, makeChannel, makeEffect, makeMaster, makeMixerTrack, makePattern, makeTrack } from '../state/defaults';
import { defaultPro, PRO_KITS, proSound } from '../audio/pro/catalog';
import { BEAT_GENRES, chain, kick808, stepValue } from './beatStarter';
import { bestRoot, keyLabel, scalePcs, type KeyMode } from '../audio/sampleLab/key';
import type { FlipChop, FlipDensity, FlipInfo } from '../audio/sampleLab/flip';
import { rng } from '../audio/sampleLab/dsp';
import { secondsToTicks, uid } from '../state/utils';

export type { FlipDensity, FlipInfo };

export interface FlipOptions {
  genre: string;
  /** semitones, played like a record (lower = slower and darker) */
  pitch: number;
  density: FlipDensity;
  seed: number;
}

export interface FlipPlan {
  bpm: number;
  /** key of the beat (the sample's key moved by the pitch) */
  key: number;
  mode: KeyMode;
  /** cut points for the sampler (0..1, without 0 and 1) */
  slices: number[];
  /** sampler slice of every chop */
  sliceOf: number[];
  /** the two 4-bar phrases (pitch = FLIP_ROOT + slice) */
  hookA: Omit<Note, 'id'>[];
  hookB: Omit<Note, 'id'>[];
  /** bass root (pitch class) of every bar of the two phrases */
  rootsA: number[];
  rootsB: number[];
  /** chops the phrases use (the hook first) */
  palette: number[];
}

/** The key the sampler's first slice sits on (C3). */
export const FLIP_ROOT = 48;
const BAR = 16 * TICKS_PER_STEP;
const BARS = 4;

type Feel = 'sparse' | 'bouncy' | 'stab';
const FEEL: Record<string, Feel> = { trap: 'sparse', drill: 'sparse', phonk: 'sparse', boombap: 'bouncy', lofi: 'bouncy', house: 'stab', afro: 'stab' };

/** One bar of chop rhythm: [start step, length in steps]. */
type Rhythm = [number, number][];
const RHYTHMS: Record<Feel, Rhythm[]> = {
  sparse: [
    [[0, 6], [6, 6], [12, 4]],
    [[0, 8], [8, 4], [12, 4]],
    [[0, 4], [4, 4], [8, 8]],
    [[0, 10], [10, 6]],
    [[0, 3], [3, 3], [6, 4], [10, 6]],
    [[0, 6], [6, 2], [8, 8]],
  ],
  bouncy: [
    [[0, 4], [4, 2], [6, 4], [10, 2], [12, 4]],
    [[0, 6], [6, 2], [8, 4], [12, 4]],
    [[0, 4], [4, 4], [8, 2], [10, 6]],
    [[0, 3], [3, 5], [8, 3], [11, 5]],
    [[0, 2], [2, 4], [6, 2], [8, 8]],
  ],
  stab: [
    [[0, 2], [3, 2], [6, 2], [10, 2], [12, 3]],
    [[0, 3], [3, 3], [6, 2], [8, 2], [11, 3], [14, 2]],
    [[0, 2], [3, 3], [8, 2], [11, 3], [14, 2]],
    [[0, 3], [6, 2], [10, 2], [12, 4]],
  ],
};
const LONG: Rhythm[] = [[[0, 8], [8, 8]], [[0, 12], [12, 4]], [[0, 16]], [[0, 6], [6, 10]]];

function rhythmsFor(feel: Feel, density: FlipDensity): Rhythm[] {
  if (density === 'long') return LONG;
  const all = RHYTHMS[feel];
  if (density === 'short') {
    const busy = all.filter((r) => r.length >= 4);
    return busy.length ? busy : all;
  }
  return all;
}

/** Share of the chop's energy that is in the scale (0..1). */
export function consonance(c: number[], key: number, mode: KeyMode): number {
  const pcs = new Set(scalePcs(key, mode));
  let inScale = 0;
  let all = 0;
  for (let i = 0; i < 12; i++) {
    all += c[i];
    if (pcs.has(i)) inScale += c[i];
  }
  return all > 0 ? inScale / all : 0.5;
}

/** The chops worth playing, best first: loud enough, long enough, in key. */
export function rankChops(chops: FlipChop[], sr: number, key: number, mode: KeyMode, tonal: boolean): number[] {
  if (!chops.length) return [];
  const max = Math.max(...chops.map((c) => c.level));
  const ok = chops.map((_, i) => i).filter((i) => chops[i].level >= max - 24 && chops[i].end - chops[i].start >= sr * 0.05);
  const list = ok.length ? ok : chops.map((_, i) => i);
  const score = (i: number) => {
    const c = chops[i];
    const loud = Math.min(1, Math.max(0, (c.level - (max - 24)) / 24));
    // without a key the notes say little – loudness (hits) counts more
    return tonal ? loud * 0.45 + consonance(c.chroma, key, mode) * 0.55 : loud * 0.8 + consonance(c.chroma, key, mode) * 0.2;
  };
  return [...list].sort((a, b) => score(b) - score(a) || a - b);
}

function phrase(rhythms: Rhythm[], palette: number[], r: () => number, variant: 0 | 1): { chop: number; start: number; length: number; velocity: number }[] {
  const pick = (exclude: Rhythm[] = []) => {
    const pool = rhythms.filter((x) => !exclude.includes(x));
    const from = pool.length ? pool : rhythms;
    return from[Math.floor(r() * from.length)];
  };
  const a = pick();
  const b = pick([a]);
  const c = pick([a]);
  // call (a) – response (b) – call again (a) – a new answer that ends the phrase (c)
  const bars = [a, b, a, c];
  const P = palette.length;
  const hook = palette[variant % P];
  const rest = palette.filter((x) => x !== hook);
  const rot = Math.floor(r() * Math.max(1, rest.length));
  const answer = rest.length ? [...rest.slice(rot), ...rest.slice(0, rot)] : [hook];
  const out: { chop: number; start: number; length: number; velocity: number }[] = [];
  let first: number[] = [];
  bars.forEach((rhythm, bar) => {
    let seq: number[];
    if (bar === 0) seq = [hook, ...answer];
    else if (bar === 2) seq = first;
    else if (bar === 1) seq = [...answer.slice(1), ...answer.slice(0, 1), hook];
    else seq = [hook, ...answer.slice().reverse()];
    const chops = rhythm.map((_, k) => seq[k % seq.length]);
    // the last bar ends with a quick repeat of the chop before (a stutter)
    if (bar === 3 && chops.length >= 3) chops[chops.length - 1] = chops[chops.length - 2];
    if (bar === 0) first = chops;
    rhythm.forEach(([step, len], k) => {
      const accent = step === 0 ? 0.95 : step === 8 ? 0.88 : 0.78 + r() * 0.08;
      out.push({ chop: chops[k], start: bar * BAR + step * TICKS_PER_STEP, length: len * TICKS_PER_STEP, velocity: Math.round(accent * 100) / 100 });
    });
  });
  return out;
}

function barRoots(notes: { chop: number; start: number; length: number }[], chops: FlipChop[], sr: number, bpm: number, key: number, mode: KeyMode, tonal: boolean): number[] {
  return Array.from({ length: BARS }, (_, bar) => {
    if (!tonal) return key;
    const c = new Array<number>(12).fill(0);
    for (const n of notes) {
      if (n.start < bar * BAR || n.start >= (bar + 1) * BAR) continue;
      const ch = chops[n.chop];
      const chopTicks = secondsToTicks((ch.end - ch.start) / sr, bpm);
      const w = Math.min(n.length, chopTicks);
      for (let k = 0; k < 12; k++) c[k] += ch.chroma[k] * w;
    }
    return c.some((v) => v > 0) ? bestRoot(c, key, mode) : key;
  });
}

/** true when the sample has a clear key (chords, melody, 808 – also inside a whole beat). */
export const keyKnown = (info: Pick<FlipInfo, 'keyConfidence'>) => info.keyConfidence >= 0.15;

/** The pitch class of the one held tone of a drum loop (a tuned kick), or −1. */
export function heldTone(info: Pick<FlipInfo, 'chroma'>): number {
  const c = info.chroma ?? [];
  if (c.length !== 12) return -1;
  const max = Math.max(...c);
  return max > 0 ? c.indexOf(max) : -1;
}

/** Where the key of the flip comes from. */
export function keySource(info: Pick<FlipInfo, 'keyConfidence' | 'chroma'>): 'sample' | 'tone' | 'genre' {
  return keyKnown(info) ? 'sample' : heldTone(info) >= 0 ? 'tone' : 'genre';
}

export function planFlip(info: FlipInfo, o: FlipOptions): FlipPlan {
  const genre = BEAT_GENRES.find((g) => g.id === o.genre) ?? BEAT_GENRES[0];
  const feel = FEEL[genre.id] ?? 'sparse';
  const r = rng((o.seed >>> 0) || 1);
  const { chops, sampleRate: sr, length } = info;
  // drums without notes: the genre's usual key – on the pitch of a tuned kick
  // (one held tone) if there is one, so kick and 808 agree
  const known = keyKnown(info);
  const tone = heldTone(info);
  const key = known ? info.key : tone >= 0 ? tone : genre.minor ? 9 : 0;
  const mode: KeyMode = known ? info.mode : genre.minor ? 'minor' : 'major';
  const ranked = rankChops(chops, sr, key, mode, known);
  const size = o.density === 'long' ? 4 : o.density === 'short' ? 8 : 6;
  // the hook is one of the best chops (seed picks which), the rest in time order
  const top = ranked.slice(0, Math.max(1, size));
  const hook = top[Math.floor(r() * Math.min(2, top.length))];
  const palette = [hook, ...top.filter((x) => x !== hook).sort((a, b) => a - b)];
  const rhythms = rhythmsFor(feel, o.density);
  const pa = phrase(rhythms, palette, r, 0);
  const pb = phrase(rhythms, palette, r, 1);
  const bounds = chops.length ? [...chops.map((c) => c.start), chops[chops.length - 1].end].map((s) => s / Math.max(1, length)) : [];
  const slices = bounds.filter((v) => v > 0 && v < 1);
  const lead = bounds.length && bounds[0] > 0 ? 1 : 0;
  const sliceOf = chops.map((_, i) => i + lead);
  const toNotes = (list: typeof pa) => list.map((n) => ({ pitch: FLIP_ROOT + sliceOf[n.chop], start: n.start, length: n.length, velocity: n.velocity }));
  const shift = (pc: number) => (((pc + o.pitch) % 12) + 12) % 12;
  return {
    bpm: info.bpm,
    key: shift(key),
    mode,
    slices,
    sliceOf,
    hookA: toNotes(pa),
    hookB: toNotes(pb),
    rootsA: barRoots(pa, chops, sr, info.bpm, key, mode, known).map(shift),
    rootsB: barRoots(pb, chops, sr, info.bpm, key, mode, known).map(shift),
    palette,
  };
}

// ---------------------------------------------------------------- the beat

const SAMPLE_FX: Record<Feel, [EffectType, Record<string, ParamValue>][]> = {
  // the low end belongs to the 808: the sample gets a low cut
  sparse: [['eq', { low: -12, lowFreq: 150, lowMid: -1.5, lowMidFreq: 350, high: 1 }], ['compressor', { threshold: -20, ratio: 3, attack: 12, release: 140, knee: 6, makeup: 3 }], ['pump', { source: 'kick', depth: 0.3, release: 160 }]],
  bouncy: [['eq', { low: -9, lowFreq: 120, high: -2 }], ['tape', { wow: 0.15, flutter: 0.1, drive: 0.35, tone: 10000 }], ['compressor', { threshold: -18, ratio: 2.5, attack: 20, release: 160, knee: 8, makeup: 2 }]],
  stab: [['eq', { low: -10, lowFreq: 160, highMid: 1.5 }], ['compressor', { threshold: -18, ratio: 3, attack: 10, release: 120, knee: 6, makeup: 2 }], ['pump', { source: 'kick', depth: 0.5, release: 180 }]],
};

/** low octave for the 808 (E1 … D#2), like the Beat Starter */
const low808 = (pc: number) => 28 + ((pc - 4 + 12) % 12);

/** A bass line on the kit's rhythm that plays each bar's root (fifths and octaves stay). */
function bassLine(kitNotes: [number, number, number][], roots: number[]): Omit<Note, 'id'>[] {
  const out: Omit<Note, 'id'>[] = [];
  for (let bar = 0; bar < roots.length; bar++) {
    const half = (bar % 2) * 16;
    for (const [iv, step, len] of kitNotes) {
      if (step < half || step >= half + 16) continue;
      const keep = [0, 7, 12, -5, -12].includes(iv) ? iv : 0;
      out.push({ pitch: low808(roots[bar]) + keep, start: bar * BAR + (step - half) * TICKS_PER_STEP, length: len * TICKS_PER_STEP, velocity: 0.9 });
    }
  }
  return out;
}

export interface FlipAsset {
  id: string;
  name: string;
  duration: number;
  sampleRate: number;
  channels: number;
}

/** The finished beat as a new project (not loaded). */
export function createFlipProject(info: FlipInfo, plan: FlipPlan, o: FlipOptions, asset: FlipAsset): Project {
  const genre = BEAT_GENRES.find((g) => g.id === o.genre) ?? BEAT_GENRES[0];
  const kit = PRO_KITS.find((k) => k.id === genre.kit) ?? PRO_KITS[0];
  const feel = FEEL[genre.id] ?? 'sparse';
  const nid = () => uid('n');
  const withIds = (list: Omit<Note, 'id'>[]): Note[] => list.map((n) => ({ ...n, id: nid() }));

  // ---- mixer
  const master: MixerTrack = { ...makeMaster(), inserts: genre.master.map(([t, p]) => makeEffect(t, p)) };
  const mx = (i: number, name: string, color: string, inserts: MixerTrack['inserts']): MixerTrack => ({ ...makeMixerTrack(i, name), color, inserts });
  const sampleMx = mx(1, 'Sample', '#9be15d', SAMPLE_FX[feel].map(([t, p]) => makeEffect(t, p)));
  const drumsMx = mx(2, 'Drums', kit.color, chain(genre.drumBus));
  const bassMx = mx(3, '808', '#ff5c5c', [...chain(genre.bassChain), ...(genre.pump > 0 ? [makeEffect('pump', { depth: genre.pump, release: 140 })] : [])]);
  const fxMx = mx(4, 'FX', '#56ccf2', [makeEffect('eq', { low: -6, lowFreq: 80 })]);
  const reverbMx = mx(5, 'Reverb', '#8f6bff', [makeEffect('reverb', { size: 0.8, decay: 3, predelay: 20, damping: 6500, wet: 1, dry: 0 })]);
  const send = (m: MixerTrack, amount: number) => m.sends.push({ id: uid('snd'), target: reverbMx.id, amount });
  send(sampleMx, feel === 'bouncy' ? 0.12 : 0.18);
  send(drumsMx, 0.05);
  send(fxMx, 0.3);
  const mixer: MixerTrack[] = [master, sampleMx, drumsMx, bassMx, fxMx, reverbMx];
  for (let i = 6; i <= 12; i++) mixer.push(makeMixerTrack(i));

  // ---- channels
  const channels: Channel[] = [];
  const sample = makeChannel('sampler', asset.name.slice(0, 40) || 'Sample', sampleMx.id, 2, {
    volume: 0.85,
    rootNote: FLIP_ROOT,
    sampler: { ...defaultSampler(asset.id), rootNote: FLIP_ROOT, slices: plan.slices, sliceMode: true, tune: o.pitch, attack: 0.002, release: 0.05, velocity: 0.35 },
  });
  channels.push(sample);
  const pro = (name: string, sound: string, mixerId: string, color: number, volume?: number) => {
    const ch = makeChannel('pro', name, mixerId, color, { pro: defaultPro(sound), volume: volume ?? proSound(sound)?.volume ?? 0.8 });
    channels.push(ch);
    return ch;
  };
  const drumCh = kit.slots.map((slot, i) => ({ slot, ch: pro(slot.name, slot.sound, drumsMx.id, i + 3, slot.volume) }));
  const bassCh = pro(genre.bass === 'kick' ? '808' : 'Bass', kit.bass?.sound ?? 'bass.808.classic', bassMx.id, 9);
  const riser = pro('Riser', 'fx.riser', fxMx.id, 11, 0.45);
  const impact = pro('Impact', 'fx.impact', fxMx.id, 12, 0.5);

  // ---- patterns
  const flipA: Pattern = { ...makePattern(1, 64), name: 'Flip A', color: '#9be15d' };
  flipA.notes[sample.id] = withIds(plan.hookA);
  const flipB: Pattern = { ...makePattern(2, 64), name: 'Flip B', color: '#6fcf97' };
  flipB.notes[sample.id] = withIds(plan.hookB);
  const drums: Pattern = { ...makePattern(3, 32), name: 'Drums', color: kit.color };
  const brk: Pattern = { ...makePattern(4, 32), name: 'Break', color: '#56636e' };
  for (const { slot, ch } of drumCh) {
    if (!slot.steps) continue;
    const steps = Array.from({ length: 32 }, (_, i) => stepValue(slot.steps![i] ?? '.'));
    drums.steps[ch.id] = steps;
    const group = proSound(slot.sound)?.group;
    if (group === 'Hi-Hats' || group === 'Percussion') brk.steps[ch.id] = steps.map((v, i) => (i % 2 === 0 ? v : 0));
    if (slot.rolls) {
      const r = Array.from({ length: 32 }, () => 1);
      for (const [i, n] of Object.entries(slot.rolls)) r[Number(i)] = n;
      drums.rolls = { ...(drums.rolls ?? {}), [ch.id]: r };
    }
  }
  const bass = (name: string, roots: number[], index: number): Pattern => {
    const p: Pattern = { ...makePattern(index, 64), name, color: '#ff5c5c' };
    p.notes[bassCh.id] = withIds(genre.bass === 'kick' ? kick808(kit, roots, BAR, BARS) : bassLine(kit.bass?.notes ?? [[0, 0, 8], [0, 16, 8]], roots));
    return p;
  };
  const bassA = bass(genre.bass === 'kick' ? '808 A' : 'Bass A', plan.rootsA, 5);
  const bassB = bass(genre.bass === 'kick' ? '808 B' : 'Bass B', plan.rootsB, 6);
  // build-up: a riser that ends on the drop and a snare roll in the last bar (two steps of silence before the drop)
  const build: Pattern = { ...makePattern(7, 64), name: 'Build', color: '#56ccf2' };
  const riserTicks = Math.min(4 * BAR, Math.round(secondsToTicks(4, plan.bpm)));
  build.notes[riser.id] = [{ id: nid(), pitch: riser.rootNote, start: 4 * BAR - riserTicks, length: riserTicks, velocity: 0.8 }];
  const snare = drumCh.find(({ slot }) => ['Snares', 'Claps & Rims'].includes(proSound(slot.sound)?.group ?? '') && /snare|clap/i.test(slot.name))?.ch;
  if (snare) {
    const row = new Array<number>(64).fill(0);
    for (let s = 48; s < 56; s += 2) row[s] = 0.3 + ((s - 48) / 8) * 0.2;
    for (let s = 56; s < 62; s++) row[s] = 0.55 + ((s - 56) / 6) * 0.4;
    build.steps[snare.id] = row;
  }
  const hit: Pattern = { ...makePattern(8, 16), name: 'Impact', color: '#56ccf2' };
  hit.steps[impact.id] = [1, ...new Array<number>(15).fill(0)];
  const patterns = [flipA, flipB, drums, bassA, bassB, brk, build, hit];

  // ---- arrangement: intro 4 · drop 8 · break 4 · drop 8 · outro 4 bars
  const tracks: PlaylistTrack[] = Array.from({ length: 8 }, (_, i) => makeTrack(i + 1));
  tracks[0] = { ...tracks[0], name: 'Sample', color: '#9be15d' };
  tracks[1] = { ...tracks[1], name: 'Drums', color: kit.color };
  tracks[2] = { ...tracks[2], name: genre.bass === 'kick' ? '808' : 'Bass', color: '#ff5c5c' };
  tracks[3] = { ...tracks[3], name: 'FX', color: '#56ccf2' };
  const clips: Clip[] = [];
  const twoBars = (2 * BAR * 60) / (plan.bpm * PPQ);
  const clip = (track: number, p: Pattern, bar: number, bars: number, extra: Partial<Clip> = {}) =>
    clips.push({ id: uid('cl'), trackId: tracks[track].id, kind: 'pattern', patternId: p.id, start: bar * BAR, length: bars * BAR, offset: 0, ...extra });
  clip(0, flipA, 0, 4, { fadeIn: Math.round(twoBars * 100) / 100 });
  clip(3, build, 0, 4);
  for (const [at, flip, b] of [[4, flipA, bassA], [16, flipB, bassB]] as const) {
    clip(0, flip, at, 8);
    clip(1, drums, at, 8);
    clip(2, b, at, 8);
    clip(3, hit, at, 1);
  }
  clip(0, flipB, 12, 4);
  clip(1, brk, 12, 4);
  clip(3, build, 12, 4);
  clip(0, flipA, 24, 4, { fadeOut: Math.round(twoBars * 100) / 100 });
  clip(3, hit, 24, 1);

  const mode = plan.mode;
  return {
    version: 1, id: uid('prj'), name: `Flip · ${asset.name}`.slice(0, 48), bpm: plan.bpm, timeSig: [4, 4], swing: kit.swing,
    key: plan.key, scale: mode === 'minor' ? 'Minor' : 'Major',
    channels, patterns, tracks, clips, loop: { enabled: false, start: 4 * BAR, end: 8 * BAR }, mixer,
    assets: { [asset.id]: { id: asset.id, name: asset.name, duration: asset.duration, sampleRate: asset.sampleRate, channels: asset.channels } },
    notes: `✨ Sample flip of “${asset.name}” – ${genre.emoji} ${genre.name}, ${keyLabel(plan.key, mode)}, ${plan.bpm} BPM, ${info.chops.length} chops` +
      `${o.pitch ? `, pitched ${o.pitch > 0 ? '+' : ''}${o.pitch}` : ''}\n\nIntro (bar 1) · Drop (bar 5) · Break (bar 13) · Drop 2 (bar 17) · Outro (bar 25)\n` +
      'The chops are on the keys from C3 in the Sample channel – change the notes of “Flip A” / “Flip B” in the Piano Roll.',
    markers: [
      { id: uid('mk'), tick: 0, name: 'Intro', color: '#56ccf2' },
      { id: uid('mk'), tick: 4 * BAR, name: 'Drop', color: '#ff5c5c' },
      { id: uid('mk'), tick: 12 * BAR, name: 'Break', color: '#9be15d' },
      { id: uid('mk'), tick: 16 * BAR, name: 'Drop 2', color: '#ff5c5c' },
      { id: uid('mk'), tick: 24 * BAR, name: 'Outro', color: '#56ccf2' },
    ],
    createdAt: Date.now(), updatedAt: Date.now(),
  };
}
