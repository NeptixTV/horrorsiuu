// Sample Flip, the sound side: listens to a sample (tempo, key, melodic or
// drums), brings it to the tempo of the new beat and cuts it into chops that
// are worth playing – each with its loudness and its notes (chroma), so the
// planner can build a catchy phrase and an 808 that fits.
// Pure functions: run in the Sample Lab worker and in unit tests.
import { chooseMode, detectBpm, detectOnsets, mixToMono, timeStretch, type Channels, type Progress } from './dsp';
import { chroma, detectKey, type KeyMode } from './key';

export type FlipDensity = 'auto' | 'long' | 'short';

export interface FlipChop {
  /** sample positions in the (tempo-matched) sound */
  start: number;
  end: number;
  /** RMS level in dB */
  level: number;
  /** energy of the 12 pitch classes, the largest = 1 */
  chroma: number[];
}

export interface FlipInfo {
  /** tempo of the new beat */
  bpm: number;
  /** how much the sample was stretched (new length / old length) */
  ratio: number;
  /** tempo the sample was played in (null = no clear tempo) */
  sampleBpm: number | null;
  key: number;
  mode: KeyMode;
  keyConfidence: number;
  /** 0 = no notes (drums, noise) … ~0.7 = clear chords */
  keyTonality: number;
  /** held notes of the whole sound per pitch class (C … B, the largest = 1) */
  chroma: number[];
  melodic: boolean;
  chops: FlipChop[];
  sampleRate: number;
  /** length of the tempo-matched sound in samples */
  length: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Tempo of the new beat. A sample with a clear tempo keeps it when it is
 * close to the genre's (half / double time count as the same groove);
 * otherwise it is stretched to the genre tempo – but never by more than
 * `maxStretch` (beyond that it would sound processed). Then a drum loop sets
 * the tempo of the beat (its groove must line up), a melody keeps the genre
 * tempo and is not stretched (its chops are played one by one anyway).
 */
export function chooseTempo(sampleBpm: number | null, confidence: number, genreBpm: number, maxStretch = 1.3, melodic = false): { bpm: number; ratio: number } {
  if (!sampleBpm || !(sampleBpm > 0) || confidence < 0.12) return { bpm: genreBpm, ratio: 1 };
  let fit = sampleBpm;
  for (const m of [0.5, 2]) {
    const c = sampleBpm * m;
    if (Math.abs(Math.log2(c / genreBpm)) < Math.abs(Math.log2(fit / genreBpm))) fit = c;
  }
  const off = fit / genreBpm;
  if (Math.abs(Math.log2(off)) < Math.log2(1.08)) return { bpm: round2(fit), ratio: 1 };
  if (off > maxStretch || off < 1 / maxStretch) return melodic ? { bpm: genreBpm, ratio: 1 } : { bpm: round2(Math.min(200, Math.max(60, fit))), ratio: 1 };
  return { bpm: genreBpm, ratio: off };
}

/** First and last sample that are not silence (−50 dB below the peak). */
function soundRange(mono: Float32Array): [number, number] {
  let pk = 0;
  for (let i = 0; i < mono.length; i++) pk = Math.max(pk, Math.abs(mono[i]));
  if (pk <= 0) return [0, mono.length];
  const t = pk * 0.00316;
  let a = 0;
  while (a < mono.length - 1 && Math.abs(mono[a]) < t) a++;
  let b = mono.length - 1;
  while (b > a && Math.abs(mono[b]) < t) b--;
  return [Math.max(0, a - 32), Math.min(mono.length, b + 1)];
}

function rmsDb(x: Float32Array, a: number, b: number): number {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return 10 * Math.log10(s / Math.max(1, b - a) + 1e-12);
}

/**
 * Cut points for the flip: at the hits of the sound, at least `minLen`
 * apart; long held parts get extra cuts on the beat grid (a sustained chord
 * becomes several playable chops). Never more than `maxChops`.
 */
export function flipCuts(mono: Float32Array, sr: number, bpm: number, density: FlipDensity): number[] {
  const beat = (60 / bpm) * sr;
  const [a, b] = soundRange(mono);
  const onsets = detectOnsets(mono, sr, 0.6, 0.05).filter((o) => o > a && o < b - beat / 8);
  const maxChops = density === 'long' ? 8 : density === 'short' ? 24 : 16;
  let minLen = density === 'long' ? beat : density === 'short' ? beat / 4 : beat / 2;
  for (let tries = 0; tries < 8; tries++) {
    const pts = [a];
    for (const o of onsets) if (o - pts[pts.length - 1] >= minLen) pts.push(o);
    // long held parts: cut on the grid (snapped to a hit nearby, if any)
    const fill = minLen * 2;
    const out: number[] = [];
    const ends = [...pts.slice(1), b];
    pts.forEach((p, i) => {
      out.push(p);
      const q = ends[i];
      for (let g = p + fill; q - g >= minLen; g += fill) out.push(Math.round(g));
    });
    if (out.length <= maxChops || tries === 7) return out.slice(0, maxChops);
    minLen *= 1.5;
  }
  return [a];
}

/** The chops between the cut points, with their level and notes. */
export function describeChops(mono: Float32Array, sr: number, cuts: number[], end = soundRange(mono)[1]): FlipChop[] {
  const pts = [...cuts, end];
  const out: FlipChop[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i];
    const e = Math.max(s + 1, pts[i + 1]);
    out.push({ start: s, end: e, level: rmsDb(mono, s, e), chroma: Array.from(chroma(mono, sr, s, e)) });
  }
  return out;
}

export interface FlipPrepOptions {
  genreBpm: number;
  density: FlipDensity;
  /** tempo from the file name ("loop 90bpm"), trusted over the detector */
  nameBpm?: number | null;
}

/** Everything the flip needs from the sound: tempo-matched audio and its chops. */
export function prepareFlip(chs: Channels, sr: number, o: FlipPrepOptions, onProgress?: Progress): { channels: Channels; info: FlipInfo } {
  const mono = mixToMono(chs);
  const detected = detectBpm(mono, sr);
  const melodic = chooseMode(chs, sr) === 'melodic';
  const sampleBpm = o.nameBpm ?? detected?.bpm ?? null;
  // a melody without a clear pulse is not stretched (its chops are played one by one anyway)
  const confidence = o.nameBpm ? 1 : melodic ? (detected?.confidence ?? 0) * 0.6 : detected?.confidence ?? 0;
  // melodies are stretched only a little (a phase vocoder colours the sound)
  const tempo = melodic ? chooseTempo(sampleBpm, confidence, o.genreBpm, 1.12, true) : chooseTempo(sampleBpm, confidence, o.genreBpm);
  const pcs = chroma(mono, sr);
  const key = detectKey(pcs);
  onProgress?.(0.1);
  const stretch = Math.abs(tempo.ratio - 1) > 0.005;
  const channels = stretch
    ? timeStretch(chs, sr, tempo.ratio, melodic ? 'melodic' : 'beats', (p) => onProgress?.(0.1 + p * 0.75))
    : chs.map((c) => c.slice());
  const m2 = stretch ? mixToMono(channels) : mono;
  const cuts = flipCuts(m2, sr, tempo.bpm, o.density);
  const chops = describeChops(m2, sr, cuts);
  onProgress?.(1);
  return {
    channels,
    info: {
      bpm: tempo.bpm, ratio: tempo.ratio, sampleBpm: sampleBpm ? round2(sampleBpm) : null,
      key: key.key, mode: key.mode, keyConfidence: key.confidence, keyTonality: key.tonality, chroma: Array.from(pcs), melodic, chops, sampleRate: sr, length: channels[0]?.length ?? 0,
    },
  };
}
