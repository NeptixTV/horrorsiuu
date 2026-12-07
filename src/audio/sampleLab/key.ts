// Key of a sound: a chromagram (how much of each of the 12 pitch classes is
// in it) matched against the Krumhansl–Kessler key profiles. Also picks the
// bass root that fits a short part best (for the 808 of a flip).
// Pure functions on Float32Arrays – they run in the worker and in tests.
import { fftOf, hann } from './dsp';

export type KeyMode = 'major' | 'minor';

export interface KeyGuess {
  key: number; // 0 = C … 11 = B
  mode: KeyMode;
  /** 0..1, how sure: clear notes (three or more pitch classes, in a scale), a little more when one key fits clearly best */
  confidence: number;
  /** how much more energy is in the scale than outside it (0 = flat like noise) */
  tonality: number;
}

/**
 * Energy per pitch class (C … B), normalised so the largest is 1. Made for
 * whole beats, not only clean melodies – drums must not decide the key:
 *  • only spectral peaks that stand clearly above the noise floor around them
 *    count (a hi-hat or snare is broadband: no sharp peaks),
 *  • and only peaks that are still there in the next analysis frame (notes,
 *    chords and 808s hold; drum hits are gone after a few ms),
 *  • between 70 Hz and 2 kHz, with a fine frequency grid so even 808 notes
 *    land on the right pitch class.
 * [from, to) in samples. Very short parts use one frame without the hold test.
 */
export function chroma(mono: Float32Array, sr: number, from = 0, to = mono.length): Float64Array {
  const out = new Float64Array(12);
  const a = Math.max(0, Math.floor(from));
  const b = Math.min(mono.length, Math.floor(to));
  const span = b - a;
  const N = span >= 32768 && sr >= 32000 ? 16384 : sr >= 32000 ? 8192 : 4096;
  const hop = N / 4;
  const f = fftOf(N);
  const win = hann(N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const lm = new Float64Array(N / 2);
  const hz = sr / N;
  const lo = Math.max(16, Math.floor(70 / hz));
  const hi = Math.min(N / 2 - 17, Math.ceil(2000 / hz));
  const pcOf = new Int8Array(N / 2).fill(-1);
  for (let k = lo; k <= hi; k++) pcOf[k] = ((Math.round(69 + 12 * Math.log2((k * hz) / 440)) % 12) + 12) % 12;
  const frames = span >= N ? Math.floor((span - N) / hop) + 1 : span > N / 8 ? 1 : 0;
  const single = frames === 1;
  // long sounds: runs of 6 consecutive frames (the hold test needs neighbours), spread over the sound
  const runs = Math.max(1, Math.ceil(frames / 360));
  let prev = new Uint8Array(N / 2);
  let cur = new Uint8Array(N / 2);
  let lastT = -2;
  const W = 12; // ± bins for the local noise floor
  for (let t = 0; t < frames; t++) {
    if (Math.floor(t / 6) % runs !== 0) continue;
    const o = span >= N ? a + t * hop : a;
    let e = 0;
    for (let i = 0; i < N; i++) {
      const v = o + i < b ? mono[o + i] : 0;
      re[i] = v * win[i];
      im[i] = 0;
      e += v * v;
    }
    cur.fill(0);
    if (e >= 1e-6) {
      f.transform(re, im);
      for (let k = lo - W - 1; k <= hi + W + 1; k++) lm[k] = Math.log(1e-9 + Math.hypot(re[k], im[k]));
      // running mean of the log spectrum = the floor a peak has to rise above
      let sum = 0;
      for (let k = lo - W; k <= lo + W; k++) sum += lm[k];
      for (let k = lo; k <= hi; k++) {
        if (k > lo) sum += lm[k + W] - lm[k - W - 1];
        const m = lm[k];
        if (m <= lm[k - 1] || m < lm[k + 1]) continue;
        const rise = m - sum / (2 * W + 1);
        if (rise < 1.6) continue; // ~5× above its surroundings
        cur[k] = 1;
        const held = single || (lastT === t - 1 && (prev[k] || prev[k - 1] || prev[k + 1]));
        if (held) out[pcOf[k]] += rise;
      }
    }
    lastT = t;
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  let max = 0;
  for (const v of out) max = Math.max(max, v);
  if (max > 0) for (let i = 0; i < 12; i++) out[i] /= max;
  return out;
}

// Krumhansl & Kessler (1982) probe-tone profiles
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlation(x: ArrayLike<number>, profile: number[], shift: number): number {
  let mx = 0;
  let mp = 0;
  for (let i = 0; i < 12; i++) { mx += x[i]; mp += profile[i]; }
  mx /= 12;
  mp /= 12;
  let num = 0;
  let dx = 0;
  let dp = 0;
  for (let i = 0; i < 12; i++) {
    const a = x[(i + shift) % 12] - mx;
    const p = profile[i] - mp;
    num += a * p;
    dx += a * a;
    dp += p * p;
  }
  return dx > 0 && dp > 0 ? num / Math.sqrt(dx * dp) : 0;
}

/** The key whose profile fits the chroma best. */
export function detectKey(c: ArrayLike<number>): KeyGuess {
  const scores: { key: number; mode: KeyMode; r: number }[] = [];
  for (let k = 0; k < 12; k++) {
    scores.push({ key: k, mode: 'major', r: correlation(c, MAJOR, k) });
    scores.push({ key: k, mode: 'minor', r: correlation(c, MINOR, k) });
  }
  scores.sort((a, b) => b.r - a.r);
  const [best, next] = scores;
  if (!(best.r > 0)) return { key: 9, mode: 'minor', confidence: 0, tonality: 0 };
  // drums and noise spread over all 12 pitch classes: then no key is really
  // there, however well one profile happens to fit
  const t = tonality(c, best.key, best.mode);
  // a key needs at least three notes (one held tone – a tuned kick – is no key);
  // major and its relative minor always fit almost equally well, so the margin counts only a little
  let max = 0;
  for (let i = 0; i < 12; i++) max = Math.max(max, c[i]);
  let notes = 0;
  for (let i = 0; i < 12; i++) if (c[i] >= max * 0.2) notes++;
  const margin = Math.max(0, Math.min(1, (best.r - next.r) * 4));
  const confidence = max > 0 && notes >= 3 ? Math.min(1, t / 0.3) * (0.6 + 0.4 * margin) : 0;
  return { key: best.key, mode: best.mode, confidence, tonality: t };
}

/** How much more energy is in the scale than outside it (0 = flat like noise, ~0.7 = clear chords). */
export function tonality(c: ArrayLike<number>, key: number, mode: KeyMode): number {
  const pcs = new Set(scalePcs(key, mode));
  let inS = 0;
  let out = 0;
  let max = 0;
  for (let i = 0; i < 12; i++) {
    max = Math.max(max, c[i]);
    if (pcs.has(i)) inS += c[i] / 7;
    else out += c[i] / 5;
  }
  return max > 0 ? Math.max(0, (inS - out) / max) : 0;
}

/** Pitch classes of the scale. */
export function scalePcs(key: number, mode: KeyMode): number[] {
  const steps = mode === 'major' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  return steps.map((s) => (key + s) % 12);
}

/**
 * Root (pitch class) of the diatonic chord that fits a part best: the energy
 * of its root, third and fifth in the chroma. The home chord gets a small
 * bonus, the diminished chord is never picked.
 */
export function bestRoot(c: ArrayLike<number>, key: number, mode: KeyMode): number {
  const pcs = scalePcs(key, mode);
  let best = key;
  let bestScore = -Infinity;
  for (let d = 0; d < 7; d++) {
    const root = pcs[d];
    const third = pcs[(d + 2) % 7];
    const fifth = pcs[(d + 4) % 7];
    if ((fifth - root + 12) % 12 !== 7) continue; // diminished
    const score = c[root] * 1.2 + c[third] * 0.8 + c[fifth] * 0.9 + (d === 0 ? 0.15 : 0);
    if (score > bestScore) { bestScore = score; best = root; }
  }
  return best;
}

export const PITCH_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyLabel = (key: number, mode: KeyMode) => `${PITCH_NAMES[((key % 12) + 12) % 12]} ${mode}`;
