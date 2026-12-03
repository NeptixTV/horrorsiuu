// The Sample Lab operations that run in the worker (or, if workers are not
// available, on the main thread) – one entry point for both.
import {
  detectBpm, detectOnsets, mixToMono, paulstretch, pitchShift, removeDc, seamlessLoop, stutter, timeStretch,
  type Channels, type Progress, type StretchMode,
} from './dsp';

export type LabOp =
  | { kind: 'stretch'; ratio: number; mode: StretchMode }
  | { kind: 'pitch'; semis: number; ratio: number; mode: StretchMode }
  | { kind: 'paulstretch'; ratio: number; window: number }
  | { kind: 'loop' }
  | { kind: 'dc' }
  | { kind: 'stutter'; chop: number; repeats: number; every: number };

export interface LabAnalysis {
  onsets: number[];
  bpm: number | null;
  confidence: number;
}

export function runOp(op: LabOp | { kind: 'analyze'; sensitivity: number }, chs: Channels, sr: number, onProgress?: Progress): Channels | LabAnalysis {
  switch (op.kind) {
    case 'stretch': return timeStretch(chs, sr, op.ratio, op.mode, onProgress);
    case 'pitch': return pitchShift(chs, sr, op.semis, op.mode, op.ratio, onProgress);
    case 'paulstretch': return paulstretch(chs, sr, op.ratio, op.window, onProgress);
    case 'loop': return seamlessLoop(chs, sr);
    case 'dc': return chs.map((c) => removeDc(c, sr));
    case 'stutter': return stutter(chs, sr, op.chop, op.repeats, op.every);
    case 'analyze': {
      const mono = mixToMono(chs);
      const bpm = detectBpm(mono, sr);
      return { onsets: detectOnsets(mono, sr, op.sensitivity), bpm: bpm?.bpm ?? null, confidence: bpm?.confidence ?? 0 };
    }
  }
}
