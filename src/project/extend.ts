// Beat Extend: from a short part of a beat (a clip – and everything that plays
// with it on the other playlist rows) build more music that fits:
//  • a similar part after it (drums with new fills / rolls / pickups, the
//    melody moved inside the key, 808 slides – chords stay),
//  • a clean intro before it (melody only, riser and snare roll into the beat),
//  • a fill at its end (snare roll, hat rolls, kick drops out),
//  • an outro after it (melody only, fading out),
//  • a whole song (intro, part, variation, break, part, variation, outro).
// Audio clips get their variations from the Sample Lab DSP (computed before –
// see `derived`). Pure functions on the project (a draft inside one undo step).
import type { Channel, Clip, Note, Pattern, Project } from '../state/types';
import { MASTER_ID, TICKS_PER_STEP } from '../state/types';
import { patternLength } from '../audio/sequencer';
import { defaultPro, proSound } from '../audio/pro/catalog';
import { makeChannel, makeEffect, makeTrack } from '../state/defaults';
import { SCALES } from '../midi/music';
import { detectKey, scalePcs } from '../audio/sampleLab/key';
import { rng } from '../audio/sampleLab/dsp';
import { secondsToTicks, ticksPerBar, ticksToSeconds, uid } from '../state/utils';

export type ExtendAction = 'similar' | 'intro' | 'fill' | 'outro' | 'song';

export type Role = 'kick' | 'snare' | 'hat' | 'ohat' | 'perc' | 'fx' | 'bass' | 'chords' | 'melody' | 'chops';
const MELODIC = new Set<Role>(['chords', 'melody', 'chops']);

export interface Section {
  start: number;
  end: number;
  clips: Clip[];
}

/** Audio made by the Sample Lab DSP for an audio clip of the section (asset ids). */
export interface DerivedAudio {
  /** the clip's sound with its 1/8 pieces shuffled (same length) */
  similar?: string;
  /** the clip's sound without drums (harmonic part) */
  melody?: string;
  /** the clip's last bar (or all of it, if shorter) with a stutter fill */
  fill?: string;
}

export interface ExtendOptions {
  action: ExtendAction;
  seed: number;
  /** per audio clip id of the section */
  derived?: Record<string, DerivedAudio>;
}

export interface ExtendSummary {
  /** clips that were added */
  clipIds: string[];
  message: string;
}

const INTRO_BARS = 4;
const OUTRO_BARS = 4;
const BREAK_BARS = 4;

// ---------------------------------------------------------------- reading the part

/** The part around the picked clips: their time range and every clip that lies inside it. */
export function sectionOf(p: Project, clipIds: string[]): Section | null {
  const picked = p.clips.filter((c) => clipIds.includes(c.id) && c.kind !== 'automation');
  if (!picked.length) return null;
  const start = Math.min(...picked.map((c) => c.start));
  const end = Math.max(...picked.map((c) => c.start + c.length));
  const tol = TICKS_PER_STEP;
  const clips = p.clips.filter((c) => c.kind !== 'automation' && (clipIds.includes(c.id) || (c.start >= start - tol && c.start + c.length <= end + tol)));
  return { start, end, clips };
}

/** What a channel plays in a beat. */
export function channelRole(ch: Channel, notes: Note[] = []): Role {
  const n = ch.name.toLowerCase();
  if (ch.kind === 'drum' && ch.drum) {
    const t = ch.drum.type;
    if (t === 'kick') return 'kick';
    if (t === 'snare' || t === 'clap' || t === 'rim') return 'snare';
    if (t === 'hihat' || t === 'shaker') return 'hat';
    if (t === 'openhat' || t === 'crash') return 'ohat';
    return 'perc';
  }
  if (ch.kind === 'pro' && ch.pro) {
    const g = proSound(ch.pro.sound)?.group;
    if (g === 'Kicks') return 'kick';
    if (g === 'Snares' || g === 'Claps & Rims') return 'snare';
    if (g === 'Hi-Hats') return 'hat';
    if (g === 'Open Hats & Cymbals') return 'ohat';
    if (g === 'Percussion') return 'perc';
    if (g === 'FX') return 'fx';
    if (g === '808s & Bass') return 'bass';
  }
  if (ch.kind === 'sampler' && ch.sampler?.sliceMode) return 'chops';
  if (/kick|\bbd\b/.test(n)) return 'kick';
  if (/snare|clap|\brim/.test(n)) return 'snare';
  if (/open|crash|ride|cymbal/.test(n)) return 'ohat';
  if (/hat|\bhh\b|shaker/.test(n)) return 'hat';
  if (/perc|conga|bongo|\btom|cowbell|clave|wood/.test(n)) return 'perc';
  if (/riser|impact|\bfx\b/.test(n)) return 'fx';
  if (/808|bass|\bsub\b/.test(n)) return 'bass';
  if (!notes.length) return 'perc'; // only steps: a drum sound
  const avg = notes.reduce((s, x) => s + x.pitch, 0) / notes.length;
  if (avg < 46) return 'bass';
  const starts = new Map<number, number>();
  for (const x of notes) starts.set(x.start, (starts.get(x.start) ?? 0) + 1);
  const chordy = [...starts.values()].filter((k) => k >= 3).length;
  return chordy >= Math.max(1, starts.size * 0.3) ? 'chords' : 'melody';
}

/**
 * What a pattern clip really plays, as a pattern of its own (offset 0, as
 * long as the clip): the clip's offset and the pattern's repeats resolved.
 */
export function flatten(p: Project, clip: Clip, pattern: Pattern): Pattern {
  const len = patternLength(pattern, p.timeSig);
  const steps = Math.max(1, Math.round(clip.length / TICKS_PER_STEP));
  const out: Pattern = { id: uid('pt'), name: pattern.name, color: pattern.color, lengthSteps: steps, steps: {}, notes: {} };
  for (const [id, row] of Object.entries(pattern.steps)) {
    const r = new Array<number>(steps).fill(0);
    const roll = pattern.rolls?.[id];
    const rr = roll ? new Array<number>(steps).fill(1) : null;
    for (let i = 0; i < steps; i++) {
      const pos = (((i * TICKS_PER_STEP + clip.offset) % len) + len) % len;
      const si = Math.round(pos / TICKS_PER_STEP);
      if (si < pattern.lengthSteps && Math.abs(si * TICKS_PER_STEP - pos) < 1) {
        r[i] = row[si] ?? 0;
        if (rr && roll) rr[i] = roll[si] ?? 1;
      }
    }
    if (r.some((v) => v > 0)) {
      out.steps[id] = r;
      if (rr && rr.some((v) => v > 1)) out.rolls = { ...(out.rolls ?? {}), [id]: rr };
    }
  }
  for (const [id, list] of Object.entries(pattern.notes)) {
    const res: Note[] = [];
    const first = Math.floor(clip.offset / len) - 1;
    const last = Math.ceil((clip.offset + clip.length) / len);
    for (let k = first; k <= last; k++) {
      for (const n of list) {
        const s = n.start + k * len - clip.offset;
        if (s < 0 || s >= clip.length) continue;
        res.push({ ...n, id: uid('n'), start: s, length: Math.max(1, Math.min(n.length, clip.length - s)) });
      }
    }
    if (res.length) out.notes[id] = res.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  }
  return out;
}

const roleOf = (p: Project, id: string, pt: Pattern) => {
  const ch = p.channels.find((c) => c.id === id);
  return ch ? channelRole(ch, pt.notes[id]) : 'perc';
};

/** The scale the melodies use: the project's, or – if the notes don't fit it – found from the notes. */
export function melodyScale(p: Project, notes: Note[]): number[] {
  const proj = (SCALES[p.scale] && p.scale !== 'Chromatic' ? SCALES[p.scale] : SCALES.Minor).map((s) => (p.key + s) % 12);
  if (notes.length < 4) return proj;
  const inProj = new Set(proj);
  let fit = 0;
  let all = 0;
  const hist = new Array<number>(12).fill(0);
  for (const n of notes) {
    const pc = ((n.pitch % 12) + 12) % 12;
    hist[pc] += n.length;
    all += n.length;
    if (inProj.has(pc)) fit += n.length;
  }
  if (fit / all >= 0.9) return proj;
  const k = detectKey(hist);
  return scalePcs(k.key, k.mode);
}

/** `steps` scale tones up (+) or down (−) from a pitch. */
export function scaleStep(pitch: number, steps: number, pcs: number[]): number {
  const set = new Set(pcs);
  let x = pitch;
  // start on the nearest scale tone
  for (let d = 0; d < 6 && !set.has(((x % 12) + 12) % 12); d++) x = pitch + (d % 2 ? -(d + 1) / 2 : d / 2 + 1);
  const dir = Math.sign(steps);
  for (let k = 0; k < Math.abs(steps); k++) {
    do x += dir; while (!set.has(((x % 12) + 12) % 12));
  }
  return Math.max(0, Math.min(127, x));
}

// ---------------------------------------------------------------- new patterns

const clonePattern = (pt: Pattern, name: string): Pattern => ({
  id: uid('pt'), name, color: pt.color, lengthSteps: pt.lengthSteps,
  steps: Object.fromEntries(Object.entries(pt.steps).map(([k, v]) => [k, v.slice()])),
  rolls: pt.rolls ? Object.fromEntries(Object.entries(pt.rolls).map(([k, v]) => [k, v.slice()])) : undefined,
  notes: Object.fromEntries(Object.entries(pt.notes).map(([k, v]) => [k, v.map((n) => ({ ...n, id: uid('n') }))])),
});

/**
 * A variation that still sounds like the same beat: kick pickups and moved
 * off-beat kicks, snare ghost notes, hi-hat rolls and accents, open hats and
 * percussion moved, melody notes moved inside the scale (bar starts stay),
 * notes split or left out, chops swapped, 808 slides. Chords stay.
 */
export function varyPattern(p: Project, pt: Pattern, seed: number, amount = 0.4): Pattern {
  const r = rng((seed >>> 0) || 1);
  const out = clonePattern(pt, `${pt.name.replace(/ \(var\)$/, '')} (var)`);
  const spb = ticksPerBar(p.timeSig) / TICKS_PER_STEP;
  const bars = Math.max(1, Math.ceil(out.lengthSteps / spb));
  const fast = p.bpm >= 115;
  const melNotes = Object.entries(out.notes).filter(([id]) => MELODIC.has(roleOf(p, id, pt))).flatMap(([, l]) => l);
  const pcs = melodyScale(p, melNotes);
  let changes = 0;

  for (const [id, row] of Object.entries(out.steps)) {
    const role = roleOf(p, id, pt);
    const free = (i: number) => i >= 0 && i < row.length && !row[i];
    if (role === 'kick') {
      for (let i = 0; i < row.length; i++) {
        if (!row[i] || i % spb === 0 || r() > amount * 0.5) continue;
        const to = i + (r() < 0.5 ? -1 : 1) * (r() < 0.5 ? 1 : 2);
        if (free(to) && Math.floor(to / spb) === Math.floor(i / spb) && to % spb !== 0) { row[to] = row[i]; row[i] = 0; changes++; }
      }
      for (let b = 0; b < bars; b++) {
        if (r() > amount) continue;
        const spots = [spb - 2, spb - 1, spb / 2 - 2, spb / 2 + 3].map((s) => b * spb + s).filter(free);
        if (spots.length) { row[spots[Math.floor(r() * spots.length)]] = 0.8; changes++; }
      }
    } else if (role === 'snare') {
      for (let b = 0; b < bars; b++) {
        if (r() > amount) continue;
        const spots = [3, 7, 10, 11, 14, 15].map((s) => b * spb + Math.round((s * spb) / 16)).filter(free);
        if (spots.length) { row[spots[Math.floor(r() * spots.length)]] = 0.3; changes++; }
      }
    } else if (role === 'hat') {
      const rolls = out.rolls?.[id]?.slice() ?? new Array<number>(row.length).fill(1);
      const hits = row.map((v, i) => (v && i % spb >= spb / 2 ? i : -1)).filter((i) => i >= 0 && (rolls[i] ?? 1) <= 1);
      const n = Math.min(hits.length, 1 + (r() < 0.5 ? 1 : 0) + Math.floor(bars / 2));
      for (let k = 0; k < n; k++) {
        const i = hits.splice(Math.floor(r() * hits.length), 1)[0];
        rolls[i] = fast ? [2, 3, 4][Math.floor(r() * 3)] : 2;
        changes++;
      }
      for (let i = 0; i < row.length; i++) if (row[i] && i % 4 !== 0) row[i] = Math.max(0.3, Math.min(1, row[i] * (0.8 + r() * 0.2)));
      if (rolls.some((v) => v > 1)) out.rolls = { ...(out.rolls ?? {}), [id]: rolls };
    } else if (role === 'ohat') {
      if (r() < amount) {
        for (let i = row.length - 1; i >= 0; i--) {
          if (row[i] && free(i + 2) && Math.floor((i + 2) / spb) === Math.floor(i / spb)) { row[i + 2] = row[i]; row[i] = 0; changes++; }
        }
      }
    } else if (role === 'perc' && r() < amount) {
      for (let b = 0; b < bars; b++) {
        const seg = row.slice(b * spb, (b + 1) * spb);
        const rot = [...seg.slice(-2), ...seg.slice(0, -2)];
        rot.forEach((v, k) => { if (b * spb + k < row.length) row[b * spb + k] = v; });
      }
      changes++;
    }
  }

  const barTicks = spb * TICKS_PER_STEP;
  for (const [id, list] of Object.entries(out.notes)) {
    const role = roleOf(p, id, pt);
    const onBarStart = (n: Note) => n.start % barTicks === 0;
    if (role === 'melody') {
      const keep: Note[] = [];
      for (const n of list) {
        const x = r();
        if (onBarStart(n) || x > amount * 1.45) { keep.push(n); continue; }
        if (x < amount) {
          n.pitch = scaleStep(n.pitch, (r() < 0.5 ? -1 : 1) * (r() < 0.7 ? 1 : 2), pcs);
          keep.push(n);
        } else if (x < amount * 1.3 && n.length >= 2 * TICKS_PER_STEP) {
          const half = Math.round(n.length / 2 / TICKS_PER_STEP) * TICKS_PER_STEP;
          keep.push({ ...n, length: half });
          keep.push({ ...n, id: uid('n'), start: n.start + half, length: n.length - half, pitch: scaleStep(n.pitch, r() < 0.5 ? -1 : 1, pcs), velocity: n.velocity * 0.9 });
        } // else: left out (a rest)
        changes++;
      }
      out.notes[id] = keep.sort((a, b) => a.start - b.start);
    } else if (role === 'chops') {
      const pool = [...new Set(list.map((n) => n.pitch))];
      if (pool.length < 2) continue;
      for (const n of list) {
        if (onBarStart(n) || r() > amount) continue;
        const others = pool.filter((q) => q !== n.pitch);
        n.pitch = others[Math.floor(r() * others.length)];
        changes++;
      }
    } else if (role === 'bass') {
      for (let b = 0; b < bars; b++) {
        if (r() > amount * 0.7) continue;
        const end = (b + 1) * barTicks;
        const last = [...list].reverse().find((n) => n.start < end && n.start + n.length >= end - TICKS_PER_STEP && n.length >= 4 * TICKS_PER_STEP);
        if (!last) continue;
        // an 808 slide up an octave on the last two steps
        last.length -= 2 * TICKS_PER_STEP;
        list.push({ id: uid('n'), pitch: last.pitch + 12, start: end - 2 * TICKS_PER_STEP, length: 2 * TICKS_PER_STEP, velocity: last.velocity * 0.95 });
        changes++;
      }
      list.sort((a, b) => a.start - b.start);
    }
  }

  // never hand back the same thing: a hat roll or an extra kick at the very end
  if (!changes) {
    const hat = Object.keys(out.steps).find((id) => roleOf(p, id, pt) === 'hat');
    const kick = Object.keys(out.steps).find((id) => roleOf(p, id, pt) === 'kick');
    if (hat) {
      const rolls = out.rolls?.[hat]?.slice() ?? new Array<number>(out.lengthSteps).fill(1);
      let i = out.steps[hat].length - 1;
      while (i >= 0 && !out.steps[hat][i]) i--;
      if (i >= 0) { rolls[i] = 3; out.rolls = { ...(out.rolls ?? {}), [hat]: rolls }; }
    } else if (kick && !out.steps[kick][out.lengthSteps - 1]) {
      out.steps[kick][out.lengthSteps - 1] = 0.8;
    } else {
      // chords are never touched – only a melody line may change
      const mel = Object.keys(out.notes).find((id) => out.notes[id].length > 1 && roleOf(p, id, pt) === 'melody');
      if (mel) { const n = out.notes[mel][out.notes[mel].length - 1]; n.pitch = scaleStep(n.pitch, 1, pcs); }
    }
  }
  return out;
}

/** The pattern repeated (or cut) to `steps` steps; `keep` decides which channels stay, `vel` scales by position. */
function tile(pt: Pattern, steps: number, name: string, keep: (id: string) => boolean, vel: (tick: number) => number = () => 1, hatsHalf?: (id: string) => boolean): Pattern | null {
  const len = pt.lengthSteps;
  const out: Pattern = { id: uid('pt'), name, color: pt.color, lengthSteps: steps, steps: {}, notes: {} };
  for (const [id, row] of Object.entries(pt.steps)) {
    const half = hatsHalf?.(id);
    if (!keep(id) && !half) continue;
    const r = new Array<number>(steps).fill(0);
    for (let i = 0; i < steps; i++) {
      const v = row[i % len] ?? 0;
      if (!v || (half && i % 2 === 1)) continue;
      r[i] = Math.max(0.05, Math.min(1, v * vel(i * TICKS_PER_STEP) * (half ? 0.7 : 1)));
    }
    if (r.some((v) => v > 0)) out.steps[id] = r;
  }
  const lenT = len * TICKS_PER_STEP;
  const total = steps * TICKS_PER_STEP;
  for (const [id, list] of Object.entries(pt.notes)) {
    if (!keep(id)) continue;
    const res: Note[] = [];
    for (let k = 0; k * lenT < total; k++) {
      for (const n of list) {
        const s = n.start + k * lenT;
        if (s >= total) continue;
        res.push({ ...n, id: uid('n'), start: s, length: Math.min(n.length, total - s), velocity: Math.max(0.05, Math.min(1, n.velocity * vel(s))) });
      }
    }
    if (res.length) out.notes[id] = res;
  }
  return Object.keys(out.steps).length || Object.keys(out.notes).length ? out : null;
}

/**
 * Clean intro / outro / break from a part: melody only (the break also with
 * soft half-time hats). `partHasMelody`: whether anything in the whole part
 * plays a melody – only a part made of drums alone keeps its hats in an intro.
 */
export function partPattern(p: Project, pt: Pattern, kind: 'intro' | 'outro' | 'break', steps: number, partHasMelody = hasMelody(p, pt)): Pattern | null {
  const role = (id: string) => roleOf(p, id, pt);
  const melodic = partHasMelody;
  const total = steps * TICKS_PER_STEP;
  const name = `${pt.name.replace(/ \(var\)$/, '')} ${kind}`;
  const hats = (id: string) => role(id) === 'hat' && (kind === 'break' || !melodic);
  const vel = kind === 'outro' ? (t: number) => 1 - 0.45 * (t / total) : () => 0.85;
  return tile(pt, steps, name, (id) => MELODIC.has(role(id)), vel, hats);
}

/** Whether a pattern plays chords, a melody or chops. */
export function hasMelody(p: Project, pt: Pattern): boolean {
  return Object.keys(pt.notes).some((id) => MELODIC.has(roleOf(p, id, pt)));
}

/** The last bar of a part as a fill: snare roll, hat rolls, kick and 808 stop on the last beat. */
export function fillPattern(p: Project, pt: Pattern, fromStep: number, steps: number): Pattern {
  const out: Pattern = { id: uid('pt'), name: `${pt.name.replace(/ \(var\)$/, '')} fill`, color: pt.color, lengthSteps: steps, steps: {}, notes: {} };
  const from = fromStep * TICKS_PER_STEP;
  const to = (fromStep + steps) * TICKS_PER_STEP;
  const beat = Math.max(1, Math.round(steps / 4));
  for (const [id, row] of Object.entries(pt.steps)) {
    const role = roleOf(p, id, pt);
    const r = row.slice(fromStep, fromStep + steps);
    while (r.length < steps) r.push(0);
    if (role === 'kick') for (let i = steps - beat; i < steps; i++) r[i] = 0;
    if (role === 'snare') for (let i = steps - beat; i < steps; i++) r[i] = 0.55 + 0.45 * ((i - (steps - beat)) / Math.max(1, beat - 1));
    if (role === 'hat') {
      const rolls = new Array<number>(steps).fill(1);
      for (let i = steps - 2 * beat; i < steps; i++) if (r[i]) rolls[i] = i >= steps - 2 ? 3 : 2;
      out.rolls = { ...(out.rolls ?? {}), [id]: rolls };
    }
    if (r.some((v) => v > 0)) out.steps[id] = r;
  }
  for (const [id, list] of Object.entries(pt.notes)) {
    const role = roleOf(p, id, pt);
    const stop = role === 'bass' ? to - beat * TICKS_PER_STEP : to;
    const res = list.filter((n) => n.start >= from && n.start < stop).map((n) => ({ ...n, id: uid('n'), start: n.start - from, length: Math.max(1, Math.min(n.length, stop - n.start)) }));
    if (res.length) out.notes[id] = res;
  }
  return out;
}

// ---------------------------------------------------------------- arranging

/** Moves everything that starts at or after `at` later by `len` (clips, markers, loop). */
export function insertTime(p: Project, at: number, len: number) {
  if (len <= 0) return;
  for (const c of p.clips) if (c.start >= at) c.start += len;
  for (const m of p.markers ?? []) if (m.tick >= at) m.tick += len;
  if (p.loop.start >= at) { p.loop.start += len; p.loop.end += len; } else if (p.loop.end > at) p.loop.end += len;
}

function fxChannels(p: Project): { riser: string; impact: string } {
  const find = (sound: string, name: string, volume: number) => {
    const ex = p.channels.find((c) => c.kind === 'pro' && c.pro?.sound === sound);
    if (ex) return ex.id;
    const ch = makeChannel('pro', name, MASTER_ID, p.channels.length, { pro: defaultPro(sound), volume });
    p.channels.push(ch);
    return ch.id;
  };
  return { riser: find('fx.riser', 'Riser', 0.45), impact: find('fx.impact', 'Impact', 0.5) };
}

function fxTrack(p: Project): string {
  const ex = p.tracks.find((t) => t.name === 'FX');
  if (ex) return ex.id;
  const t = { ...makeTrack(p.tracks.length + 1), name: 'FX', color: '#56ccf2' };
  p.tracks.push(t);
  return t.id;
}

export function applyExtend(p: Project, clipIds: string[], o: ExtendOptions): ExtendSummary | null {
  const sec = sectionOf(p, clipIds);
  if (!sec) return null;
  const bar = ticksPerBar(p.timeSig);
  const spb = Math.round(bar / TICKS_PER_STEP);
  const L = sec.end - sec.start;
  const derived = o.derived ?? {};
  const patterns = new Map(p.patterns.map((x) => [x.id, x]));
  const flat = new Map<string, Pattern>();
  for (const c of sec.clips) {
    const pt = c.kind === 'pattern' ? patterns.get(c.patternId ?? '') : undefined;
    if (pt) flat.set(c.id, flatten(p, c, pt));
  }
  // where each clip sits inside the part (kept before anything moves)
  const rel = new Map(sec.clips.map((c) => [c.id, c.start - sec.start]));
  const partSteps = Math.max(1, Math.round(L / TICKS_PER_STEP));
  /** A pattern clip's content placed in a pattern as long as the whole part. */
  const partOf = (c: Clip): Pattern | null => {
    const f = flat.get(c.id);
    if (!f) return null;
    const off = rel.get(c.id) ?? 0;
    const so = Math.round(off / TICKS_PER_STEP);
    const out: Pattern = { id: uid('pt'), name: f.name, color: f.color, lengthSteps: partSteps, steps: {}, notes: {} };
    for (const [id, row] of Object.entries(f.steps)) {
      const r = new Array<number>(partSteps).fill(0);
      row.forEach((v, i) => { if (so + i < partSteps) r[so + i] = v; });
      out.steps[id] = r;
    }
    for (const [id, list] of Object.entries(f.notes)) {
      const res = list.filter((n) => n.start + off < L).map((n) => ({ ...n, start: n.start + off, length: Math.min(n.length, L - n.start - off) }));
      if (res.length) out.notes[id] = res;
    }
    return out;
  };
  const added: string[] = [];
  const addPattern = (pt: Pattern | null) => { if (pt) p.patterns.push(pt); return pt; };
  const addClip = (c: Omit<Clip, 'id'>) => { const id = uid('cl'); p.clips.push({ ...c, id }); added.push(id); return id; };
  const base = (c: Clip): Omit<Clip, 'id'> => ({
    trackId: c.trackId, kind: c.kind, start: c.start, length: c.length, offset: c.offset, patternId: c.patternId, assetId: c.assetId,
    gain: c.gain, pan: c.pan, transpose: c.transpose, speed: c.speed, reverse: c.reverse, fx: c.fx?.map((e) => ({ ...e, id: uid('fx') })), name: c.name,
  });
  const melodyFx = (c: Clip) => [...(c.fx ?? []).map((e) => ({ ...e, id: uid('fx') })), makeEffect('filter', { mode: 'highpass', cutoff: 130, resonance: 0.7 })];
  // does anything in the part play a melody (an audio clip counts – its melody is used)
  const partMelodic = [...flat.values()].some((pt) => hasMelody(p, pt)) || sec.clips.some((c) => c.kind === 'audio' && !!derived[c.id]?.melody);
  // the snare of the part (for build-ups)
  const snare = [...flat.values()].flatMap((pt) => Object.keys(pt.steps).filter((id) => roleOf(p, id, pt) === 'snare'))[0];

  /** Riser ending on `drop`, snare roll in the bar before, impact on `drop`. */
  const buildUp = (drop: number, bars: number) => {
    const fx = fxChannels(p);
    const steps = (bars + 1) * spb;
    const pt: Pattern = { id: uid('pt'), name: 'Build-up', color: '#56ccf2', lengthSteps: steps, steps: {}, notes: {} };
    const riserTicks = Math.min(bars * bar, Math.round(secondsToTicks(4, p.bpm)));
    const riserCh = p.channels.find((c) => c.id === fx.riser);
    pt.notes[fx.riser] = [{ id: uid('n'), pitch: riserCh?.rootNote ?? 60, start: bars * bar - riserTicks, length: riserTicks, velocity: 0.8 }];
    pt.steps[fx.impact] = Array.from({ length: steps }, (_, i) => (i === bars * spb ? 1 : 0));
    if (snare) {
      const row = new Array<number>(steps).fill(0);
      const s0 = (bars - 1) * spb;
      for (let i = s0 + spb / 2; i < bars * spb - 2; i++) row[i] = 0.5 + 0.45 * ((i - s0 - spb / 2) / (spb / 2 - 2));
      for (let i = s0; i < s0 + spb / 2; i += 2) row[i] = 0.4;
      pt.steps[snare] = row;
    }
    p.patterns.push(pt);
    addClip({ trackId: fxTrack(p), kind: 'pattern', start: drop - bars * bar, length: steps * TICKS_PER_STEP, offset: 0, patternId: pt.id });
  };

  /** Copies of the part from `from` for `len` ticks (repeated, the last copy cut). */
  const block = (from: number, len: number, kind: 'orig' | 'similar', seed: number) => {
    const vars = new Map<string, Pattern>();
    for (let k = 0; k * L < len; k++) {
      for (const c of sec.clips) {
        const s = from + k * L + (rel.get(c.id) ?? 0);
        if (s >= from + len) continue;
        const length = Math.min(c.length, from + len - s);
        const clip = { ...base(c), start: s, length };
        if (kind === 'similar') {
          if (c.kind === 'pattern') {
            let v = vars.get(c.id);
            if (!v) { v = varyPattern(p, flat.get(c.id) ?? { id: '', name: 'Part', color: '#888', lengthSteps: spb, steps: {}, notes: {} }, seed + added.length * 7919); vars.set(c.id, v); p.patterns.push(v); }
            Object.assign(clip, { patternId: v.id, offset: 0 });
          } else if (derived[c.id]?.similar) {
            Object.assign(clip, { assetId: derived[c.id].similar, offset: 0 });
          }
        }
        addClip(clip);
      }
    }
  };

  /** A clean (melody only) version of the part, `len` long. */
  const clean = (from: number, len: number, kind: 'intro' | 'outro' | 'break') => {
    const steps = Math.round(len / TICKS_PER_STEP);
    let any = false;
    const secs = (t: number) => Math.round(ticksToSeconds(t, p.bpm) * 100) / 100;
    for (const c of sec.clips) {
      const whole = c.kind === 'pattern' ? partOf(c) : null;
      if (whole) {
        const q = addPattern(partPattern(p, whole, kind, steps, partMelodic));
        if (!q) continue;
        any = true;
        const fade = kind === 'outro' ? { fadeOut: secs(len) } : kind === 'intro' ? { fadeIn: secs(bar) } : {};
        addClip({ ...base(c), start: from, length: len, offset: 0, patternId: q.id, ...fade });
      } else if (c.kind === 'audio' && derived[c.id]?.melody) {
        any = true;
        const tiles: string[] = [];
        for (let k = 0; k * L < len; k++) {
          const s = from + k * L + (rel.get(c.id) ?? 0);
          if (s >= from + len) continue;
          tiles.push(addClip({ ...base(c), start: s, length: Math.min(c.length, from + len - s), offset: 0, assetId: derived[c.id].melody, fx: melodyFx(c) }));
        }
        const fadeClip = p.clips.find((x) => x.id === (kind === 'outro' ? tiles[tiles.length - 1] : kind === 'intro' ? tiles[0] : ''));
        if (fadeClip) {
          const sec2 = Math.round(ticksToSeconds(fadeClip.length, p.bpm) * 100) / 100;
          if (kind === 'outro') fadeClip.fadeOut = sec2;
          else fadeClip.fadeIn = Math.min(sec2, Math.round(ticksToSeconds(bar, p.bpm) * 100) / 100);
        }
      }
    }
    return any;
  };

  /** Turns the last bar of the clips that end at `end` into a fill. */
  const fillAt = (end: number) => {
    const fillLen = Math.min(bar, L);
    for (const c of [...p.clips]) {
      if (c.kind === 'automation' || c.start + c.length !== end || c.start > end - fillLen) continue;
      if (c.kind === 'pattern') {
        const src = patterns.get(c.patternId ?? '') ?? p.patterns.find((x) => x.id === c.patternId);
        if (!src || src.name === 'Build-up') continue;
        const fl = flatten(p, c, src);
        const steps = Math.round(fillLen / TICKS_PER_STEP);
        const q = fillPattern(p, fl, fl.lengthSteps - steps, steps);
        p.patterns.push(q);
        if (c.length > fillLen) c.length -= fillLen;
        else { p.clips = p.clips.filter((x) => x.id !== c.id); }
        addClip({ ...base(c), start: end - fillLen, length: fillLen, offset: 0, patternId: q.id });
      } else {
        const srcId = sec.clips.find((s) => s.assetId === c.assetId || derived[s.id]?.similar === c.assetId)?.id;
        const f = srcId ? derived[srcId]?.fill : undefined;
        if (!f) continue;
        if (c.length > fillLen) c.length -= fillLen;
        else { p.clips = p.clips.filter((x) => x.id !== c.id); }
        addClip({ ...base(c), start: end - fillLen, length: fillLen, offset: 0, assetId: f });
      }
    }
  };

  const bars = (t: number) => Math.round((t / bar) * 10) / 10;
  switch (o.action) {
    case 'similar': {
      insertTime(p, sec.end, L);
      block(sec.end, L, 'similar', o.seed);
      return { clipIds: added, message: `Similar part added after it (${bars(L)} bar${L === bar ? '' : 's'})` };
    }
    case 'intro': {
      const len = INTRO_BARS * bar;
      insertTime(p, sec.start, len);
      const any = clean(sec.start, len, 'intro');
      buildUp(sec.start + len, INTRO_BARS);
      return { clipIds: added, message: any ? `Clean intro added before it (${INTRO_BARS} bars, melody only, riser into the beat)` : `Intro added before it (${INTRO_BARS} bars: riser and snare roll – the part has no melody)` };
    }
    case 'outro': {
      const len = OUTRO_BARS * bar;
      insertTime(p, sec.end, len);
      const any = clean(sec.end, len, 'outro');
      if (!any) {
        const n = added.length;
        block(sec.end, len, 'orig', o.seed);
        for (const id of added.slice(n)) {
          const c = p.clips.find((x) => x.id === id);
          if (c && c.start + c.length === sec.end + len) c.fadeOut = Math.round(ticksToSeconds(c.length, p.bpm) * 100) / 100;
        }
      }
      return { clipIds: added, message: `Outro added after it (${OUTRO_BARS} bars${any ? ', melody fading out' : ''})` };
    }
    case 'fill': {
      if (L < 2 * bar) {
        // a short part: one more bar after it that rolls into what comes next
        insertTime(p, sec.end, Math.min(bar, L));
        block(sec.end, Math.min(bar, L), 'orig', o.seed);
        fillAt(sec.end + Math.min(bar, L));
        return { clipIds: added, message: 'Fill bar added after it (snare roll, hat rolls, kick drops out)' };
      }
      fillAt(sec.end);
      return { clipIds: added, message: 'The last bar is a fill now (snare roll, hat rolls, kick drops out)' };
    }
    case 'song': {
      const blk = Math.max(L, 8 * bar);
      const intro = INTRO_BARS * bar;
      const brk = BREAK_BARS * bar;
      const outro = OUTRO_BARS * bar;
      const total = intro + 4 * blk + brk + outro;
      insertTime(p, sec.end, total - L);
      // the part itself is rebuilt as the first "A" block
      const ids = new Set(sec.clips.map((c) => c.id));
      p.clips = p.clips.filter((c) => !ids.has(c.id));
      const S = sec.start;
      const a1 = S + intro;
      const b1 = a1 + blk;
      const br = b1 + blk;
      const a2 = br + brk;
      const b2 = a2 + blk;
      const out = b2 + blk;
      clean(S, intro, 'intro');
      buildUp(a1, INTRO_BARS);
      block(a1, blk, 'orig', o.seed);
      block(b1, blk, 'similar', o.seed);
      fillAt(br);
      if (!clean(br, brk, 'break')) block(br, brk, 'orig', o.seed);
      buildUp(a2, BREAK_BARS);
      block(a2, blk, 'orig', o.seed);
      block(b2, blk, 'similar', o.seed + 1);
      fillAt(out);
      if (!clean(out, outro, 'outro')) block(out, outro, 'orig', o.seed);
      const mk = (tick: number, name: string, color: string) => ({ id: uid('mk'), tick, name, color });
      p.markers = [...(p.markers ?? []).filter((m) => m.tick < S || m.tick >= S + total),
        mk(S, 'Intro', '#56ccf2'), mk(a1, 'Part A', '#ff5c5c'), mk(b1, 'Part B', '#ffbe3d'), mk(br, 'Break', '#9be15d'),
        mk(a2, 'Part A', '#ff5c5c'), mk(b2, 'Part B', '#ffbe3d'), mk(out, 'Outro', '#56ccf2')].sort((x, y) => x.tick - y.tick);
      return { clipIds: added, message: `Whole song built from it: intro, part, variation, break, part, variation, outro (${bars(total)} bars)` };
    }
  }
}

/** Which audio variations an action needs for the audio clips of a part. */
export function audioNeeds(action: ExtendAction): (keyof DerivedAudio)[] {
  switch (action) {
    case 'similar': return ['similar'];
    case 'intro':
    case 'outro': return ['melody'];
    case 'fill': return ['fill'];
    case 'song': return ['similar', 'melody', 'fill'];
  }
}
