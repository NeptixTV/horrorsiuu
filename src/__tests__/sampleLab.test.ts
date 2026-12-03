import { describe, expect, it } from 'vitest';
import {
  detectBpm, detectOnsets, normalize, paulstretch, pitchShift, rearrange, resample, rng, seamlessLoop, stretchPhaseVocoder, stretchWsola, stutter, timeStretch,
} from '../audio/sampleLab/dsp';

const SR = 44100;

function sine(freq: number, sec: number, amp = 0.5) {
  const x = new Float32Array(Math.round(SR * sec));
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
  return x;
}

/** Frequency from the zero crossings in the middle half (ignores the edges). */
function freqOf(x: Float32Array) {
  const a = Math.floor(x.length / 4);
  const b = Math.floor((x.length * 3) / 4);
  let n = 0;
  let first = -1;
  let last = -1;
  for (let i = a + 1; i < b; i++) {
    if (x[i - 1] < 0 && x[i] >= 0) {
      if (first < 0) first = i;
      last = i;
      n++;
    }
  }
  return n > 1 ? ((n - 1) * SR) / (last - first) : 0;
}

function rms(x: Float32Array, from = 0, to = x.length) {
  from = Math.floor(from);
  to = Math.floor(to);
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

/** Drum-like hits: short noise bursts with a fast decay at the given times. */
function hits(times: number[], sec: number) {
  const x = new Float32Array(Math.round(SR * sec));
  const r = rng(3);
  for (const t of times) {
    const at = Math.round(t * SR);
    for (let i = 0; i < SR * 0.12 && at + i < x.length; i++) x[at + i] += (r() * 2 - 1) * 0.8 * Math.exp(-i / (SR * 0.02));
  }
  return x;
}

describe('Sample Lab: time stretching', () => {
  for (const [name, fn] of [['phase vocoder', stretchPhaseVocoder], ['WSOLA', stretchWsola]] as const) {
    it(`${name}: makes a tone 1.5× longer without changing its pitch`, () => {
      const x = sine(440, 1);
      const [y] = fn([x], SR, 1.5);
      expect(y.length).toBe(Math.round(x.length * 1.5));
      expect(freqOf(y)).toBeGreaterThan(436);
      expect(freqOf(y)).toBeLessThan(444);
      // no level drop or blow-up in the middle
      expect(rms(y, y.length / 4, (y.length * 3) / 4)).toBeGreaterThan(rms(x) * 0.8);
      expect(rms(y, y.length / 4, (y.length * 3) / 4)).toBeLessThan(rms(x) * 1.25);
    });

    it(`${name}: makes a tone shorter (0.6×)`, () => {
      const [y] = fn([sine(330, 1)], SR, 0.6);
      expect(y.length).toBe(Math.round(SR * 0.6));
      expect(Math.abs(freqOf(y) - 330)).toBeLessThan(4);
    });
  }

  it('keeps stereo channels apart', () => {
    const l = sine(440, 0.5);
    const r = new Float32Array(l.length);
    const [yl, yr] = timeStretch([l, r], SR, 2, 'melodic');
    expect(rms(yl)).toBeGreaterThan(0.2);
    expect(rms(yr)).toBeLessThan(1e-6);
  });

  it('Paulstretch turns a short sound into a long pad', () => {
    const [y] = paulstretch([sine(220, 0.5)], SR, 8);
    expect(y.length).toBe(Math.round(SR * 0.5 * 8));
    expect(y.every(Number.isFinite)).toBe(true);
    expect(rms(y, y.length / 4, y.length / 2)).toBeGreaterThan(0.05);
  });

  it('refuses nonsense factors', () => {
    expect(() => timeStretch([sine(100, 0.1)], SR, 0)).toThrow();
    expect(() => timeStretch([sine(100, 0.1)], SR, Number.NaN)).toThrow();
  });
});

describe('Sample Lab: pitch', () => {
  it('resampling at 2× is an octave up and half as long', () => {
    const y = resample(sine(300, 1), 2);
    expect(y.length).toBe(SR / 2);
    expect(Math.abs(freqOf(y) - 600)).toBeLessThan(3);
  });

  it('pitch shift +7 semitones keeps the length', () => {
    const x = sine(220, 1);
    const [y] = pitchShift([x], SR, 7, 'melodic');
    expect(y.length).toBe(x.length);
    expect(Math.abs(freqOf(y) - 220 * 2 ** (7 / 12))).toBeLessThan(4);
  });

  it('pitch shift −12 with a length change at the same time', () => {
    const [y] = pitchShift([sine(440, 1)], SR, -12, 'melodic', 1.25);
    expect(y.length).toBe(Math.round(SR * 1.25));
    expect(Math.abs(freqOf(y) - 220)).toBeLessThan(3);
  });
});

describe('Sample Lab: detection', () => {
  it('finds where the hits start', () => {
    const times = [0.25, 0.6, 0.9, 1.4, 1.65];
    const found = detectOnsets(hits(times, 2), SR, 0.5);
    expect(found).toHaveLength(times.length);
    found.forEach((p, i) => expect(Math.abs(p / SR - times[i])).toBeLessThan(0.008));
  });

  it('ignores a steady tone', () => {
    expect(detectOnsets(sine(200, 1.5, 0.4), SR, 0.5)).toHaveLength(0);
  });

  it('detects the tempo of a beat loop', () => {
    // 4 bars at 120 BPM: kick on every beat, quieter off-beats
    const beat = 0.5;
    const times: number[] = [];
    for (let i = 0; i < 16; i++) times.push(i * beat);
    const x = hits(times, 8);
    const off = hits(times.map((t) => t + beat / 2), 8);
    for (let i = 0; i < x.length; i++) x[i] += off[i] * 0.4;
    const r = detectBpm(x, SR);
    expect(r).not.toBeNull();
    expect(Math.abs(r!.bpm - 120)).toBeLessThan(0.5);
  });
});

describe('Sample Lab: tools', () => {
  it('makes loops seamless and shorter by the crossfade', () => {
    const x = sine(100, 1);
    const [y] = seamlessLoop([x], SR, 0.03);
    expect(y.length).toBe(x.length - Math.round(SR * 0.03));
    expect(y.every(Number.isFinite)).toBe(true);
  });

  it('rearranges slices and stutters', () => {
    const x = new Float32Array(1000).map((_, i) => i / 1000);
    const [y] = rearrange([x], [250, 500, 750], [3, 2, 1, 0], 0);
    expect(y).toHaveLength(1000);
    expect(y[0]).toBeCloseTo(0.75);
    expect(y[999]).toBeCloseTo(0.249);
    const [z] = stutter([sine(100, 1)], SR, 0.125, 3, 2);
    // every second of the 8 pieces is played 3 times: 4 + 4 × 3 = 16 pieces
    expect(Math.abs(z.length - SR * 2)).toBeLessThan(64);
  });

  it('normalizes to the target peak', () => {
    const [y] = normalize([sine(100, 0.2, 0.25)], 0.9);
    expect(Math.max(...y)).toBeCloseTo(0.9, 2);
  });
});

describe('Sample Lab: Magic Enhance decisions', () => {
  const base = { peakDb: -1, rmsDb: -14, crestDb: 13, width: 0.4, stereo: true, percussive: false };
  // a natural (pink) balance: about −3 dB per octave per Hz
  const natural = { sub: -40, low: -45, lowMid: -51, mid: -56, presence: -61, air: -65 };

  it('leaves a balanced sound almost alone', async () => {
    const { magicChain } = await import('../audio/sampleLab/enhance');
    const { chain, notes } = magicChain({ ...base, bands: natural });
    expect(chain.find(([t]) => t === 'eq')).toBeUndefined();
    expect(chain.find(([t]) => t === 'filter')).toBeUndefined();
    expect(notes.join(' ')).not.toMatch(/mud|air|harsh|body|rumble/);
  });

  it('cleans mud and adds air to a muddy, dull sound', async () => {
    const { magicChain } = await import('../audio/sampleLab/enhance');
    const { chain, notes } = magicChain({ ...base, bands: { ...natural, lowMid: -42, air: -80 } });
    const eq = chain.find(([t]) => t === 'eq')?.[1] as Record<string, number>;
    expect(eq.lowMid).toBeLessThan(0);
    expect(eq.high).toBeGreaterThan(0);
    expect(notes.join(' ')).toMatch(/mud/);
    expect(notes.join(' ')).toMatch(/air/);
  });

  it('makes quiet sounds louder but never above −1 dB, and punchier when they are hits', async () => {
    const { magicChain } = await import('../audio/sampleLab/enhance');
    const { chain } = magicChain({ ...base, rmsDb: -26, percussive: true, bands: natural });
    const lim = chain.find(([t]) => t === 'limiter')?.[1] as Record<string, number>;
    expect(lim.drive).toBeGreaterThan(5);
    expect(lim.ceiling).toBe(-1);
    expect(chain.some(([t]) => t === 'transient')).toBe(true);
  });

  it('keeps the sub of an 808 (no rumble filter for a strong but normal sub)', async () => {
    const { magicChain } = await import('../audio/sampleLab/enhance');
    const { chain } = magicChain({ ...base, bands: { ...natural, sub: -36 } });
    expect(chain.find(([t]) => t === 'filter')).toBeUndefined();
  });
});

describe('Sampler regions', () => {
  it('plays start…end, slices on keys from the root note, and reversed parts', async () => {
    const { samplerRegion } = await import('../audio/instruments/sampler');
    const { defaultSampler } = await import('../state/defaults');
    const p = { ...defaultSampler('a'), start: 0.25, end: 0.75 };
    expect(samplerRegion(p, 4, 60)).toEqual({ from: 1, to: 3, slice: null });
    const s = { ...defaultSampler('a'), sliceMode: true, slices: [0.25, 0.5, 0.75], rootNote: 48 };
    expect(samplerRegion(s, 4, 48)).toEqual({ from: 0, to: 1, slice: 0 });
    expect(samplerRegion(s, 4, 51)).toEqual({ from: 3, to: 4, slice: 3 });
    expect(samplerRegion(s, 4, 52)).toBeNull();
    expect(samplerRegion(s, 4, 47)).toBeNull();
    // reversed: the same part, read from the reversed buffer
    expect(samplerRegion({ ...p, start: 0, end: 0.25, reverse: true }, 4, 60)).toEqual({ from: 3, to: 4, slice: null });
  });

  it('repairs broken sampler settings from old or damaged projects', async () => {
    const { normalizeSampler } = await import('../state/normalize');
    const s = normalizeSampler({ assetId: 'x', rootNote: 60, slices: [0.5, 'a', 2, 0.25, 0.5, -1], start: 3, sustain: Number.NaN });
    expect(s.slices).toEqual([0.25, 0.5]);
    expect(s.start).toBeGreaterThanOrEqual(0);
    expect(s.start).toBeLessThanOrEqual(1);
    expect(Number.isFinite(s.sustain)).toBe(true);
    // an old project without the new fields plays like before
    const old = normalizeSampler({ assetId: 'x', rootNote: 60, tune: 0, attack: 0.002, release: 0.1, reverse: false, level: 0.9 });
    expect(old).toMatchObject({ start: 0, end: 1, loop: false, sustain: 1, tone: 1, velocity: 1, oneShot: false, mono: false, sliceMode: false });
  });
});
