// The Sample Lab operations that run in the worker (or, if workers are not
// available, on the main thread) – one entry point for both.
import {
  detectBpm, detectOnsets, mixToMono, paulstretch, pitchShift, removeDc, seamlessLoop, stutter, timeStretch,
  type Channels, type Progress, type StretchMode,
} from './dsp';
import { prepareFlip, type FlipInfo, type FlipPrepOptions } from './flip';
import { beatShuffle, stutterEnd } from './vary';

export type LabOp =
  | { kind: 'stretch'; ratio: number; mode: StretchMode }
  | { kind: 'pitch'; semis: number; ratio: number; mode: StretchMode }
  | { kind: 'paulstretch'; ratio: number; window: number }
  | { kind: 'loop' }
  | { kind: 'dc' }
  | { kind: 'stutter'; chop: number; repeats: number; every: number }
  /** a new order of the 1/8 pieces of a beat that keeps its groove */
  | { kind: 'shuffle'; bpm: number; seed: number }
  /** the last beats of a part stutter into the next one (a fill) */
  | { kind: 'fill'; bpm: number };

export type FlipOp = { kind: 'flip' } & FlipPrepOptions;
export type { FlipInfo };

export interface LabAnalysis {
  onsets: number[];
  bpm: number | null;
  confidence: number;
}

export function runOp(op: LabOp | FlipOp | { kind: 'analyze'; sensitivity: number }, chs: Channels, sr: number, onProgress?: Progress): Channels | LabAnalysis | { channels: Channels; info: FlipInfo } {
  switch (op.kind) {
    case 'stretch': return timeStretch(chs, sr, op.ratio, op.mode, onProgress);
    case 'pitch': return pitchShift(chs, sr, op.semis, op.mode, op.ratio, onProgress);
    case 'paulstretch': return paulstretch(chs, sr, op.ratio, op.window, onProgress);
    case 'loop': return seamlessLoop(chs, sr);
    case 'dc': return chs.map((c) => removeDc(c, sr));
    case 'stutter': return stutter(chs, sr, op.chop, op.repeats, op.every);
    case 'shuffle': return beatShuffle(chs, sr, op.bpm, op.seed);
    case 'fill': return stutterEnd(chs, sr, op.bpm);
    case 'flip': return prepareFlip(chs, sr, op, onProgress);
    case 'analyze': {
      const mono = mixToMono(chs);
      const bpm = detectBpm(mono, sr);
      return { onsets: detectOnsets(mono, sr, op.sensitivity), bpm: bpm?.bpm ?? null, confidence: bpm?.confidence ?? 0 };
    }
  }
}
