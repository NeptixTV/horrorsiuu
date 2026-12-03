// Turning chops (cut points of a sample) into something playable: drum pads
// with a pattern that rebuilds the original groove, or one sampler that plays
// chop 1, 2, 3 … on consecutive keys.
import { assets } from '../../audio/assets';
import { markAssetPending, registerAsset } from '../../project/manager';
import { addChannel, updateSampler } from '../../state/actions';
import { makePattern } from '../../state/defaults';
import { getProject, update } from '../../state/store';
import { PPQ, TICKS_PER_STEP, type Note } from '../../state/types';
import { setUI } from '../../state/ui';
import { uid } from '../../state/utils';

/** Keeps a sound in the open project (it is saved with the project). */
export function addProjectSound(buffer: AudioBuffer, name: string): string {
  const id = uid('au');
  assets.add(id, buffer, name);
  markAssetPending(id);
  registerAsset(id, name);
  return id;
}

/** The pieces between the cut points (sample positions), each with soft edges. */
export function cutPieces(buffer: AudioBuffer, cuts: number[]): AudioBuffer[] {
  const pts = [0, ...cuts.filter((c) => c > 0 && c < buffer.length).sort((a, b) => a - b), buffer.length];
  const fade = Math.round(buffer.sampleRate * 0.002);
  const out: AudioBuffer[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const n = Math.max(1, pts[i + 1] - pts[i]);
    const b = new AudioBuffer({ length: n, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = b.getChannelData(c);
      d.set(buffer.getChannelData(c).subarray(pts[i], pts[i] + n));
      const f = Math.min(fade, Math.floor(n / 4));
      for (let k = 0; k < f; k++) { d[k] *= k / f; d[n - 1 - k] *= k / f; }
    }
    out.push(b);
  }
  return out;
}

/** 1/16 steps (at `bpm`) where every chop starts – chop 1 always on step 0. */
export function chopSteps(starts: number[], sampleRate: number, bpm: number): number[] {
  const step = 60 / bpm / 4;
  const first = starts[0] ?? 0;
  return starts.map((s) => Math.max(0, Math.round((s - first) / sampleRate / step)));
}

function patternLength(lastStep: number) {
  return Math.min(256, Math.max(16, Math.ceil((lastStep + 1) / 16) * 16));
}

const MAX_PADS = 16;

/** Every chop on its own drum pad (one-shot) and a pattern that plays them like the original. */
export function chopsToPads(buffer: AudioBuffer, cuts: number[], name: string, bpm: number): { channels: string[]; patternId: string } {
  const pieces = cutPieces(buffer, cuts).slice(0, MAX_PADS);
  const starts = [0, ...cuts.filter((c) => c > 0 && c < buffer.length).sort((a, b) => a - b)].slice(0, pieces.length);
  const steps = chopSteps(starts, buffer.sampleRate, bpm);
  const channels = pieces.map((b, i) => {
    const id = addChannel('sampler', { assetId: addProjectSound(b, `${name} · chop ${i + 1}`), name: `Chop ${i + 1}`, rootNote: 60 });
    updateSampler(id, { oneShot: true, release: 0.02 });
    return id;
  });
  const p = getProject();
  const pt = makePattern(p.patterns.length + 1, patternLength(Math.max(0, ...steps)));
  pt.name = `Chops · ${name}`.slice(0, 40);
  channels.forEach((id, i) => {
    const row = new Array(pt.lengthSteps).fill(0);
    if (steps[i] < pt.lengthSteps) row[steps[i]] = 1;
    pt.steps[id] = row;
  });
  update('Chops to pads', (d) => { d.patterns.push(pt); });
  setUI({ selectedPatternId: pt.id, dockOpen: true, dockTab: 'drums' });
  return { channels, patternId: pt.id };
}

/** One sampler with all chops on the keys from C3 up, and a pattern that plays them in order. */
export function chopsToSampler(buffer: AudioBuffer, cuts: number[], name: string, bpm: number): { channel: string; patternId: string } {
  const sorted = cuts.filter((c) => c > 0 && c < buffer.length).sort((a, b) => a - b).slice(0, 126);
  const root = 48;
  const asset = addProjectSound(buffer, name);
  const channel = addChannel('sampler', { assetId: asset, name: `${name} chops`.slice(0, 40), rootNote: root });
  updateSampler(channel, { slices: sorted.map((c) => c / buffer.length), sliceMode: true, rootNote: root });
  const pts = [0, ...sorted, buffer.length];
  const tps = (bpm / 60) * PPQ / buffer.sampleRate; // ticks per sample
  const notes: Note[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    notes.push({ id: uid('n'), pitch: root + i, start: Math.round(pts[i] * tps), length: Math.max(6, Math.round((pts[i + 1] - pts[i]) * tps)), velocity: 0.9 });
  }
  const last = notes.reduce((m, n) => Math.max(m, n.start + n.length), 0);
  const p = getProject();
  const pt = makePattern(p.patterns.length + 1, patternLength(Math.ceil(last / TICKS_PER_STEP) - 1));
  pt.name = `Chops · ${name}`.slice(0, 40);
  pt.notes[channel] = notes;
  update('Chops to sampler', (d) => { d.patterns.push(pt); });
  setUI({ selectedPatternId: pt.id, pianoChannelId: channel, selectedChannelId: channel, dockOpen: true, dockTab: 'piano' });
  return { channel, patternId: pt.id };
}
