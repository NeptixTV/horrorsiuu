// Goofy Sampler editor: drag start / end / loop markers and chops right on the
// waveform, shape the sound with ADSR, tone, glide – or open the Sample Lab.
import { useRef, useState } from 'react';
import type { Channel, SamplerParams } from '../../state/types';
import { updateChannel, updateSampler } from '../../state/actions';
import { beginGesture, endGesture, useProject } from '../../state/store';
import { openWindow, toast } from '../../state/ui';
import { LIBRARY } from '../../audio/library';
import { assets } from '../../audio/assets';
import { engine } from '../../audio/engine';
import { labAnalyze } from '../../audio/sampleLab';
import { noteName } from '../../midi/music';
import { clamp, rgba } from '../../state/utils';
import { theme } from '../../styles/themes';
import { decodeAudioFile } from '../../project/manager';
import { Knob } from '../components/Knob';
import { Icon } from '../components/Icon';
import { Select } from '../components/Select';
import { useCanvas } from '../visualizers/Visualizers';
import { readDragPayload } from '../browser/Browser';

type Marker = 'start' | 'end' | 'loopStart' | 'loopEnd' | number;

const ms = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const pct = (v: number) => `${Math.round(v * 100)}%`;

function markerValue(s: SamplerParams, m: Marker) {
  return typeof m === 'number' ? s.slices[m] : s[m];
}

function SamplerWave({ ch }: { ch: Channel }) {
  const s = ch.sampler!;
  const drag = useRef<{ m: Marker; moved: boolean } | null>(null);
  const ref = useCanvas((ctx, w, h) => {
    const t = theme();
    ctx.fillStyle = '#08090b';
    ctx.fillRect(0, 0, w, h);
    const peaks = s.assetId ? assets.getPeaks(s.assetId) : undefined;
    if (!peaks) {
      ctx.fillStyle = t.dim;
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Drop a sample here or choose one below', w / 2, h / 2);
      ctx.textAlign = 'left';
      return;
    }
    const X = (f: number) => (s.reverse ? 1 - f : f) * w;
    // loop region
    if (s.loop && !s.sliceMode) {
      ctx.fillStyle = rgba(t.accent2, 0.12);
      const a = X(s.loopStart);
      const b = X(s.loopEnd);
      ctx.fillRect(Math.min(a, b), 0, Math.abs(b - a), h);
    }
    const n = peaks.data.length / 2;
    for (let x = 0; x < w; x++) {
      const f = x / w;
      const inside = s.sliceMode || (s.reverse ? 1 - f : f) >= s.start && (s.reverse ? 1 - f : f) <= s.end;
      ctx.fillStyle = inside ? ch.color : rgba(ch.color, 0.25);
      const i0 = Math.floor(f * n);
      const i1 = Math.max(i0 + 1, Math.floor(((x + 1) / w) * n));
      let mn = 0;
      let mx = 0;
      for (let i = i0; i < i1; i++) { mn = Math.min(mn, peaks.data[i * 2]); mx = Math.max(mx, peaks.data[i * 2 + 1]); }
      ctx.fillRect(x, h / 2 - mx * (h / 2 - 4), 1, Math.max(1, (mx - mn) * (h / 2 - 4)));
    }
    const line = (f: number, color: string, label: string) => {
      const x = Math.round(X(f));
      ctx.fillStyle = color;
      ctx.fillRect(x - 0.5, 0, 1.5, h);
      ctx.beginPath();
      ctx.moveTo(x - 5, 0);
      ctx.lineTo(x + 5, 0);
      ctx.lineTo(x, 7);
      ctx.closePath();
      ctx.fill();
      ctx.font = '700 9px Inter, sans-serif';
      ctx.fillText(label, Math.min(w - 12, x + 3), h - 4);
    };
    if (s.sliceMode || s.slices.length) {
      s.slices.forEach((f, i) => line(f, s.sliceMode ? '#ffd166' : rgba('#ffd166', 0.5), String(i + 2)));
    }
    if (!s.sliceMode) {
      line(s.start, '#9be15d', 'S');
      line(s.end, '#ff6b6b', 'E');
      if (s.loop) {
        line(s.loopStart, t.accent2, 'L');
        line(s.loopEnd, t.accent2, 'L');
      }
    }
  }, [s, ch.color]);

  const posOf = (e: React.PointerEvent | React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const f = clamp((e.clientX - r.left) / r.width, 0, 1);
    return s.reverse ? 1 - f : f;
  };
  const nearest = (e: React.PointerEvent | React.MouseEvent): Marker | null => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = 7 / r.width;
    const f = posOf(e);
    const cands: Marker[] = s.sliceMode ? s.slices.map((_, i) => i) : ['start', 'end', ...(s.loop ? ['loopStart', 'loopEnd'] as const : []), ...s.slices.map((_, i) => i)];
    let best: Marker | null = null;
    let d = px;
    for (const m of cands) {
      const dd = Math.abs(markerValue(s, m) - f);
      if (dd <= d) { d = dd; best = m; }
    }
    return best;
  };

  const set = (m: Marker, f: number) => {
    if (typeof m === 'number') {
      const prev = m > 0 ? s.slices[m - 1] : 0;
      const next = m < s.slices.length - 1 ? s.slices[m + 1] : 1;
      const slices = s.slices.slice();
      slices[m] = clamp(f, prev + 0.001, next - 0.001);
      updateSampler(ch.id, { slices });
    } else if (m === 'start') updateSampler(ch.id, { start: clamp(f, 0, s.end - 0.001) });
    else if (m === 'end') updateSampler(ch.id, { end: clamp(f, s.start + 0.001, 1) });
    else if (m === 'loopStart') updateSampler(ch.id, { loopStart: clamp(f, 0, s.loopEnd - 0.001) });
    else updateSampler(ch.id, { loopEnd: clamp(f, s.loopStart + 0.001, 1) });
  };

  return (
    <canvas
      ref={ref}
      className="drum-wave tall sampler-wave"
      title="Drag S / E (start, end), L (loop) or the numbered chops · click to listen · double-click adds or removes a chop"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const m = nearest(e);
        if (m === null) return;
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        beginGesture();
        drag.current = { m, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) {
          (e.currentTarget as HTMLElement).style.cursor = nearest(e) !== null ? 'ew-resize' : 'pointer';
          return;
        }
        d.moved = true;
        set(d.m, posOf(e));
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d) { endGesture(); if (d.moved) return; }
        // a click plays the part (or the chop) under the mouse
        const f = posOf(e);
        let pitch = s.rootNote;
        if (s.sliceMode) pitch = s.rootNote + s.slices.filter((x) => x <= f).length;
        engine.previewNote(ch.id, pitch, 0.9, 0.6);
      }}
      onDoubleClick={(e) => {
        const m = nearest(e);
        if (typeof m === 'number') updateSampler(ch.id, { slices: s.slices.filter((_, i) => i !== m) });
        else if (m === null) updateSampler(ch.id, { slices: [...s.slices, posOf(e)].sort((a, b) => a - b) });
      }}
    />
  );
}

export function SamplerEditor({ ch }: { ch: Channel }) {
  const s = ch.sampler!;
  const projectAssets = useProject((st) => st.project.assets);
  const [busy, setBusy] = useState(false);
  const options = [
    ...LIBRARY.map((l) => ({ id: l.id, name: `${l.category} · ${l.name}` })),
    ...Object.values(projectAssets).filter((a) => !a.builtin).map((a) => ({ id: a.id, name: `Project · ${a.name}` })),
  ];
  if (s.assetId && !options.some((o) => o.id === s.assetId)) options.push({ id: s.assetId, name: assets.name(s.assetId) });
  const buf = s.assetId ? assets.get(s.assetId) : undefined;
  const set = (patch: Partial<SamplerParams>) => updateSampler(ch.id, patch);

  const autoChop = async () => {
    if (!buf) return;
    setBusy(true);
    try {
      const a = await labAnalyze(buf, 0.5);
      if (!a.onsets.length) { toast('No hits found – add chops with a double-click on the waveform', 'info'); return; }
      set({ slices: a.onsets.map((o) => o / buf.length).filter((f) => f > 0 && f < 1).slice(0, 126), sliceMode: true });
      toast(`${a.onsets.length + 1} chops – play them from ${noteName(s.rootNote)} upwards`, 'ok');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="drum-edit"
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault();
        const f = e.dataTransfer.files?.[0];
        if (f) {
          const res = await decodeAudioFile(f);
          if (res) { set({ assetId: res.id, start: 0, end: 1, slices: [], sliceMode: false }); updateChannel(ch.id, { name: res.name }, 'Load sample'); }
          return;
        }
        const p = readDragPayload(e);
        if (p?.type === 'sample') { set({ assetId: p.assetId, start: 0, end: 1, slices: [], sliceMode: false }); updateChannel(ch.id, { name: p.name }, 'Load sample'); }
      }}
    >
      <SamplerWave ch={ch} />
      <div className="syn-row center">
        <Select className="input" style={{ maxWidth: 240 }} value={s.assetId ?? ''} onChange={(e) => {
          const id = e.target.value || null;
          const lib = LIBRARY.find((l) => l.id === id);
          set({ assetId: id, rootNote: lib?.root ?? s.rootNote, start: 0, end: 1, slices: [], sliceMode: false });
          if (id) updateChannel(ch.id, { name: lib?.name ?? assets.name(id) }, 'Load sample');
        }}>
          <option value="">— no sample —</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
        <span className="label">{buf ? `${buf.duration.toFixed(2)} s · ${buf.numberOfChannels} ch` : ''}</span>
        <button className="btn small" disabled={!s.assetId} title="Stretch, pitch, chop and enhance this sample" onClick={() => s.assetId && openWindow({ kind: 'sampleEditor', assetId: s.assetId })}><Icon name="sparkle" size={11} /> Sample Lab</button>
      </div>
      <div className="syn-row center">
        <label className="inst-field">
          <span className="knob-label">{s.sliceMode ? 'Chop 1 on' : 'Root'}</span>
          <Select className="input small-select" value={s.rootNote} onChange={(e) => set({ rootNote: Number(e.target.value) })}>
            {Array.from({ length: 73 }, (_, i) => 24 + i).map((n) => <option key={n} value={n}>{noteName(n)}</option>)}
          </Select>
        </label>
        <Knob value={s.tune} min={-24} max={24} defaultValue={0} size={34} label="Tune" bipolar onChange={(v) => set({ tune: v })} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} st`} />
        <Knob value={s.attack} min={0.001} max={2} log defaultValue={0.002} size={34} label="Attack" onChange={(v) => set({ attack: v })} format={ms} />
        <Knob value={s.decay} min={0.01} max={5} log defaultValue={0.3} size={34} label="Decay" onChange={(v) => set({ decay: v })} format={ms} />
        <Knob value={s.sustain} min={0} max={1} defaultValue={1} size={34} label="Sustain" onChange={(v) => set({ sustain: v })} format={pct} />
        <Knob value={s.release} min={0.005} max={4} log defaultValue={0.1} size={34} label="Release" onChange={(v) => set({ release: v })} format={ms} />
        <Knob value={s.tone} min={0} max={1} defaultValue={1} size={34} label="Tone" onChange={(v) => set({ tone: v })} format={(v) => (v >= 0.999 ? 'open' : pct(v))} />
        <Knob value={s.velocity} min={0} max={1} defaultValue={1} size={34} label="Velocity" onChange={(v) => set({ velocity: v })} format={pct} title="How much quieter soft notes play" />
        <Knob value={s.level} min={0} max={1.5} defaultValue={0.9} size={34} label="Level" onChange={(v) => set({ level: v })} format={pct} />
      </div>
      <div className="syn-row center">
        <button className={`btn small ${s.loop ? 'on' : ''}`} disabled={s.sliceMode} title="Repeat the part between the L markers while the key is held" onClick={() => set({ loop: !s.loop, ...(s.loop ? {} : { loopStart: s.start, loopEnd: s.end }) })}>Loop</button>
        <button className={`btn small ${s.oneShot ? 'on' : ''}`} title="Always play to the end (drums, chops)" onClick={() => set({ oneShot: !s.oneShot })}>One-shot</button>
        <button className={`btn small ${s.mono ? 'on' : ''}`} title="One note at a time; overlapping notes glide (808 style)" onClick={() => set({ mono: !s.mono })}>Mono</button>
        {s.mono && <Knob value={s.glide} min={0} max={0.6} defaultValue={0.06} size={28} label="Glide" onChange={(v) => set({ glide: v })} format={(v) => (v < 0.002 ? 'off' : ms(v))} />}
        <button className={`btn small ${s.reverse ? 'on' : ''}`} onClick={() => set({ reverse: !s.reverse })}>Reverse</button>
        <span className="se-sep" />
        <button className="btn small" disabled={!buf || busy} title="Find the hits and put a chop on each – every key plays the next chop" onClick={() => void autoChop()}>{busy ? 'Listening…' : 'Auto-chop'}</button>
        {s.slices.length > 0 && (
          <>
            <button className={`btn small ${s.sliceMode ? 'on' : ''}`} title={`Keys from ${noteName(s.rootNote)} play chop 1, 2, 3 …`} onClick={() => set({ sliceMode: !s.sliceMode })}>{s.slices.length + 1} chops on keys</button>
            <button className="btn small ghost" onClick={() => set({ slices: [], sliceMode: false })}>Clear chops</button>
          </>
        )}
      </div>
    </div>
  );
}
