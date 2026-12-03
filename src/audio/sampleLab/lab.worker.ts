/// <reference lib="webworker" />
// Runs the Sample Lab's heavy processing away from the user interface.
import { runOp, type LabOp } from './ops';

self.onmessage = (e: MessageEvent<{ op: LabOp; channels: Float32Array[]; sampleRate: number }>) => {
  const { op, channels, sampleRate } = e.data;
  const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
  try {
    const result = runOp(op, channels, sampleRate, (p) => post({ type: 'progress', p }));
    post({ type: 'done', result }, Array.isArray(result) ? result.map((c) => c.buffer as ArrayBuffer) : []);
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
