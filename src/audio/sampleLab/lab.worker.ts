/// <reference lib="webworker" />
// Runs the Sample Lab's heavy processing away from the user interface.
import { runOp, type FlipOp, type LabOp } from './ops';

self.onmessage = (e: MessageEvent<{ op: LabOp | FlipOp; channels: Float32Array[]; sampleRate: number }>) => {
  const { op, channels, sampleRate } = e.data;
  const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
  try {
    const result = runOp(op, channels, sampleRate, (p) => post({ type: 'progress', p }));
    const chs = Array.isArray(result) ? result : 'channels' in result ? result.channels : [];
    post({ type: 'done', result }, chs.map((c) => c.buffer as ArrayBuffer));
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
