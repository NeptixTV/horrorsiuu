// Variations of a recorded beat (audio): a new order of its 1/8 pieces that
// keeps the groove, and a stutter fill at the end. The sound must start on a
// bar line and play in `bpm` (the playlist clip it comes from does).
// Pure functions – worker and unit tests.
import { rearrange, rng, type Channels } from './dsp';

/**
 * Beat shuffle: the pieces on beats 1 and 3 (where the kick usually is) stay,
 * the others are swapped with the piece at the same place of another bar –
 * or, in a one-bar loop, with another piece of the same kind (off-beat for
 * off-beat). The length stays exactly the same.
 */
export function beatShuffle(chs: Channels, sr: number, bpm: number, seed: number): Channels {
  const len = chs[0]?.length ?? 0;
  const eighth = Math.round((60 / bpm / 2) * sr);
  if (eighth < 32 || len < eighth * 4) return chs.map((c) => c.slice());
  const full = Math.floor(len / eighth);
  const r = rng(seed);
  const pos = (i: number) => i % 8;
  const order = Array.from({ length: full }, (_, i) => i);
  const bars = Math.ceil(full / 8);
  for (let i = 0; i < full; i++) {
    const k = pos(i);
    if (k === 0 || k === 4) continue;
    const x = r();
    if (x < 0.5) {
      const same = Array.from({ length: bars }, (_, b) => b * 8 + k).filter((j) => j !== i && j < full);
      const kin = Array.from({ length: full }, (_, j) => j).filter((j) => j !== i && pos(j) !== 0 && pos(j) !== 4 && pos(j) % 2 === k % 2);
      const pool = bars > 1 && same.length ? same : kin;
      if (pool.length) order[i] = pool[Math.floor(r() * pool.length)];
    } else if (x < 0.62 && k % 2 === 1) {
      order[i] = order[i - 1]; // a quick repeat
    }
  }
  // always a real variation
  if (order.every((v, i) => v === i)) {
    const odd = order.filter((_, i) => pos(i) % 2 === 1);
    if (odd.length >= 2) {
      const a = order.indexOf(odd[0]);
      const b = order.indexOf(odd[odd.length - 1]);
      [order[a], order[b]] = [order[b], order[a]];
    }
  }
  const cuts = Array.from({ length: full }, (_, i) => (i + 1) * eighth).filter((c) => c < len);
  // the last (partial) piece stays where it is
  const fullOrder = len > full * eighth ? [...order, full] : order;
  return rearrange(chs, cuts, fullOrder, Math.round(sr * 0.002)).map((c) => (c.length === len ? c : fit(c, len)));
}

function fit(c: Float32Array, len: number): Float32Array {
  const out = new Float32Array(len);
  out.set(c.subarray(0, len));
  return out;
}

/**
 * Stutter fill: the last two beats become the first 1/16 of them, repeated
 * eight times and getting louder – the classic roll into the next part.
 */
export function stutterEnd(chs: Channels, sr: number, bpm: number): Channels {
  const len = chs[0]?.length ?? 0;
  const beat = Math.round((60 / bpm) * sr);
  const piece = Math.round(beat / 4);
  const start = Math.max(0, len - 2 * beat);
  if (piece < 64 || len - start < piece * 2) return chs.map((c) => c.slice());
  const fade = Math.min(96, Math.floor(piece / 4));
  return chs.map((c) => {
    const out = c.slice();
    const src = c.slice(start, start + piece);
    for (let r = 0; start + r * piece < len; r++) {
      const g = 0.55 + 0.45 * Math.min(1, r / 7);
      const o = start + r * piece;
      for (let i = 0; i < piece && o + i < len; i++) {
        const e = i < fade ? i / fade : i >= piece - fade ? (piece - 1 - i) / fade : 1;
        out[o + i] = src[i] * g * e;
      }
    }
    return out;
  });
}
