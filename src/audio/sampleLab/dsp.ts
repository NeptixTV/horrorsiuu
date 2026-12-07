// Sample Lab DSP: time stretching (WSOLA for beats, a phase vocoder with
// phase locking for melodies, Paulstretch for huge ambient stretches), sinc
// resampling, pitch shifting without changing the length, onset and tempo
// detection and small clean-up tools.
// Pure functions on Float32Arrays, so they run in a worker and in unit tests.

export type Channels = Float32Array[];
export type Progress = (p: number) => void;
export type StretchMode = 'auto' | 'beats' | 'melodic' | 'ambient';

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- FFT

class FFT {
  readonly rev: Uint32Array;
  readonly cos: Float64Array;
  readonly sin: Float64Array;

  constructor(readonly n: number) {
    const bits = Math.round(Math.log2(n));
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((TAU * i) / n);
      this.sin[i] = Math.sin((TAU * i) / n);
    }
  }

  /** In-place complex FFT (inverse without the 1/n scale). */
  transform(re: Float64Array, im: Float64Array, inverse = false) {
    const n = this.n;
    const rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    const sgn = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = this.cos[k * step];
          const wi = sgn * this.sin[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * wr - im[b] * wi;
          const ti = re[b] * wi + im[b] * wr;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
  }
}

const ffts = new Map<number, FFT>();
export function fftOf(n: number) {
  let f = ffts.get(n);
  if (!f) ffts.set(n, (f = new FFT(n)));
  return f;
}

/** Periodic Hann window (sums to a constant at 50 % / 75 % overlap). */
export function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((TAU * i) / n);
  return w;
}

const pow2 = (x: number) => 2 ** Math.max(6, Math.round(Math.log2(Math.max(64, x))));

export function mixToMono(chs: Channels): Float32Array {
  const n = chs[0]?.length ?? 0;
  const out = new Float32Array(n);
  for (const c of chs) for (let i = 0; i < n; i++) out[i] += c[i] / chs.length;
  return out;
}

// ---------------------------------------------------------------- stretching

/**
 * WSOLA: overlap-adds short pieces of the input, each moved a little so it
 * continues the previous one as smoothly as possible. Keeps drum hits tight.
 * All channels use the same positions (the stereo image stays intact).
 */
export function stretchWsola(chs: Channels, sr: number, ratio: number, onProgress?: Progress): Channels {
  const len = chs[0].length;
  const outLen = Math.max(1, Math.round(len * ratio));
  const N = pow2(sr * 0.03);
  const Hs = N / 2;
  const tol = N / 4;
  const win = hann(N);
  const mono = mixToMono(chs);
  const out = chs.map(() => new Float32Array(outLen + N));
  const at = (i: number) => (i >= 0 && i < len ? mono[i] : 0);
  // similarity of the natural continuation [a, a+N) with a candidate [b, b+N)
  const score = (a: number, b: number, step: number) => {
    let dot = 0;
    let e = 1e-9;
    for (let i = 0; i < N; i += step) {
      const y = at(b + i);
      dot += at(a + i) * y;
      e += y * y;
    }
    return dot / Math.sqrt(e);
  };
  let prev = 0;
  const frames = Math.ceil(outLen / Hs) + 1;
  for (let k = 0; k < frames; k++) {
    const outPos = k * Hs;
    const nominal = Math.round(outPos / ratio);
    let pos = 0;
    if (k > 0) {
      const target = prev + Hs;
      let best = 0;
      let bestScore = -Infinity;
      for (let d = -tol; d <= tol; d += 4) {
        const s = score(target, nominal + d, 4);
        if (s > bestScore) { bestScore = s; best = d; }
      }
      for (let d = best - 3; d <= best + 3; d++) {
        if (d < -tol || d > tol) continue;
        const s = score(target, nominal + d, 2);
        if (s > bestScore) { bestScore = s; best = d; }
      }
      pos = Math.max(0, Math.min(len - 1, nominal + best));
    }
    for (let c = 0; c < chs.length; c++) {
      const src = chs[c];
      const dst = out[c];
      for (let i = 0; i < N; i++) {
        const j = pos + i;
        if (j < len) dst[outPos + i] += src[j] * win[i];
      }
    }
    prev = pos;
    if (onProgress && k % 64 === 0) onProgress(k / frames);
  }
  return out.map((c) => c.slice(0, outLen));
}

/**
 * Phase vocoder with identity phase locking (Laroche & Dolson): every
 * spectral peak keeps its true frequency, the bins around it move with it.
 * Smooth and clear on melodies, pads, vocals and 808s.
 */
export function stretchPhaseVocoder(chs: Channels, sr: number, ratio: number, onProgress?: Progress): Channels {
  const len = chs[0].length;
  const outLen = Math.max(1, Math.round(len * ratio));
  const N = pow2(sr * 0.09);
  const Hs = N / 4;
  const Ha = Hs / ratio;
  const bins = N / 2 + 1;
  const win = hann(N);
  const f = fftOf(N);
  const frames = Math.ceil(outLen / Hs) + 1;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const mag = new Float64Array(bins);
  const phase = new Float64Array(bins);
  const prevPhase = new Float64Array(bins);
  const synth = new Float64Array(bins);
  const peakOf = new Int32Array(bins);
  const peaks: number[] = [];
  const norm = 1 / 1.5; // sum of hann² at 75 % overlap
  const out: Channels = [];
  for (let c = 0; c < chs.length; c++) {
    const src = chs[c];
    const dst = new Float32Array(outLen + N);
    let prevIp = 0;
    for (let k = 0; k < frames; k++) {
      const ip = Math.round(k * Ha);
      for (let i = 0; i < N; i++) {
        const j = ip + i;
        re[i] = j < len ? src[j] * win[i] : 0;
        im[i] = 0;
      }
      f.transform(re, im);
      for (let b = 0; b < bins; b++) {
        mag[b] = Math.hypot(re[b], im[b]);
        phase[b] = Math.atan2(im[b], re[b]);
      }
      if (k === 0) {
        synth.set(phase);
      } else {
        const ha = ip - prevIp;
        // peaks of the magnitude spectrum, and for every bin the nearest peak
        peaks.length = 0;
        for (let b = 1; b < bins - 1; b++) if (mag[b] > mag[b - 1] && mag[b] >= mag[b + 1]) peaks.push(b);
        if (!peaks.length) peaks.push(0);
        let p = 0;
        for (let b = 0; b < bins; b++) {
          while (p + 1 < peaks.length && Math.abs(peaks[p + 1] - b) < Math.abs(peaks[p] - b)) p++;
          peakOf[b] = peaks[p];
        }
        for (const pk of peaks) {
          const omega = (TAU * pk) / N;
          let freq = omega;
          if (ha > 0) {
            let d = phase[pk] - prevPhase[pk] - omega * ha;
            d -= TAU * Math.round(d / TAU);
            freq = omega + d / ha;
          }
          synth[pk] += freq * Hs;
        }
        for (let b = 0; b < bins; b++) {
          const pk = peakOf[b];
          if (pk !== b) synth[b] = synth[pk] + phase[b] - phase[pk];
        }
      }
      prevPhase.set(phase);
      prevIp = ip;
      for (let b = 0; b < bins; b++) {
        re[b] = mag[b] * Math.cos(synth[b]);
        im[b] = mag[b] * Math.sin(synth[b]);
      }
      for (let b = 1; b < N / 2; b++) {
        re[N - b] = re[b];
        im[N - b] = -im[b];
      }
      f.transform(re, im, true);
      const o = k * Hs;
      for (let i = 0; i < N; i++) dst[o + i] += (re[i] / N) * win[i] * norm;
      if (onProgress && k % 32 === 0) onProgress((c + k / frames) / chs.length);
    }
    out.push(dst.slice(0, outLen));
  }
  return out;
}

/**
 * Paulstretch: big windows with their phases randomised – turns any sound
 * into a smooth, endless pad (works for 2× up to 50× longer).
 */
export function paulstretch(chs: Channels, sr: number, ratio: number, windowSec = 0.25, onProgress?: Progress, seed = 7): Channels {
  const len = chs[0].length;
  const outLen = Math.max(1, Math.round(len * ratio));
  const N = pow2(sr * windowSec);
  const Hs = N / 4;
  const Ha = Hs / ratio;
  const bins = N / 2 + 1;
  const win = hann(N);
  const f = fftOf(N);
  const frames = Math.ceil(outLen / Hs) + 1;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const ph = new Float32Array(bins);
  const out: Channels = [];
  for (let c = 0; c < chs.length; c++) {
    const src = chs[c];
    const dst = new Float32Array(outLen + N);
    for (let k = 0; k < frames; k++) {
      const ip = Math.round(k * Ha);
      for (let i = 0; i < N; i++) {
        const j = ip + i;
        re[i] = j < len ? src[j] * win[i] : 0;
        im[i] = 0;
      }
      f.transform(re, im);
      // the same random phases for every channel (seeded per frame) keep the stereo picture
      const rand = rng(seed + k * 7919);
      for (let b = 0; b < bins; b++) ph[b] = rand() * TAU;
      for (let b = 0; b < bins; b++) {
        const m = Math.hypot(re[b], im[b]);
        re[b] = m * Math.cos(ph[b]);
        im[b] = m * Math.sin(ph[b]);
      }
      im[0] = 0;
      im[N / 2] = 0;
      for (let b = 1; b < N / 2; b++) {
        re[N - b] = re[b];
        im[N - b] = -im[b];
      }
      f.transform(re, im, true);
      const o = k * Hs;
      for (let i = 0; i < N; i++) dst[o + i] += (re[i] / N) * win[i] / 1.5;
      if (onProgress && k % 16 === 0) onProgress((c + k / frames) / chs.length);
    }
    out.push(dst.slice(0, outLen));
  }
  return out;
}

/** Percussive material (many sharp hits) → WSOLA, everything else → phase vocoder. */
export function chooseMode(chs: Channels, sr: number): 'beats' | 'melodic' {
  const mono = mixToMono(chs);
  const sec = mono.length / sr;
  if (sec < 0.05) return 'beats';
  const hits = detectOnsets(mono, sr, 0.45).length;
  return hits / sec >= 2.2 ? 'beats' : 'melodic';
}

export function timeStretch(chs: Channels, sr: number, ratio: number, mode: StretchMode = 'auto', onProgress?: Progress): Channels {
  if (!(ratio > 0) || !Number.isFinite(ratio)) throw new Error('Invalid stretch factor');
  if (Math.abs(ratio - 1) < 1e-4) return chs.map((c) => c.slice());
  const m = mode === 'auto' ? chooseMode(chs, sr) : mode;
  if (m === 'ambient') return paulstretch(chs, sr, ratio, 0.25, onProgress);
  if (m === 'beats') return stretchWsola(chs, sr, ratio, onProgress);
  return stretchPhaseVocoder(chs, sr, ratio, onProgress);
}

// ---------------------------------------------------------------- resampling / pitch

/**
 * Band-limited resampling: reads the input `rate` times faster (2 = an octave
 * up, half as long). Windowed sinc, filtered against aliasing when speeding up.
 */
export function resample(x: Float32Array, rate: number, outLen = Math.max(1, Math.floor(x.length / rate))): Float32Array {
  const out = new Float32Array(outLen);
  const fc = Math.min(1, 1 / rate);
  const half = Math.ceil(12 / fc);
  // the windowed sinc is looked up in a table (256 steps per sample)
  const R = 256;
  const table = new Float32Array(half * R + 2);
  for (let i = 0; i < table.length; i++) {
    const d = i / R;
    const a = d / half;
    table[i] = a >= 1 ? 0 : (0.42 + 0.5 * Math.cos(Math.PI * a) + 0.08 * Math.cos(TAU * a)) * (d === 0 ? 1 : Math.sin(Math.PI * fc * d) / (Math.PI * fc * d));
  }
  const n = x.length;
  for (let i = 0; i < outLen; i++) {
    const t = i * rate;
    const j0 = Math.floor(t);
    let sum = 0;
    let wsum = 0;
    for (let j = j0 - half + 1; j <= j0 + half; j++) {
      const pos = Math.abs(t - j) * R;
      const ii = pos | 0;
      const w = table[ii] + (table[ii + 1] - table[ii]) * (pos - ii);
      wsum += w;
      if (j >= 0 && j < n) sum += x[j] * w;
    }
    out[i] = wsum > 0 ? sum / wsum : 0;
  }
  return out;
}

/**
 * Pitch shift in semitones that keeps the length (or stretches it by
 * `lengthRatio` at the same time): stretch first, then resample.
 */
export function pitchShift(chs: Channels, sr: number, semis: number, mode: StretchMode = 'auto', lengthRatio = 1, onProgress?: Progress): Channels {
  const p = 2 ** (semis / 12);
  const outLen = Math.max(1, Math.round(chs[0].length * lengthRatio));
  if (Math.abs(semis) < 1e-3) return timeStretch(chs, sr, lengthRatio, mode, onProgress);
  const stretched = timeStretch(chs, sr, lengthRatio * p, mode, onProgress && ((v) => onProgress(v * 0.85)));
  const out = stretched.map((c) => resample(c, p, outLen));
  onProgress?.(1);
  return out;
}

// ---------------------------------------------------------------- analysis

/** Spectral flux (rise of the magnitude spectrum) per hop – the "something new starts" curve. */
export function onsetEnvelope(mono: Float32Array, sr: number): { flux: Float32Array; hop: number; n: number } {
  const N = pow2(sr * 0.023);
  const hop = N / 4;
  const frames = Math.max(0, Math.floor((mono.length - N) / hop) + 1);
  const flux = new Float32Array(frames);
  const f = fftOf(N);
  const win = hann(N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const bins = N / 2;
  let prev = new Float32Array(bins);
  let cur = new Float32Array(bins);
  for (let t = 0; t < frames; t++) {
    const o = t * hop;
    for (let i = 0; i < N; i++) { re[i] = mono[o + i] * win[i]; im[i] = 0; }
    f.transform(re, im);
    let s = 0;
    for (let b = 1; b < bins; b++) {
      const m = Math.log1p(100 * Math.hypot(re[b], im[b]));
      cur[b] = m;
      const d = m - prev[b];
      if (d > 0 && t > 0) s += d;
    }
    flux[t] = s;
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  return { flux, hop, n: N };
}

/**
 * Where hits / notes start (sample positions, without 0). `sensitivity`
 * 0..1: higher finds softer hits too.
 */
export function detectOnsets(mono: Float32Array, sr: number, sensitivity = 0.5, minGapSec = 0.07): number[] {
  const { flux, hop, n } = onsetEnvelope(mono, sr);
  if (flux.length < 3) return [];
  let max = 0;
  for (const v of flux) max = Math.max(max, v);
  if (max <= 0) return [];
  const s = Math.min(1, Math.max(0, sensitivity));
  const w = Math.max(2, Math.round((0.1 * sr) / hop));
  const minGap = Math.max(1, Math.round((minGapSec * sr) / hop));
  // relative to the loudest rise, but never below a fixed floor: a steady
  // tone has tiny wobbles in its spectrum that must not count as hits
  const floor = (n / 2) * (0.04 + (1 - s) * 0.12);
  const delta = Math.max((0.04 + (1 - s) * 0.22) * max, floor);
  const factor = 1.15 + (1 - s) * 0.9;
  const found: number[] = [];
  let last = -Infinity;
  for (let t = 1; t < flux.length - 1; t++) {
    const v = flux[t];
    if (v < flux[t - 1] || v < flux[t + 1]) continue;
    let mean = 0;
    let cnt = 0;
    for (let k = Math.max(0, t - w); k <= Math.min(flux.length - 1, t + w); k++) { mean += flux[k]; cnt++; }
    mean /= cnt;
    if (v < mean * factor + delta || t - last < minGap) continue;
    last = t;
    found.push(refineOnset(mono, sr, t * hop + n / 2 - hop / 2, hop));
  }
  // refinement can make two neighbours meet
  return [...new Set(found)].filter((p) => p > 0).sort((a, b) => a - b);
}

/** Moves a rough onset back to where the sound really starts rising. */
function refineOnset(x: Float32Array, sr: number, rough: number, hop: number): number {
  const from = Math.max(0, Math.round(rough - hop * 2));
  const to = Math.min(x.length - 1, Math.round(rough + hop * 2));
  let pk = 0;
  let pkAt = from;
  for (let i = from; i <= to; i++) {
    const a = Math.abs(x[i]);
    if (a > pk) { pk = a; pkAt = i; }
  }
  if (pk <= 0) return Math.max(0, Math.round(rough));
  const sm = Math.max(1, Math.round(sr * 0.0005));
  let i = pkAt;
  while (i > from) {
    let e = 0;
    for (let k = 0; k < sm && i - k >= 0; k++) e = Math.max(e, Math.abs(x[i - k]));
    if (e < pk * 0.08) break;
    i -= sm;
  }
  return Math.max(0, i - Math.round(sr * 0.001));
}

/**
 * Tempo of a loop. Autocorrelation of the onset curve between 60 and 200 BPM,
 * then – loops are cut to whole bars – the exact tempo at which the length is
 * a whole number of beats if one is close.
 */
export function detectBpm(mono: Float32Array, sr: number): { bpm: number; confidence: number } | null {
  const { flux, hop } = onsetEnvelope(mono, sr);
  if (flux.length < 32) return null;
  const fps = sr / hop;
  // remove the slow trend, keep only rises
  const env = new Float32Array(flux.length);
  const w = Math.round(fps * 0.5);
  let acc = 0;
  for (let t = 0; t < flux.length; t++) {
    acc += flux[t];
    if (t > w) acc -= flux[t - w - 1];
    env[t] = Math.max(0, flux[t] - acc / Math.min(t + 1, w + 1));
  }
  const ac = (lag: number) => {
    const l0 = Math.floor(lag);
    const fr = lag - l0;
    let s = 0;
    for (let t = 0; t + l0 + 1 < env.length; t++) s += env[t] * (env[t + l0] * (1 - fr) + env[t + l0 + 1] * fr);
    return s / (env.length - l0);
  };
  let best = 0;
  let bestScore = -Infinity;
  let sum = 0;
  let cnt = 0;
  for (let bpm = 60; bpm <= 200; bpm += 0.5) {
    const lag = (60 / bpm) * fps;
    if (lag * 2 >= env.length) continue;
    // a real beat also shows at twice the period; prefer the usual tempo range a little
    const pref = bpm >= 75 && bpm <= 170 ? 1 : 0.85;
    const sc = (ac(lag) + 0.5 * ac(lag * 2) + 0.25 * ac(lag / 2)) * pref;
    sum += sc;
    cnt++;
    if (sc > bestScore) { bestScore = sc; best = bpm; }
  }
  if (!cnt || bestScore <= 0) return null;
  const confidence = Math.min(1, Math.max(0, (bestScore / (sum / cnt) - 1) / 2));
  // whole-beat length snap
  const dur = mono.length / sr;
  const beats = (dur * best) / 60;
  const whole = Math.round(beats);
  if (whole >= 2) {
    const exact = (whole * 60) / dur;
    if (Math.abs(exact - best) / best < 0.04) best = exact;
  }
  return { bpm: Math.round(best * 100) / 100, confidence };
}

// ---------------------------------------------------------------- clean-up

/** Removes a DC offset / sub-sonic rumble (gentle 10 Hz high-pass). */
export function removeDc(x: Float32Array, sr: number): Float32Array {
  const out = new Float32Array(x.length);
  const r = Math.exp((-TAU * 10) / sr);
  let px = 0;
  let py = 0;
  for (let i = 0; i < x.length; i++) {
    const y = x[i] - px + r * py;
    px = x[i];
    py = y;
    out[i] = y;
  }
  return out;
}

/** Equal-power crossfade of the end into the start, so a loop repeats without a click. */
export function seamlessLoop(chs: Channels, sr: number, fadeSec = 0.03): Channels {
  const len = chs[0].length;
  const n = Math.min(Math.floor(len / 3), Math.max(1, Math.round(sr * fadeSec)));
  return chs.map((c) => {
    const out = c.slice(0, len - n);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      out[i] = c[i] * Math.sin((t * Math.PI) / 2) + c[len - n + i] * Math.cos((t * Math.PI) / 2);
    }
    return out;
  });
}

/** Cuts the sound into `slices` and plays them in a new order (a "flip"). */
export function rearrange(chs: Channels, cuts: number[], order: number[], fadeSamples = 64): Channels {
  const len = chs[0].length;
  const pts = [0, ...cuts.filter((p) => p > 0 && p < len), len];
  const parts = order.filter((i) => i >= 0 && i < pts.length - 1).map((i) => [pts[i], pts[i + 1]] as const);
  const total = parts.reduce((n, [a, b]) => n + (b - a), 0);
  return chs.map((c) => {
    const out = new Float32Array(Math.max(1, total));
    let o = 0;
    for (const [a, b] of parts) {
      const n = b - a;
      const f = Math.min(fadeSamples, Math.floor(n / 4));
      for (let i = 0; i < n; i++) {
        const g = i < f ? i / f : i >= n - f ? (n - 1 - i) / f : 1;
        out[o + i] = c[a + i] * g;
      }
      o += n;
    }
    return out;
  });
}

/** Stutter / glitch: every `chopSec` piece is repeated `repeats` times with a slight fade. */
export function stutter(chs: Channels, sr: number, chopSec: number, repeats: number, every = 2): Channels {
  const len = chs[0].length;
  const n = Math.max(32, Math.round(chopSec * sr));
  const cuts: number[] = [];
  for (let p = n; p < len; p += n) cuts.push(p);
  const pieces = cuts.length + 1;
  const order: number[] = [];
  for (let i = 0; i < pieces; i++) {
    const r = i % every === every - 1 ? Math.max(1, repeats) : 1;
    for (let k = 0; k < r; k++) order.push(i);
  }
  return rearrange(chs, cuts, order, 48);
}

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function peakOf(chs: Channels): number {
  let pk = 0;
  for (const c of chs) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > pk) pk = a; }
  return pk;
}

/** Scales so the loudest point is `target` (linear). */
export function normalize(chs: Channels, target = 0.98): Channels {
  const pk = peakOf(chs);
  if (pk < 1e-9) return chs.map((c) => c.slice());
  const g = target / pk;
  return chs.map((c) => c.map((v) => v * g));
}

// ---------------------------------------------------------------- tone balance

export const BANDS = [
  ['sub', 20, 60], ['low', 60, 250], ['lowMid', 250, 800], ['mid', 800, 3000], ['presence', 3000, 8000], ['air', 8000, 20000],
] as const;
export type Band = (typeof BANDS)[number][0];

/**
 * Average level (dB, per Hz – so bands of different width compare fairly)
 * of six frequency bands over the loud parts of a sound.
 */
export function bandLevels(mono: Float32Array, sr: number): Record<Band, number> {
  const N = 2048;
  const f = fftOf(N);
  const win = hann(N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const power = new Float64Array(N / 2);
  const frames = Math.max(1, Math.floor(mono.length / N));
  const step = Math.max(1, Math.floor(frames / 200));
  let used = 0;
  for (let t = 0; t < frames; t += step) {
    const o = t * N;
    let e = 0;
    for (let i = 0; i < N; i++) { const v = mono[o + i] ?? 0; re[i] = v * win[i]; im[i] = 0; e += v * v; }
    if (e / N < 1e-7) continue; // silence says nothing about the tone
    f.transform(re, im);
    for (let b = 1; b < N / 2; b++) power[b] += re[b] * re[b] + im[b] * im[b];
    used++;
  }
  const out = {} as Record<Band, number>;
  const hzPerBin = sr / N;
  for (const [name, lo, hi] of BANDS) {
    let s = 0;
    let n = 0;
    for (let b = Math.max(1, Math.floor(lo / hzPerBin)); b < Math.min(N / 2, Math.ceil(hi / hzPerBin)); b++) { s += power[b]; n++; }
    out[name] = used && n ? 10 * Math.log10(s / (n * used) + 1e-12) : -120;
  }
  return out;
}
