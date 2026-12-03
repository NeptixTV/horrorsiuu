// "Make it better" for samples: one-click sound presets and Magic Enhance,
// which listens to the sound first (rumble, mud, dull highs, harshness,
// peaks, stereo width, loudness) and fixes only what it finds.
import type { EffectType, ParamValue } from '../../state/types';
import { makeEffect } from '../../state/defaults';
import { renderWithEffects, reverseBuffer } from '../offlineFx';
import { trimRange } from '../soundAnalysis';
import { bandLevels, detectOnsets, mixToMono, normalize, peakOf, removeDc, type Band } from './dsp';
import { labProcess, toBuffer } from './index';

type Chain = [EffectType, Record<string, ParamValue>][];

export interface SoundCheck {
  peakDb: number;
  rmsDb: number;
  /** peak to loudness distance: big = spiky, small = squashed */
  crestDb: number;
  bands: Record<Band, number>;
  /** 0 = mono … 1 = very wide */
  width: number;
  stereo: boolean;
  percussive: boolean;
}

const db = (v: number) => 20 * Math.log10(Math.max(1e-9, v));

export function checkSound(b: AudioBuffer): SoundCheck {
  const chs = Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c));
  const mono = mixToMono(chs);
  let sum = 0;
  let loud = 0;
  for (let i = 0; i < mono.length; i++) {
    const e = mono[i] * mono[i];
    // loudness of the sounding part only (silence would make it look quiet)
    if (e > 1e-7) { sum += e; loud++; }
  }
  const rms = Math.sqrt(sum / Math.max(1, loud));
  const pk = peakOf(chs);
  let mid = 0;
  let side = 0;
  if (chs.length > 1) {
    const [l, r] = chs;
    for (let i = 0; i < l.length; i += 4) {
      const m = (l[i] + r[i]) / 2;
      const s = (l[i] - r[i]) / 2;
      mid += m * m;
      side += s * s;
    }
  }
  const width = chs.length > 1 ? Math.min(1, Math.sqrt(side / Math.max(1e-12, mid))) : 0;
  const sec = b.duration;
  const hits = detectOnsets(mono, b.sampleRate, 0.5).length;
  return {
    peakDb: db(pk),
    rmsDb: db(rms),
    crestDb: db(pk) - db(rms),
    bands: bandLevels(mono, b.sampleRate),
    width,
    stereo: chs.length > 1 && width > 0.02,
    percussive: sec < 0.6 ? true : hits / sec >= 2,
  };
}

/**
 * The Magic Enhance chain for a sound and what it does, in plain words.
 * Band levels are per Hz, so a natural sound falls about 3 dB per octave;
 * the rules compare neighbours with that in mind.
 */
export function magicChain(a: SoundCheck): { chain: Chain; notes: string[] } {
  const chain: Chain = [];
  const notes: string[] = [];
  const B = a.bands;
  const eq: Record<string, number> = {};
  // rumble: far more energy at the very bottom than a natural sound has (an
  // 808 still keeps its sub: the filter sits below its notes)
  if (B.sub > B.low + 10) {
    chain.push(['filter', { mode: 'highpass', cutoff: 25, resonance: 0.7, mix: 1 }]);
    notes.push('removed rumble below 25 Hz');
  }
  // mud: low mids far above the mids
  const mud = B.lowMid - B.mid - 7;
  if (mud > 0) {
    eq.lowMid = -Math.min(5, 1.5 + mud * 0.5);
    eq.lowMidFreq = 320;
    notes.push(`cleared the mud (${eq.lowMid.toFixed(1)} dB at 320 Hz)`);
  }
  // dull: almost no air
  const dull = B.presence - B.air - 9;
  if (dull > 0) {
    eq.high = Math.min(6, 2 + dull * 0.4);
    eq.highFreq = 10000;
    notes.push(`added air (+${eq.high.toFixed(1)} dB above 10 kHz)`);
  }
  // harsh: presence much louder than the mids
  const harsh = B.presence - B.mid + 2;
  if (harsh > 0) {
    eq.highMid = -Math.min(4, 1 + harsh * 0.5);
    eq.highMidFreq = 3800;
    notes.push(`softened harsh highs (${eq.highMid.toFixed(1)} dB at 3.8 kHz)`);
  }
  // thin: little body compared to the mids
  const thin = B.mid - B.low - 2;
  if (thin > 0 && !(B.presence > B.low + 6 && a.percussive)) {
    eq.low = Math.min(5, 1.5 + thin * 0.4);
    eq.lowFreq = 90;
    notes.push(`more body (+${eq.low.toFixed(1)} dB at 90 Hz)`);
  }
  if (Object.keys(eq).length) chain.push(['eq', eq]);
  // dynamics: punch for hits, glue for everything else
  if (a.percussive) {
    chain.push(['transient', { attack: a.crestDb < 12 ? 0.45 : 0.25, sustain: -0.05, output: 0 }]);
    notes.push('more punch');
  }
  if (a.crestDb > 14) {
    const threshold = Math.max(-50, Math.min(-6, a.rmsDb + 8));
    chain.push(['compressor', { threshold, ratio: 3, attack: a.percussive ? 12 : 6, release: 140, knee: 8, makeup: 0 }]);
    notes.push('evened out the peaks');
  }
  // a touch of tape warmth glues it together
  chain.push(['tape', { drive: 0.22, wow: 0, flutter: 0, tone: 18000, hiss: 0, mix: 1 }]);
  notes.push('warmer (light tape saturation)');
  if (a.stereo && a.width < 0.25) {
    chain.push(['width', { width: 1.3, monoBass: 150, gain: 0 }]);
    notes.push('wider stereo (bass stays in the middle)');
  }
  // loudness: towards a full level without squashing (ceiling −1 dB)
  const target = a.percussive ? -11 : -13;
  const drive = Math.max(0, Math.min(10, target - a.rmsDb));
  chain.push(['limiter', { drive: Math.round(drive * 10) / 10, ceiling: -1, release: 80 }]);
  if (drive > 0.5) notes.push(`louder (+${drive.toFixed(1)} dB, peaks at −1 dB)`);
  return { chain, notes };
}

export interface EnhancePreset {
  id: string;
  icon: string;
  name: string;
  text: string;
  chain?: Chain;
}

export const ENHANCE_PRESETS: EnhancePreset[] = [
  { id: 'magic', icon: '✨', name: 'Magic Enhance', text: 'Listens to the sound first and fixes only what it finds: rumble, mud, dull or harsh highs, weak punch, narrow stereo, low volume.' },
  { id: 'hard', icon: '💥', name: 'Hit harder', text: 'More attack, tighter, louder – for drums and 808s.', chain: [['transient', { attack: 0.55, sustain: -0.1, output: 0 }], ['compressor', { threshold: -18, ratio: 4, attack: 10, release: 110, knee: 6, makeup: 3 }], ['clipper', { drive: 4, ceiling: -1, softness: 0.35, mix: 1, output: -1 }], ['limiter', { drive: 2, ceiling: -1, release: 60 }]] },
  { id: 'warm', icon: '🔥', name: 'Warm & thick', text: 'Analog tape warmth and a fuller low end.', chain: [['tape', { drive: 0.55, wow: 0.1, flutter: 0.05, tone: 14000, hiss: 0, mix: 1 }], ['eq', { low: 2.5, lowFreq: 100, lowMid: 1, high: -1 }]] },
  { id: 'bright', icon: '☀️', name: 'Bright & clear', text: 'Crisp highs, less mud – cuts through the mix.', chain: [['eq', { lowMid: -2.5, lowMidFreq: 300, highMid: 2, high: 5, highFreq: 10000 }]] },
  { id: 'wide', icon: '↔️', name: 'Wide', text: 'Much wider stereo, the bass stays centred.', chain: [['width', { width: 1.7, monoBass: 160, gain: 0 }]] },
  { id: 'dark', icon: '🌑', name: 'Dark & moody', text: 'Rolled-off highs, a little space – sad / drill vibes.', chain: [['filter', { mode: 'lowpass', cutoff: 2400, resonance: 0.9, mix: 1 }], ['eq', { low: 2 }], ['reverb', { size: 0.5, decay: 1.8, predelay: 15, damping: 4000, wet: 0.22, dry: 1 }]] },
  { id: 'lofi', icon: '📼', name: 'Lo-Fi vinyl', text: 'Old sampler grit, wobble and record crackle.', chain: [['lofi', { bits: 11, rate: 18000, tone: 6500, wobble: 0.35, crackle: 0.45, mix: 1 }], ['tape', { drive: 0.4, wow: 0.25, flutter: 0.15, tone: 9000, hiss: 0.15, mix: 1 }]] },
  { id: 'phone', icon: '📞', name: 'Telephone', text: 'Small, mid-only radio / phone sound.', chain: [['eq', { low: -18, lowMid: -6, mid: 8, highMid: -6, high: -18 }], ['distortion', { drive: 0.25, tone: 4000, mix: 1, output: -3 }]] },
  { id: 'space', icon: '🏛️', name: 'Big space', text: 'A big hall around the sound.', chain: [['reverb', { size: 0.9, decay: 4.5, predelay: 35, damping: 8000, wet: 0.35, dry: 1 }]] },
  { id: 'slowed', icon: '🐢', name: 'Slowed + reverb', text: 'Slower and deeper like a tape, with reverb – the classic slowed sound.' },
  { id: 'swell', icon: '🌫️', name: 'Reverse swell', text: 'A reversed reverb that rises into the sound (great before a drop or a vocal).' },
  { id: 'ambient', icon: '🌀', name: 'Ambient stretch', text: '8× longer as a smooth, endless pad.' },
  { id: 'stutter', icon: '⏩', name: 'Stutter', text: 'Every second 1/16 repeats – instant glitch / vocal chop effect.' },
  { id: 'clean', icon: '🧹', name: 'Clean up', text: 'Removes DC offset and silence at both ends, normalizes, soft edges.' },
];

const toInstances = (chain: Chain) => chain.map(([t, p]) => makeEffect(t, p));

function copy(b: AudioBuffer, from = 0, to = b.length): AudioBuffer {
  const out = new AudioBuffer({ length: Math.max(1, to - from), numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(from, to), c);
  return out;
}

/** Slower and deeper like a tape (rate < 1). */
async function tapeSpeed(b: AudioBuffer, rate: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(b.numberOfChannels, Math.max(1, Math.ceil(b.length / rate)), b.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.playbackRate.value = rate;
  src.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

/** Reverse reverb: the reverb of the reversed sound, reversed again, leads into the sound. */
async function reverseSwell(b: AudioBuffer, bpm: number): Promise<AudioBuffer> {
  const wet = await renderWithEffects(reverseBuffer(b), toInstances([['reverb', { size: 0.85, decay: 3, predelay: 0, damping: 7000, wet: 1, dry: 0 }]]), { bpm });
  const swell = reverseBuffer(wet);
  const lead = Math.max(0, swell.length - b.length);
  const out = new AudioBuffer({ length: swell.length, numberOfChannels: 2, sampleRate: b.sampleRate });
  for (let c = 0; c < 2; c++) {
    const d = out.getChannelData(c);
    const s = swell.getChannelData(c);
    const x = b.getChannelData(Math.min(c, b.numberOfChannels - 1));
    for (let i = 0; i < d.length; i++) d[i] = s[i] * 0.8 + (i >= lead ? x[i - lead] : 0);
  }
  return toBuffer(normalize([out.getChannelData(0), out.getChannelData(1)], 0.95), b.sampleRate);
}

function cleanUp(b: AudioBuffer): AudioBuffer {
  const sr = b.sampleRate;
  let chs = Array.from({ length: b.numberOfChannels }, (_, c) => removeDc(b.getChannelData(c), sr));
  const { start, end } = trimRange(chs, sr);
  chs = chs.map((c) => c.slice(start, Math.max(start + 1, end)));
  chs = normalize(chs, 0.97);
  const fade = Math.min(Math.floor(chs[0].length / 4), Math.round(sr * 0.004));
  for (const c of chs) {
    for (let i = 0; i < fade; i++) {
      c[i] *= i / fade;
      c[c.length - 1 - i] *= i / fade;
    }
  }
  return toBuffer(chs, sr);
}

/** Applies a preset; returns the new sound and what was done. */
export async function applyEnhance(b: AudioBuffer, id: string, bpm: number, onProgress?: (p: number) => void): Promise<{ buffer: AudioBuffer; notes: string[] }> {
  const preset = ENHANCE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error('Unknown preset');
  switch (id) {
    case 'magic': {
      const { chain, notes } = magicChain(checkSound(b));
      const out = await renderWithEffects(b, toInstances(chain), { bpm });
      return { buffer: copy(out, 0, Math.min(out.length, b.length)), notes };
    }
    case 'slowed': {
      const slow = await tapeSpeed(b, 0.85);
      const out = await renderWithEffects(slow, toInstances([['reverb', { size: 0.75, decay: 3.2, predelay: 25, damping: 6500, wet: 0.3, dry: 1 }]]), { bpm });
      return { buffer: out, notes: ['15 % slower and 2.8 semitones deeper', 'reverb'] };
    }
    case 'swell': return { buffer: await reverseSwell(b, bpm), notes: ['reverse reverb swell in front of the sound'] };
    case 'ambient': return { buffer: await labProcess(b, { kind: 'paulstretch', ratio: 8, window: 0.25 }, onProgress), notes: ['8× longer as an ambient pad'] };
    case 'stutter': {
      const chop = Math.max(0.03, Math.min(0.5, 15 / bpm)); // a 1/16 note at the project tempo
      return { buffer: await labProcess(b, { kind: 'stutter', chop, repeats: 2, every: 2 }, onProgress), notes: [`every second 1/16 (${Math.round(chop * 1000)} ms) repeated`] };
    }
    case 'clean': return { buffer: cleanUp(b), notes: ['DC offset removed', 'silence trimmed', 'normalized to −0.3 dB', 'soft edges'] };
    default: {
      const out = await renderWithEffects(b, toInstances(preset.chain ?? []), { bpm });
      const tail = preset.chain?.some(([t]) => t === 'reverb' || t === 'delay');
      return { buffer: tail ? out : copy(out, 0, Math.min(out.length, b.length)), notes: [preset.name] };
    }
  }
}
