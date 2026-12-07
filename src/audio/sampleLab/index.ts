// Main-thread side of the Sample Lab: sends a sample to the worker and turns
// the result back into an AudioBuffer.
import LabWorker from './lab.worker?worker&inline';
import { runOp, type FlipInfo, type FlipOp, type LabAnalysis, type LabOp } from './ops';

export type { FlipInfo, LabAnalysis, LabOp };
export type { StretchMode } from './dsp';

function channelsOf(b: AudioBuffer): Float32Array[] {
  return Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice());
}

export function toBuffer(chs: Float32Array[], sampleRate: number): AudioBuffer {
  const out = new AudioBuffer({ length: Math.max(1, chs[0]?.length ?? 1), numberOfChannels: Math.max(1, chs.length), sampleRate });
  chs.forEach((c, i) => out.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return out;
}

function run<T>(op: LabOp | FlipOp | { kind: 'analyze'; sensitivity: number }, b: AudioBuffer, onProgress?: (p: number) => void): Promise<T> {
  const chs = channelsOf(b);
  return new Promise<T>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new LabWorker();
    } catch {
      // no worker (very old engine): do it here
      try { resolve(runOp(op, chs, b.sampleRate, onProgress) as T); } catch (e) { reject(e); }
      return;
    }
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress?.(m.p);
      else if (m.type === 'done') { worker.terminate(); resolve(m.result as T); }
      else if (m.type === 'error') { worker.terminate(); reject(new Error(m.message)); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'Processing failed')); };
    worker.postMessage({ op, channels: chs, sampleRate: b.sampleRate }, chs.map((c) => c.buffer));
  });
}

/** Runs one processing step and returns the new sound. */
export async function labProcess(b: AudioBuffer, op: LabOp, onProgress?: (p: number) => void): Promise<AudioBuffer> {
  const chs = await run<Float32Array[]>(op, b, onProgress);
  return toBuffer(chs, b.sampleRate);
}

/** Hits (sample positions) and tempo of a sound. */
export function labAnalyze(b: AudioBuffer, sensitivity = 0.5): Promise<LabAnalysis> {
  return run<LabAnalysis>({ kind: 'analyze', sensitivity }, b);
}

/** Tempo-matched sound and its chops for a Sample Flip. */
export async function labFlip(b: AudioBuffer, op: Omit<FlipOp, 'kind'>, onProgress?: (p: number) => void): Promise<{ buffer: AudioBuffer; info: FlipInfo }> {
  const r = await run<{ channels: Float32Array[]; info: FlipInfo }>({ kind: 'flip', ...op }, b, onProgress);
  return { buffer: toBuffer(r.channels, b.sampleRate), info: r.info };
}
