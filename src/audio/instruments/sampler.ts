// Goofy Sampler: plays an audio asset chromatically (root note = original
// pitch) with start / end points, a sustain loop, ADSR, a low-pass, mono glide,
// one-shot mode – and slice mode, where every key plays the next chop.
import type { Channel, SamplerParams } from '../../state/types';
import { defaultSampler } from '../../state/defaults';
import { assets } from '../assets';
import { normalizeSampler } from '../../state/normalize';
import { clampFinite } from '../safety';
import { setParam } from '../effects/base';
import { holdAt, type Instrument } from './types';

interface SVoice {
  pitch: number;
  src: AudioBufferSourceNode;
  gain: GainNode;
  peak: number;
  /** when the key is let go (Infinity = held) */
  noteEnd: number;
  end: number;
}

/** Seconds (in the buffer that plays) of the part that sounds for a note. */
export function samplerRegion(p: SamplerParams, duration: number, pitch: number): { from: number; to: number; slice: number | null } | null {
  let a = clampFinite(p.start, 0, 1, 0);
  let b = clampFinite(p.end, 0, 1, 1);
  if (b - a < 0.0005) { a = 0; b = 1; }
  let slice: number | null = null;
  if (p.sliceMode && p.slices.length) {
    const pts = [0, ...p.slices, 1];
    const i = Math.round(pitch) - p.rootNote;
    if (i < 0 || i >= pts.length - 1) return null;
    a = pts[i];
    b = pts[i + 1];
    slice = i;
  }
  // a reversed sample plays the same part backwards
  if (p.reverse) [a, b] = [1 - b, 1 - a];
  return { from: a * duration, to: b * duration, slice };
}

export class Sampler implements Instrument {
  readonly output: GainNode;
  private tone: BiquadFilterNode;
  private p: SamplerParams = defaultSampler();
  private voices: SVoice[] = [];

  constructor(private ctx: BaseAudioContext) {
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.5;
    this.tone.frequency.value = 22000;
    try { this.tone.frequency.automationRate = 'k-rate'; } catch { /* a-rate */ }
    this.output = ctx.createGain();
    this.tone.connect(this.output);
  }

  update(ch: Channel) {
    // a sound of My Sounds that is not in memory yet: load it now (it plays as soon as it is there)
    const id = ch.sampler?.assetId;
    if (id && !assets.has(id)) void assets.ensure(id);
    if (ch.sampler) this.p = normalizeSampler(ch.sampler);
    const t = this.p.tone;
    const f = t >= 0.999 ? 22000 : 150 * Math.pow(130, t);
    setParam(this.tone.frequency, Math.min(f, this.ctx.sampleRate * 0.45), this.ctx, 0.02);
    setParam(this.output.gain, this.p.level, this.ctx, 0.01);
  }

  activeVoices() {
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.end > now);
    return this.voices.length;
  }

  private kill(v: SVoice, time: number) {
    holdAt(v.gain.gain, time, v.peak);
    v.gain.gain.setTargetAtTime(0, time, 0.004);
    try { v.src.stop(time + 0.03); } catch { /* already stopped */ }
    v.end = Math.min(v.end, time + 0.03);
    v.noteEnd = Math.min(v.noteEnd, time);
  }

  private release(v: SVoice, time: number) {
    const rel = Math.max(0.005, this.p.release);
    holdAt(v.gain.gain, time, v.peak);
    v.gain.gain.setTargetAtTime(0, time, rel / 5);
    const stopAt = time + rel + 0.05;
    try { v.src.stop(stopAt); } catch { /* already stopped */ }
    v.noteEnd = Math.min(v.noteEnd, time);
    v.end = Math.min(v.end, stopAt);
  }

  noteOn(pitch: number, velocity: number, time: number, duration?: number) {
    const p = this.p;
    if (!p.assetId || !Number.isFinite(pitch) || !Number.isFinite(time)) return;
    const t = Math.max(time, this.ctx.currentTime);
    velocity = clampFinite(velocity, 0, 1, 0.8);
    if (duration !== undefined && !(duration > 0 && Number.isFinite(duration))) duration = 0.05;
    const buffer = p.reverse ? assets.getReversed(p.assetId) : assets.get(p.assetId);
    if (!buffer) return;
    const region = samplerRegion(p, buffer.duration, pitch);
    if (!region) return;
    // slices play at their own pitch (only "tune" changes them)
    const semis = region.slice === null ? pitch - p.rootNote + p.tune : p.tune;
    const rate = clampFinite(Math.pow(2, semis / 12), 1 / 64, 64, 1);

    // mono: a note that overlaps the held one glides there
    if (p.mono && region.slice === null && !p.oneShot && p.glide > 0) {
      const held = [...this.voices].reverse().find((v) => v.noteEnd > t + 0.001 && v.end > t);
      if (held) {
        const pr = held.src.playbackRate;
        holdAt(pr, t, pr.value);
        pr.setTargetAtTime(rate, t, Math.max(0.005, p.glide / 3));
        held.pitch = pitch;
        if (duration !== undefined) this.release(held, t + duration);
        return;
      }
    }
    if (p.mono) for (const v of this.voices) if (v.end > t) this.kill(v, t);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const loop = p.loop && region.slice === null && !p.oneShot;
    if (loop) {
      const ls = Math.min(Math.max(region.from, (p.reverse ? 1 - p.loopEnd : p.loopStart) * buffer.duration), region.to - 0.005);
      const le = Math.max(Math.min(region.to, (p.reverse ? 1 - p.loopStart : p.loopEnd) * buffer.duration), ls + 0.005);
      src.loop = true;
      src.loopStart = ls;
      src.loopEnd = le;
    }
    const g = this.ctx.createGain();
    const peak = 1 - clampFinite(p.velocity, 0, 1, 1) * (1 - velocity);
    const a = Math.max(0.001, p.attack);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (p.sustain < 0.999 && p.decay > 0) g.gain.setTargetAtTime(peak * p.sustain, t + a, Math.max(0.005, p.decay / 4));
    src.connect(g).connect(this.tone);
    if (loop) src.start(t, region.from);
    else src.start(t, region.from, Math.max(0.001, region.to - region.from));
    const natural = loop ? Infinity : (region.to - region.from) / rate;
    const v: SVoice = { pitch, src, gain: g, peak: p.sustain < 0.999 && p.decay > 0 ? peak * p.sustain : peak, noteEnd: Infinity, end: t + natural };
    src.onended = () => { try { g.disconnect(); } catch { /* ignore */ } };
    if (p.oneShot) {
      v.noteEnd = t;
    } else if (duration !== undefined && duration < natural) {
      this.release(v, t + Math.max(a, duration));
    }
    this.activeVoices();
    this.voices.push(v);
  }

  noteOff(pitch: number, time: number) {
    if (this.p.oneShot) return;
    for (const v of this.voices) {
      if (v.pitch === pitch && v.noteEnd > time && v.end > time) this.release(v, Math.max(time, this.ctx.currentTime));
    }
  }

  allNotesOff(time = this.ctx.currentTime) {
    for (const v of this.voices) this.kill(v, time);
    this.voices = [];
  }

  dispose() {
    this.allNotesOff();
    try { this.tone.disconnect(); } catch { /* ignore */ }
    this.output.disconnect();
  }
}
