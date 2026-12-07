import { describe, expect, it } from 'vitest';
import { createBeatProject } from '../project/beatStarter';
import { applyExtend, channelRole, flatten, insertTime, sectionOf, scaleStep, varyPattern } from '../project/extend';
import { collectNoteEvents } from '../audio/sequencer';
import { normalizeProject } from '../state/normalize';
import type { Clip, Project } from '../state/types';
import { TICKS_PER_STEP } from '../state/types';

const BAR = 16 * TICKS_PER_STEP;

/** A short part of a beat: 2 bars of drums, 808, chords and melody at bar 0, and one more clip later. */
function shortBeat(): Project {
  const p = createBeatProject({ genre: 'trap', key: 9, seed: 11 });
  const byName = (n: string) => p.patterns.find((x) => x.name === n)!;
  const melody = p.patterns.find((x) => x.name === 'Bells')!;
  const tr = p.tracks;
  const clip = (id: string, track: number, patternId: string, start: number, length: number): Clip => ({ id, trackId: tr[track].id, kind: 'pattern', patternId, start, length, offset: 0 });
  p.clips = [
    clip('drums', 0, byName('Drums').id, 0, 2 * BAR),
    clip('bass', 1, byName('808').id, 0, 2 * BAR),
    clip('chords', 2, byName('Piano').id, 0, 2 * BAR),
    clip('mel', 3, melody.id, 0, 2 * BAR),
    clip('later', 2, byName('Piano').id, 6 * BAR, 4 * BAR), // later in the song
  ];
  p.markers = [{ id: 'm1', tick: 6 * BAR, name: 'Later', color: '#fff' }];
  return p;
}

const valid = (p: Project) => expect(normalizeProject(JSON.parse(JSON.stringify(p))).fixes).toEqual([]);
const heard = (p: Project, from: number, to: number) => collectNoteEvents(p, 'song', null, from, to).map((e) => `${e.tick - from}|${e.channelId}|${e.pitch}`).sort();

describe('reading a part', () => {
  it('finds everything that plays with the clicked clip', () => {
    const p = shortBeat();
    const s = sectionOf(p, ['drums'])!;
    expect(s.start).toBe(0);
    expect(s.end).toBe(2 * BAR);
    expect(s.clips.map((c) => c.id).sort()).toEqual(['bass', 'chords', 'drums', 'mel']);
  });

  it('knows the roles of the channels', () => {
    const p = createBeatProject({ genre: 'trap', key: 9, seed: 11 });
    const role = (name: string) => {
      const ch = p.channels.find((c) => c.name === name)!;
      const notes = p.patterns.flatMap((x) => x.notes[ch.id] ?? []);
      return channelRole(ch, notes);
    };
    expect(role('Kick')).toBe('kick');
    expect(role('Snare')).toBe('snare');
    expect(role('Hi-Hat')).toBe('hat');
    expect(role('Open Hat')).toBe('ohat');
    expect(role('808')).toBe('bass');
    expect(role('Piano')).toBe('chords');
    expect(role('Bells')).toBe('melody');
  });

  it('flattens a clip with an offset and repeats exactly as it sounds', () => {
    const p = shortBeat();
    const drums = p.patterns.find((x) => x.name === 'Drums')!;
    const c: Clip = { id: 'x', trackId: p.tracks[0].id, kind: 'pattern', patternId: drums.id, start: 8 * BAR, length: 3 * BAR, offset: BAR + 4 * TICKS_PER_STEP };
    const f = flatten(p, c, drums);
    expect(f.lengthSteps).toBe(48);
    const q: Project = { ...p, patterns: [...p.patterns, f], clips: [c] };
    const r: Project = { ...p, patterns: [...p.patterns, f], clips: [{ ...c, patternId: f.id, offset: 0 }] };
    expect(heard(r, 8 * BAR, 11 * BAR)).toEqual(heard(q, 8 * BAR, 11 * BAR));
  });

  it('moves inside the scale', () => {
    const am = [9, 11, 0, 2, 4, 5, 7];
    expect(scaleStep(69, 1, am)).toBe(71);
    expect(scaleStep(69, -1, am)).toBe(67);
    expect(scaleStep(72, 2, am)).toBe(76);
    expect(scaleStep(70, 1, am)).toBe(72); // off-scale start: nearest tone first
  });
});

describe('variation', () => {
  it('sounds like the same beat: backbone and chords stay, details change, all in key', () => {
    const p = createBeatProject({ genre: 'trap', key: 9, seed: 11 });
    const ids = (n: string) => p.channels.find((c) => c.name === n)!.id;
    const drums = p.patterns.find((x) => x.name === 'Drums')!;
    const v = varyPattern(p, drums, 5);
    expect(v.id).not.toBe(drums.id);
    expect(JSON.stringify(v.steps) + JSON.stringify(v.rolls)).not.toBe(JSON.stringify(drums.steps) + JSON.stringify(drums.rolls));
    // kicks on the first step of every bar and the snare backbeat stay
    for (const b of [0, 16]) expect(v.steps[ids('Kick')][b]).toBeGreaterThan(0);
    drums.steps[ids('Snare')].forEach((x, i) => { if (x >= 1) expect(v.steps[ids('Snare')][i]).toBeGreaterThan(0); });
    // chords untouched, melody stays in A minor
    const chords = p.patterns.find((x) => x.name === 'Piano')!;
    const vc = varyPattern(p, chords, 5);
    expect(vc.notes[ids('Piano')].map((n) => [n.pitch, n.start, n.length])).toEqual(chords.notes[ids('Piano')].map((n) => [n.pitch, n.start, n.length]));
    const mel = p.patterns.find((x) => x.name === 'Bells')!;
    const scale = new Set([9, 11, 0, 2, 4, 5, 7]);
    for (const seed of [1, 2, 3, 4]) {
      const vm = varyPattern(p, mel, seed);
      expect(vm.notes[ids('Bells')].every((n) => scale.has(n.pitch % 12))).toBe(true);
    }
    // same seed, same variation
    expect(JSON.stringify(varyPattern(p, drums, 9).steps)).toBe(JSON.stringify(varyPattern(p, drums, 9).steps));
  });
});

describe('extending a part', () => {
  it('moves the rest of the song later', () => {
    const p = shortBeat();
    insertTime(p, 2 * BAR, BAR);
    expect(p.clips.find((c) => c.id === 'later')!.start).toBe(7 * BAR);
    expect(p.markers![0].tick).toBe(7 * BAR);
    expect(p.clips.find((c) => c.id === 'drums')!.start).toBe(0);
  });

  it('similar: a varied copy right after it, the rest moves on', () => {
    const p = shortBeat();
    const r = applyExtend(p, ['drums'], { action: 'similar', seed: 3 })!;
    expect(r.clipIds).toHaveLength(4);
    const added = p.clips.filter((c) => r.clipIds.includes(c.id));
    expect(added.every((c) => c.start === 2 * BAR && c.length === 2 * BAR)).toBe(true);
    expect(p.clips.find((c) => c.id === 'later')!.start).toBe(8 * BAR);
    // it plays something different from the original part
    expect(heard(p, 2 * BAR, 4 * BAR)).not.toEqual(heard(p, 0, 2 * BAR));
    expect(heard(p, 2 * BAR, 4 * BAR).length).toBeGreaterThan(10);
    valid(p);
  });

  it('intro: melody only before it, riser and snare roll into the beat', () => {
    const p = shortBeat();
    const r = applyExtend(p, ['drums'], { action: 'intro', seed: 3 })!;
    expect(p.clips.find((c) => c.id === 'drums')!.start).toBe(4 * BAR);
    const intro = p.clips.filter((c) => r.clipIds.includes(c.id) && c.start === 0);
    expect(intro.length).toBeGreaterThanOrEqual(2);
    const kick = p.channels.find((c) => c.name === 'Kick')!.id;
    const bass = p.channels.find((c) => c.name === '808')!.id;
    const events = collectNoteEvents(p, 'song', null, 0, 4 * BAR);
    expect(events.some((e) => e.channelId === kick)).toBe(false);
    expect(events.some((e) => e.channelId === bass)).toBe(false);
    expect(events.some((e) => p.channels.find((c) => c.id === e.channelId)!.name === 'Bells')).toBe(true);
    // the riser ends on the beat, the impact hits on it
    const riser = p.channels.find((c) => c.pro?.sound === 'fx.riser')!;
    const ev = collectNoteEvents(p, 'song', null, 0, 6 * BAR).find((e) => e.channelId === riser.id)!;
    expect(Math.abs(ev.tick + ev.length - 4 * BAR)).toBeLessThan(2);
    const impact = p.channels.find((c) => c.pro?.sound === 'fx.impact')!;
    expect(collectNoteEvents(p, 'song', null, 4 * BAR, 4 * BAR + 1).some((e) => e.channelId === impact.id)).toBe(true);
    const snare = p.channels.find((c) => c.name === 'Snare')!.id;
    expect(collectNoteEvents(p, 'song', null, 3 * BAR, 4 * BAR).filter((e) => e.channelId === snare).length).toBeGreaterThan(4);
    expect(p.tracks.some((t) => t.name === 'FX')).toBe(true);
    valid(p);
  });

  it('fill: the last bar rolls, the kick drops out on the last beat', () => {
    const p = shortBeat();
    applyExtend(p, ['drums'], { action: 'fill', seed: 3 });
    const kick = p.channels.find((c) => c.name === 'Kick')!.id;
    const snare = p.channels.find((c) => c.name === 'Snare')!.id;
    expect(collectNoteEvents(p, 'song', null, 2 * BAR - 4 * TICKS_PER_STEP, 2 * BAR).some((e) => e.channelId === kick)).toBe(false);
    expect(collectNoteEvents(p, 'song', null, 2 * BAR - 4 * TICKS_PER_STEP, 2 * BAR).filter((e) => e.channelId === snare).length).toBe(4);
    // the first bar is unchanged
    expect(p.clips.find((c) => c.id === 'drums')!.length).toBe(BAR);
    expect(p.clips.find((c) => c.id === 'later')!.start).toBe(6 * BAR);
    valid(p);
  });

  it('outro: melody fading out after it', () => {
    const p = shortBeat();
    const r = applyExtend(p, ['drums'], { action: 'outro', seed: 3 })!;
    const outro = p.clips.filter((c) => r.clipIds.includes(c.id));
    expect(outro.every((c) => c.start === 2 * BAR && (c.fadeOut ?? 0) > 0)).toBe(true);
    const kick = p.channels.find((c) => c.name === 'Kick')!.id;
    expect(collectNoteEvents(p, 'song', null, 2 * BAR, 6 * BAR).some((e) => e.channelId === kick)).toBe(false);
    expect(p.clips.find((c) => c.id === 'later')!.start).toBe(10 * BAR);
    valid(p);
  });

  it('song: intro, part, variation, break, part, variation, outro', () => {
    const p = shortBeat();
    applyExtend(p, ['drums'], { action: 'song', seed: 3 });
    expect(p.markers!.map((m) => m.name)).toEqual(['Intro', 'Part A', 'Part B', 'Break', 'Part A', 'Part B', 'Outro', 'Later']);
    const at = (n: string) => p.markers!.find((m) => m.name === n)!.tick;
    expect(at('Part A')).toBe(4 * BAR);
    expect(at('Part B')).toBe(12 * BAR);
    expect(at('Outro')).toBe(40 * BAR);
    expect(at('Later')).toBe(48 * BAR);
    // the drums play in the parts but not in the intro
    const kick = p.channels.find((c) => c.name === 'Kick')!.id;
    expect(collectNoteEvents(p, 'song', null, 0, 4 * BAR).some((e) => e.channelId === kick)).toBe(false);
    expect(collectNoteEvents(p, 'song', null, 4 * BAR, 6 * BAR).some((e) => e.channelId === kick)).toBe(true);
    expect(heard(p, 12 * BAR, 14 * BAR)).not.toEqual(heard(p, 4 * BAR, 6 * BAR));
    valid(p);
  });

  it('audio clips get the prepared sounds (variation, melody without drums, fill)', () => {
    const p = shortBeat();
    p.clips = [{ id: 'a1', trackId: p.tracks[4].id, kind: 'audio', assetId: 'au_beat', start: 0, length: 2 * BAR, offset: 0.5, gain: 0.8, speed: 1 }];
    p.assets.au_beat = { id: 'au_beat', name: 'beat', duration: 4, sampleRate: 44100, channels: 2 };
    for (const id of ['au_var', 'au_mel', 'au_fill']) p.assets[id] = { id, name: id, duration: 3, sampleRate: 44100, channels: 2 };
    const derived = { a1: { similar: 'au_var', melody: 'au_mel', fill: 'au_fill' } };
    const q = JSON.parse(JSON.stringify(p)) as Project;
    const r1 = applyExtend(q, ['a1'], { action: 'similar', seed: 1, derived })!;
    expect(q.clips.find((c) => c.id === r1.clipIds[0])).toMatchObject({ assetId: 'au_var', start: 2 * BAR, offset: 0, gain: 0.8 });
    const q2 = JSON.parse(JSON.stringify(p)) as Project;
    const r2 = applyExtend(q2, ['a1'], { action: 'intro', seed: 1, derived })!;
    const mel = q2.clips.filter((c) => r2.clipIds.includes(c.id) && c.kind === 'audio');
    expect(mel).toHaveLength(2); // 2-bar part tiled over the 4-bar intro
    expect(mel.every((c) => c.assetId === 'au_mel' && c.fx?.some((e) => e.type === 'filter'))).toBe(true);
    const q3 = JSON.parse(JSON.stringify(p)) as Project;
    applyExtend(q3, ['a1'], { action: 'fill', seed: 1, derived });
    expect(q3.clips.find((c) => c.assetId === 'au_fill')).toMatchObject({ start: BAR, length: BAR });
    valid(q3);
  });
});
