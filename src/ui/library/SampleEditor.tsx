// Sample Lab: edit a sample (cut, fade, normalize, reverse …), stretch it
// longer or shorter and change its pitch independently, chop it to pads or
// keys, make it sound better with one click (Magic Enhance, presets) and
// print effect chains into it. Everything is undoable; the original stays
// untouched until you save.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EffectInstance, EffectType, ParamValue } from '../../state/types';
import { assets, computePeaks } from '../../audio/assets';
import { engine } from '../../audio/engine';
import { InsertChain } from '../../audio/mixgraph';
import { renderWithEffects, reverseBuffer } from '../../audio/offlineFx';
import { labAnalyze, labProcess, type LabAnalysis, type StretchMode } from '../../audio/sampleLab';
import { applyEnhance, ENHANCE_PRESETS } from '../../audio/sampleLab/enhance';
import { rearrange, rng } from '../../audio/sampleLab/dsp';
import { toBuffer } from '../../audio/sampleLab';
import { detectPitch } from '../../audio/soundAnalysis';
import { makeEffect } from '../../state/defaults';
import { closeWindow, openWindow, setUI, toast, ui, type FloatingWindow } from '../../state/ui';
import { getProject, useProject } from '../../state/store';
import { addChannel, ensureTrackInsert } from '../../state/actions';
import { placeAudioClip } from '../../project/manager';
import { clamp, linToDb, rgba } from '../../state/utils';
import { noteName } from '../../midi/music';
import { theme } from '../../styles/themes';
import { Window } from '../components/Window';
import { Icon } from '../components/Icon';
import { Knob } from '../components/Knob';
import { Select } from '../components/Select';
import { useCanvas } from '../visualizers/Visualizers';
import { FxChainEditor, type ChainOps } from '../effects/FxChainEditor';
import { askText } from '../dialogs/askText';
import { addToLibrary, isLibrarySample, updateLibrarySample, useLibrary } from './libraryStore';
import { chopsToPads, chopsToSampler, cutPieces } from './chops';
import { FlipPanel } from './FlipPanel';
import './library.css';
import '../dialogs/dialogs.css';

type Tab = 'flip' | 'edit' | 'stretch' | 'chop' | 'enhance' | 'fx';
type ChopMode = 'hits' | 'equal' | 'beats' | 'manual';

function cloneBuffer(b: AudioBuffer, from = 0, to = b.length): AudioBuffer {
  const len = Math.max(1, to - from);
  const out = new AudioBuffer({ length: len, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(from, from + len), c);
  return out;
}

function concat(parts: AudioBuffer[]): AudioBuffer {
  const ch = Math.max(...parts.map((p) => p.numberOfChannels));
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new AudioBuffer({ length: Math.max(1, len), numberOfChannels: ch, sampleRate: parts[0].sampleRate });
  for (let c = 0; c < ch; c++) {
    const d = out.getChannelData(c);
    let o = 0;
    for (const p of parts) {
      d.set(p.getChannelData(Math.min(c, p.numberOfChannels - 1)), o);
      o += p.length;
    }
  }
  return out;
}

/** Applies `fn` to every sample in [s0, s1) of a copy of the buffer. */
function mapRange(b: AudioBuffer, s0: number, s1: number, fn: (v: number, i: number, n: number) => number): AudioBuffer {
  const out = cloneBuffer(b);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    const n = s1 - s0;
    for (let i = s0; i < s1; i++) d[i] = fn(d[i], i - s0, n);
  }
  return out;
}

/** Replaces [s0, s1) of `b` with `part` (which may be longer or shorter). */
function splice(b: AudioBuffer, s0: number, s1: number, part: AudioBuffer): AudioBuffer {
  return concat([...(s0 > 0 ? [cloneBuffer(b, 0, s0)] : []), part, ...(s1 < b.length ? [cloneBuffer(b, s1, b.length)] : [])]);
}

async function tapeSpeed(b: AudioBuffer, rate: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(b.numberOfChannels, Math.max(1, Math.ceil(b.length / rate)), b.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.playbackRate.value = rate;
  src.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

/** Cut points (samples) for the chop modes. */
function chopPoints(b: AudioBuffer, mode: ChopMode, a: LabAnalysis | null, equal: number, division: number, bpm: number, manual: number[]): number[] {
  if (mode === 'manual') return manual;
  if (mode === 'hits') return a?.onsets ?? [];
  if (mode === 'equal') return Array.from({ length: equal - 1 }, (_, i) => Math.round(((i + 1) * b.length) / equal));
  const step = (60 / bpm / (division / 4)) * b.sampleRate;
  const out: number[] = [];
  for (let p = step; p < b.length - step * 0.25; p += step) out.push(Math.round(p));
  return out;
}

const STRETCH_MODES: { value: StretchMode; label: string }[] = [
  { value: 'auto', label: 'Auto (listens first)' },
  { value: 'beats', label: 'Beats – tight drums' },
  { value: 'melodic', label: 'Melodic – vocals, keys, 808' },
  { value: 'ambient', label: 'Ambient – smooth pad' },
];

export function SampleEditorWindow({ w, assetId }: { w: FloatingWindow; assetId: string }) {
  const [buffer, setBuffer] = useState<AudioBuffer | null>(() => assets.get(assetId) ?? null);
  const [history, setHistory] = useState<AudioBuffer[]>([]);
  const [future, setFuture] = useState<AudioBuffer[]>([]);
  const [sel, setSel] = useState<[number, number] | null>(null); // seconds
  const [effects, setEffects] = useState<EffectInstance[]>([]);
  // loops and phrases open on Flip, short sounds on Edit
  const [tab, setTab] = useState<Tab>(() => ((assets.get(assetId)?.duration ?? 0) > 1.5 ? 'flip' : 'edit'));
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [analysis, setAnalysis] = useState<LabAnalysis | null>(null);
  const [bpmText, setBpmText] = useState('');
  const [bpmTyped, setBpmTyped] = useState(false);
  // stretch & pitch
  const [ratio, setRatio] = useState(1);
  const [semis, setSemis] = useState(0);
  const [keepLength, setKeepLength] = useState(true);
  const [mode, setMode] = useState<StretchMode>('auto');
  // chop
  const [chopMode, setChopMode] = useState<ChopMode>('hits');
  const [sens, setSens] = useState(0.5);
  const [equal, setEqual] = useState(8);
  const [division, setDivision] = useState(8);
  const [manual, setManual] = useState<number[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const projectBpm = useProject((s) => s.project.bpm);
  const own = useLibrary((s) => s.samples.some((x) => x.id === assetId));
  const name = useLibrary((s) => s.samples.find((x) => x.id === assetId)?.name) ?? assets.name(assetId);
  const libraryBpm = useLibrary((s) => s.samples.find((x) => x.id === assetId)?.bpm) ?? null;
  const play = useRef<{ src: AudioBufferSourceNode; start: number; offset: number; end: number; loop: boolean } | null>(null);
  const [looping, setLooping] = useState(false);
  const chain = useRef<InsertChain | null>(null);
  const drag = useRef<{ kind: 'sel'; from: number } | { kind: 'chop'; i: number } | { kind: 'stretch' } | null>(null);
  const [stretchDrag, setStretchDrag] = useState<number | null>(null);

  // a sound of My Sounds that is not in memory yet is loaded first; the window closes only if it is gone
  useEffect(() => {
    if (buffer) return;
    let alive = true;
    void assets.ensure(assetId).then((b) => { if (!alive) return; if (b) setBuffer(b); else closeWindow(w.id); });
    return () => { alive = false; };
  }, [buffer, w.id, assetId]);

  // live preview chain (hear the effects before applying them)
  useEffect(() => {
    if (!engine.initialized) return;
    const c = new InsertChain(engine.ctx);
    c.output.connect(engine.masterOut);
    chain.current = c;
    return () => {
      try { play.current?.src.stop(); } catch { /* ignore */ }
      c.dispose();
      chain.current = null;
    };
  }, []);
  useEffect(() => { chain.current?.apply(effects, { bpm: getProject().bpm }); }, [effects]);

  // hits and tempo, again whenever the sound changes
  useEffect(() => {
    if (!buffer) return;
    let alive = true;
    void labAnalyze(buffer, sens).then((a) => {
      if (!alive) return;
      setAnalysis(a);
      const fromName = useLibrary.getState().samples.find((x) => x.id === assetId)?.bpm;
      const bpm = fromName ?? a.bpm;
      setBpmText(bpm ? String(Math.round(bpm * 10) / 10) : '');
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [buffer, sens, assetId]);

  const root = useMemo(() => {
    if (!buffer || buffer.duration > 12) return null;
    const ch = buffer.getChannelData(0);
    return detectPitch(ch.subarray(0, Math.min(ch.length, buffer.sampleRate * 2)), buffer.sampleRate);
  }, [buffer]);

  const sampleBpm = Number(bpmText) > 30 && Number(bpmText) < 400 ? Number(bpmText) : null;
  const cuts = useMemo(
    () => (buffer ? chopPoints(buffer, chopMode, analysis, equal, division, sampleBpm ?? projectBpm, manual) : []),
    [buffer, chopMode, analysis, equal, division, sampleBpm, projectBpm, manual],
  );
  const showChops = tab === 'chop';

  // the waveform is drawn once into a picture; every frame only the overlays
  const waveImg = useRef<{ key: string; canvas: HTMLCanvasElement; buf: AudioBuffer } | null>(null);
  const peaks = useMemo(() => (buffer ? computePeaks(buffer, Math.max(16, Math.floor(buffer.length / 4000))) : null), [buffer]);

  const ref = useCanvas((ctx, cw, ch) => {
    const t = theme();
    ctx.fillStyle = '#07080a';
    ctx.fillRect(0, 0, cw, ch);
    if (!buffer || !peaks) return;
    // in the stretch tab the sound takes half the width – drag its end to make it longer
    const scale = tab === 'stretch' ? (stretchDrag ?? 1) * 0.5 : 1;
    const ww = Math.max(4, cw * scale);
    const key = `${cw}|${ch}|${ww}|${t.accent2}|${peaks.data.length}`;
    if (!waveImg.current || waveImg.current.key !== key || waveImg.current.buf !== buffer) {
      const c = document.createElement('canvas');
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.max(1, Math.round(ww * dpr));
      c.height = Math.max(1, Math.round(ch * dpr));
      const g = c.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = peaks.data.length / 2;
      const mid = ch / 2;
      g.fillStyle = t.accent2;
      for (let x = 0; x < ww; x++) {
        const i0 = Math.floor((x / ww) * n);
        const i1 = Math.max(i0 + 1, Math.floor(((x + 1) / ww) * n));
        let mn = 0;
        let mx = 0;
        for (let i = i0; i < i1; i++) { mn = Math.min(mn, peaks.data[i * 2]); mx = Math.max(mx, peaks.data[i * 2 + 1]); }
        g.fillRect(x, mid - mx * (mid - 4), 1, Math.max(1, (mx - mn) * (mid - 4)));
      }
      waveImg.current = { key, canvas: c, buf: buffer };
    }
    const X = (sec: number) => (sec / buffer.duration) * ww;
    if (sel && tab !== 'stretch') {
      ctx.fillStyle = rgba(t.accent, 0.18);
      ctx.fillRect(X(sel[0]), 0, X(sel[1]) - X(sel[0]), ch);
    }
    ctx.fillStyle = rgba(t.text, 0.08);
    ctx.fillRect(0, ch / 2, cw, 1);
    ctx.drawImage(waveImg.current.canvas, 0, 0, ww, ch);
    if (sel && tab !== 'stretch') {
      ctx.fillStyle = t.accent;
      ctx.fillRect(X(sel[0]), 0, 1, ch);
      ctx.fillRect(X(sel[1]), 0, 1, ch);
    }
    // chops
    if (showChops) {
      ctx.font = '700 9px Inter, sans-serif';
      const pts = [0, ...cuts];
      pts.forEach((p, i) => {
        const x = X(p / buffer.sampleRate);
        ctx.fillStyle = i === 0 ? rgba('#ffd166', 0.5) : '#ffd166';
        ctx.fillRect(Math.round(x), 0, 1.5, ch);
        ctx.fillRect(Math.round(x), 0, 14, 11);
        ctx.fillStyle = '#111';
        ctx.fillText(String(i + 1), Math.round(x) + 2, 9);
      });
    }
    // stretch handle
    if (tab === 'stretch') {
      const x = ww;
      ctx.fillStyle = rgba(t.accent, 0.15);
      ctx.fillRect(x, 0, cw - x, ch);
      ctx.fillStyle = t.accent;
      ctx.fillRect(x - 2, 0, 4, ch);
      ctx.beginPath();
      ctx.arc(x, ch / 2, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#111';
      ctx.font = '700 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⇔', x, ch / 2 + 4);
      ctx.textAlign = 'left';
      const r = stretchDrag ?? 1;
      ctx.fillStyle = t.text;
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText(stretchDrag ? `×${r.toFixed(2)} → ${(buffer.duration * r).toFixed(2)} s` : 'drag ⇔ to make it longer or shorter', Math.min(cw - 180, x + 14), 16);
    }
    // playhead
    const pl = play.current;
    if (pl && engine.initialized) {
      let pos = pl.offset + (engine.ctx.currentTime - pl.start);
      if (pl.loop && pl.end > pl.offset) pos = pl.offset + ((pos - pl.offset) % (pl.end - pl.offset));
      if (pos <= buffer.duration) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(X(pos), 0, 1.5, ch);
      }
    }
    ctx.fillStyle = t.dim;
    ctx.font = '10px Inter, sans-serif';
    if (tab !== 'stretch') ctx.fillText(`${buffer.duration.toFixed(3)} s · ${buffer.numberOfChannels === 1 ? 'mono' : 'stereo'} · ${buffer.sampleRate} Hz`, 6, ch - 6);
    if (sel && tab !== 'stretch') ctx.fillText(`selection ${sel[0].toFixed(3)} – ${sel[1].toFixed(3)} s (${(sel[1] - sel[0]).toFixed(3)} s)`, 200, ch - 6);
  });

  if (!buffer) return null;
  const sr = buffer.sampleRate;
  const range = (): [number, number] => (sel ? [Math.floor(sel[0] * sr), Math.ceil(sel[1] * sr)] : [0, buffer.length]);

  const commit = (b: AudioBuffer, keepSel = false) => {
    setHistory((h) => [...h.slice(-29), buffer]);
    setFuture([]);
    setBuffer(b);
    setDirty(true);
    if (!keepSel) setSel(null);
    setManual([]);
  };
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [buffer, ...f].slice(0, 30));
    setBuffer(prev);
    setSel(null);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setFuture((f) => f.slice(1));
    setHistory((h) => [...h, buffer]);
    setBuffer(next);
    setSel(null);
  };

  const stop = () => {
    try { play.current?.src.stop(); } catch { /* ignore */ }
    play.current = null;
  };
  const playPart = (s0: number, s1: number, src = buffer, loop = looping) => {
    if (!engine.initialized || !chain.current) return;
    void engine.resume();
    stop();
    const node = engine.ctx.createBufferSource();
    node.buffer = src;
    node.connect(chain.current.input);
    const start = engine.ctx.currentTime + 0.02;
    if (loop) {
      node.loop = true;
      node.loopStart = s0;
      node.loopEnd = s1;
      node.start(start, s0);
    } else {
      node.start(start, s0, Math.max(0.01, s1 - s0));
    }
    node.onended = () => { if (play.current?.src === node) play.current = null; };
    play.current = { src: node, start, offset: s0, end: s1, loop };
  };
  const preview = () => {
    const [s0, s1] = sel ?? [0, buffer.duration];
    playPart(s0, s1);
  };

  /** Runs a step that may take a moment, with a progress bar. */
  const work = async (label: string, fn: (progress: (p: number) => void) => Promise<AudioBuffer | null>, keepSel = false) => {
    if (busy) return;
    stop();
    setBusy({ label, p: 0 });
    try {
      const out = await fn((p) => setBusy({ label, p }));
      if (out) commit(out, keepSel);
    } catch (err) {
      toast(`${label} failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  /** The selection (or the whole sound) through `fn`, put back in place. */
  const onPart = (label: string, fn: (part: AudioBuffer, progress: (p: number) => void) => Promise<AudioBuffer>) => work(label, async (progress) => {
    const [s0, s1] = range();
    const part = cloneBuffer(buffer, s0, s1);
    const out = await fn(part, progress);
    return sel ? splice(buffer, s0, s1, out) : out;
  });

  const secAt = (e: React.PointerEvent | React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return clamp(((e.clientX - r.left) / r.width) * buffer.duration, 0, buffer.duration);
  };
  const nearChop = (e: React.PointerEvent | React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - r.left;
    let best = -1;
    let d = 7;
    cuts.forEach((c, i) => {
      const dd = Math.abs((c / buffer.length) * r.width - x);
      if (dd < d) { d = dd; best = i; }
    });
    return best;
  };

  const ops: ChainOps = {
    add: (type: EffectType) => setEffects((l) => [...l, makeEffect(type)]),
    remove: (id) => setEffects((l) => l.filter((e) => e.id !== id)),
    move: (id, dir) => setEffects((l) => {
      const i = l.findIndex((e) => e.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= l.length) return l;
      const c = [...l];
      const [x] = c.splice(i, 1);
      c.splice(j, 0, x);
      return c;
    }),
    bypass: (id) => setEffects((l) => l.map((e) => (e.id === id ? { ...e, bypass: !e.bypass } : e))),
    param: (id, k, v: ParamValue) => setEffects((l) => l.map((e) => (e.id === id ? { ...e, params: { ...e.params, [k]: v } } : e))),
    setParams: (id, params) => setEffects((l) => l.map((e) => (e.id === id ? { ...e, params: { ...e.params, ...params } } : e))),
    clear: () => setEffects([]),
    applyChain: (list, m) => setEffects((l) => [...(m === 'replace' ? [] : l), ...list.map(([type, params]) => makeEffect(type, params))]),
  };

  const applyEffects = () => onPart('Effects', async (part) => {
    const wet = await renderWithEffects(part, effects, { bpm: getProject().bpm });
    setEffects([]);
    return wet;
  });

  const save = async (asNew: boolean): Promise<string | null> => {
    stop();
    if (!asNew && own) {
      await updateLibrarySample(assetId, buffer);
      setDirty(false);
      toast(`Saved “${name}”`, 'ok');
      return assetId;
    }
    const n = await askText('Save sample as', `${name}${own ? ' copy' : ''}`);
    if (!n) return null;
    const id = await addToLibrary(buffer, n);
    setDirty(false);
    toast(`Saved “${n}” to My Sounds`, 'ok');
    closeWindow(w.id);
    openWindow({ kind: 'sampleEditor', assetId: id });
    return id;
  };
  /** The sound as it is now, saved if needed (edits become a new sound in My Sounds). */
  const current = async (): Promise<string | null> => {
    if (!dirty) return assetId;
    const id = await addToLibrary(buffer, `${name} (edit)`);
    toast(`Saved the edited sound as “${name} (edit)” in My Sounds`, 'ok');
    setDirty(false);
    return id;
  };

  const sButton = (label: string, title: string, fn: () => void | Promise<void>, disabled = false) => (
    <button className="btn small" title={title} disabled={!!busy || disabled} onClick={() => void fn()}>{label}</button>
  );

  const [s0, s1] = range();
  const peakDb = (() => {
    let pk = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = s0; i < s1; i += 4) pk = Math.max(pk, Math.abs(d[i]));
    }
    return linToDb(pk);
  })();
  const beatsLong = (buffer.duration * projectBpm) / 60;
  const lengthRatio = keepLength ? ratio : 1;

  const tabs: [Tab, string, string][] = [
    ['flip', 'wand', 'Flip ✨'],
    ['edit', 'scissors', 'Edit'],
    ['stretch', 'wave', 'Stretch & Pitch'],
    ['chop', 'drums', 'Chop'],
    ['enhance', 'sparkle', 'Enhance'],
    ['fx', 'fx', 'Effects'],
  ];

  return (
    <Window w={w} width={820} color="#9be15d" title={<><Icon name="sparkle" size={12} /> <b>{name}</b> <span className="crumb">· Sample Lab{dirty ? ' · edited' : ''}{own ? '' : ' · built-in (saved as a copy)'}</span></>}>
      <div className="se-body">
        <div className="lab-info">
          <span><b>{buffer.duration.toFixed(2)} s</b> · {beatsLong.toFixed(1)} beats at {projectBpm} BPM</span>
          <span>Peak <b>{isFinite(peakDb) ? peakDb.toFixed(1) : '-∞'} dB</b></span>
          {root !== null && <span>Key note <b>{noteName(root)}</b></span>}
          <label className="lab-bpm" title="Detected tempo of the sample – you can type the right one">
            Tempo <input className="input" value={bpmText} placeholder="?" onChange={(e) => { setBpmTyped(true); setBpmText(e.target.value.replace(/[^0-9.]/g, '').slice(0, 6)); }} onKeyDown={(e) => e.stopPropagation()} /> BPM
            {analysis && analysis.bpm && analysis.confidence < 0.25 && <span className="dim"> (unsure)</span>}
          </label>
        </div>
        <canvas
          ref={ref}
          className={`se-wave lab-wave tab-${tab}`}
          onPointerDown={(e) => {
            if (e.button !== 0 || busy) return;
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            if (tab === 'stretch') {
              drag.current = { kind: 'stretch' };
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setStretchDrag(clamp(((e.clientX - r.left) / r.width) * 2, 0.25, 2));
              return;
            }
            if (tab === 'chop') {
              const i = nearChop(e);
              if (i >= 0) {
                if (chopMode !== 'manual') { setManual(cuts); setChopMode('manual'); }
                drag.current = { kind: 'chop', i };
                return;
              }
            }
            const t = secAt(e);
            drag.current = { kind: 'sel', from: t };
            setSel(null);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) {
              if (tab === 'chop') (e.currentTarget as HTMLElement).style.cursor = nearChop(e) >= 0 ? 'ew-resize' : 'pointer';
              else (e.currentTarget as HTMLElement).style.cursor = tab === 'stretch' ? 'ew-resize' : 'text';
              return;
            }
            if (d.kind === 'stretch') {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setStretchDrag(clamp(((e.clientX - r.left) / r.width) * 2, 0.25, 2));
            } else if (d.kind === 'chop') {
              const p = Math.round(secAt(e) * sr);
              setManual((m) => {
                const list = m.length ? m.slice() : cuts.slice();
                const lo = d.i > 0 ? list[d.i - 1] + 64 : 64;
                const hi = d.i < list.length - 1 ? list[d.i + 1] - 64 : buffer.length - 64;
                list[d.i] = clamp(p, lo, hi);
                return list;
              });
            } else {
              const t = secAt(e);
              const a = Math.min(d.from, t);
              const b = Math.max(d.from, t);
              setSel(b - a > 0.002 ? [a, b] : null);
            }
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (d?.kind === 'stretch') {
              const r = stretchDrag ?? 1;
              setStretchDrag(null);
              if (Math.abs(r - 1) > 0.01) {
                setRatio(Math.round(r * 100) / 100);
                void work(`Stretching ×${r.toFixed(2)}`, (p) => labProcess(buffer, { kind: 'stretch', ratio: r, mode }, p));
              }
              return;
            }
            // click on a chop: listen to it
            if (tab === 'chop' && d?.kind === 'sel' && !sel) {
              const t = secAt(e) * sr;
              const pts = [0, ...cuts, buffer.length];
              const i = pts.findIndex((p, k) => t >= p && t < pts[k + 1]);
              if (i >= 0) playPart(pts[i] / sr, pts[i + 1] / sr, buffer, false);
            }
          }}
          onDoubleClick={(e) => {
            if (tab === 'chop') {
              const i = nearChop(e);
              const list = chopMode === 'manual' ? manual : cuts;
              setChopMode('manual');
              if (i >= 0) setManual(list.filter((_, k) => k !== i));
              else setManual([...list, Math.round(secAt(e) * sr)].sort((a, b) => a - b));
              return;
            }
            setSel(null);
          }}
        />
        <div className="se-toolbar">
          <button className="btn small" onClick={preview} title="Play the selection (or everything) through the effects below"><Icon name="play" size={10} /> Play</button>
          <button className="btn small" onClick={stop}><Icon name="stop" size={10} /> Stop</button>
          <button className={`btn small ${looping ? 'on' : ''}`} onClick={() => setLooping(!looping)} title="Play in a loop"><Icon name="loop" size={10} /> Loop</button>
          <span className="se-sep" />
          <button className="btn small" disabled={!history.length || !!busy} onClick={undo} title="Undo"><Icon name="undo" size={10} /> Undo</button>
          <button className="btn small" disabled={!future.length || !!busy} onClick={redo} title="Redo"><Icon name="redo" size={10} /> Redo</button>
          <button className="btn small" disabled={!history.length || !!busy} title="Hear the sound before the last change, then the current one" onClick={() => {
            const prev = history[history.length - 1];
            if (!prev) return;
            playPart(0, Math.min(prev.duration, 8), prev, false);
            setTimeout(() => playPart(0, Math.min(buffer.duration, 8), buffer, false), Math.min(prev.duration, 8) * 1000 + 300);
          }}>A/B</button>
          <span className="spacer" />
          {busy && (
            <div className="lab-busy">
              <span>{busy.label}…</span>
              <div className="exp-bar"><div style={{ width: `${Math.round(busy.p * 100)}%` }} /></div>
            </div>
          )}
        </div>

        <div className="dlg-tabs lab-tabs" role="tablist">
          {tabs.map(([id, icon, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => { setTab(id); setStretchDrag(null); }}>
              <Icon name={icon} size={12} /> {label}
            </button>
          ))}
        </div>

        {tab === 'flip' && <FlipPanel buffer={buffer} name={name} nameBpm={libraryBpm ?? (bpmTyped ? sampleBpm : null)} busy={!!busy} setBusy={setBusy} />}

        {tab === 'edit' && (
          <div className="lab-panel">
            <div className="se-toolbar">
              {sButton('Trim to selection', 'Keep only the selected part', () => commit(cloneBuffer(buffer, s0, s1)), !sel)}
              {sButton('Cut', 'Delete the selected part', () => commit(concat([cloneBuffer(buffer, 0, Math.max(1, s0)), cloneBuffer(buffer, s1, buffer.length)])), !sel)}
              {sButton('Silence', 'Make the selection silent', () => commit(mapRange(buffer, s0, s1, () => 0), true), !sel)}
              {sButton('Fade in', 'Fade in over the selection (or whole sample)', () => commit(mapRange(buffer, s0, s1, (v, i, n) => v * (i / n)), true))}
              {sButton('Fade out', 'Fade out over the selection (or whole sample)', () => commit(mapRange(buffer, s0, s1, (v, i, n) => v * (1 - i / n)), true))}
              {sButton('Normalize', 'Make the loudest point 0 dB', () => {
                const g = Math.pow(10, -peakDb / 20) * 0.98;
                if (isFinite(g)) commit(mapRange(buffer, s0, s1, (v) => v * g), true);
              })}
              {sButton('+3 dB', 'Louder', () => commit(mapRange(buffer, s0, s1, (v) => v * 1.4125), true))}
              {sButton('−3 dB', 'Quieter', () => commit(mapRange(buffer, s0, s1, (v) => v / 1.4125), true))}
              {sButton('Reverse', 'Play backwards', () => commit(sel ? splice(buffer, s0, s1, reverseBuffer(cloneBuffer(buffer, s0, s1))) : reverseBuffer(buffer)))}
            </div>
            <div className="se-toolbar">
              {sButton('Double', 'Play it twice in a row (longer loop)', () => commit(concat([cloneBuffer(buffer, s0, s1), cloneBuffer(buffer, s0, s1)])))}
              {sButton('Seamless loop', 'Crossfades the end into the start so the loop repeats without a click', () => work('Seamless loop', (p) => labProcess(cloneBuffer(buffer, s0, s1), { kind: 'loop' }, p)))}
              {sButton('Remove rumble / DC', 'Removes a DC offset and sub-sonic rumble', () => work('Clean', (p) => labProcess(buffer, { kind: 'dc' }, p)))}
              {sButton('Tape speed −1 st', 'Slower and deeper like a tape', () => onPart('Tape speed', (part) => tapeSpeed(part, Math.pow(2, -1 / 12))))}
              {sButton('Tape speed +1 st', 'Faster and higher like a tape', () => onPart('Tape speed', (part) => tapeSpeed(part, Math.pow(2, 1 / 12))))}
            </div>
            <p className="set-hint">Drag over the waveform to select a part – the buttons then only change the selection.</p>
          </div>
        )}

        {tab === 'stretch' && (
          <div className="lab-panel">
            <div className="lab-row">
              <Knob value={ratio} min={0.25} max={8} log defaultValue={1} size={46} label="Length" format={(v) => `×${v.toFixed(2)} (${(buffer.duration * v).toFixed(2)} s)`} onChange={(v) => setRatio(Math.round(v * 100) / 100)} />
              <Knob value={semis} min={-24} max={24} step={1} defaultValue={0} size={46} bipolar label="Pitch" format={(v) => `${v > 0 ? '+' : ''}${Math.round(v)} st`} onChange={(v) => setSemis(Math.round(v))} />
              <div className="lab-col">
                <span className="label">How it sounds best</span>
                <Select className="input" value={mode} onChange={(e) => setMode(e.target.value as StretchMode)}>
                  {STRETCH_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </Select>
                <label className="dlg-check" title="Off: pitch changes the speed too, like a tape or record">
                  <input type="checkbox" checked={keepLength} onChange={(e) => setKeepLength(e.target.checked)} /> Pitch keeps the length
                </label>
              </div>
              <div className="lab-col">
                <span className="label">Quick</span>
                <div className="se-toolbar">
                  {[0.5, 0.75, 1.5, 2, 4].map((r) => <button key={r} className={`btn small ${ratio === r ? 'on' : ''}`} onClick={() => setRatio(r)}>×{r}</button>)}
                </div>
                <div className="se-toolbar">
                  {[1, 2, 4, 8].map((bars) => {
                    const r = (bars * 4 * 60) / projectBpm / buffer.duration;
                    return <button key={bars} className="btn small" title={`Make it exactly ${bars} bar${bars > 1 ? 's' : ''} long at ${projectBpm} BPM`} disabled={r < 0.2 || r > 8} onClick={() => setRatio(Math.round(r * 1000) / 1000)}>{bars} bar{bars > 1 ? 's' : ''}</button>;
                  })}
                </div>
              </div>
            </div>
            <div className="se-toolbar">
              <button
                className="btn primary"
                disabled={!!busy || (Math.abs(ratio - 1) < 0.001 && semis === 0)}
                onClick={() => {
                  if (!keepLength && semis) {
                    void onPart(`Tape pitch ${semis > 0 ? '+' : ''}${semis} st`, (part) => tapeSpeed(part, Math.pow(2, semis / 12)));
                  } else if (semis) {
                    void onPart(`Pitch ${semis > 0 ? '+' : ''}${semis} st${Math.abs(lengthRatio - 1) > 0.001 ? ` · ×${lengthRatio}` : ''}`, (part, p) => labProcess(part, { kind: 'pitch', semis, ratio: lengthRatio, mode }, p));
                  } else {
                    void onPart(`Stretching ×${ratio}`, (part, p) => labProcess(part, { kind: 'stretch', ratio, mode }, p));
                  }
                  setSemis(0);
                  setRatio(1);
                }}
              >Apply{sel ? ' to selection' : ''}</button>
              <button
                className="btn"
                disabled={!!busy || !sampleBpm || Math.abs((sampleBpm ?? projectBpm) - projectBpm) < 0.05}
                title="Stretches the sample so it plays in the tempo of your song (pitch stays)"
                onClick={() => {
                  if (!sampleBpm) return;
                  const r = sampleBpm / projectBpm;
                  void work(`Sync ${sampleBpm} → ${projectBpm} BPM`, (p) => labProcess(buffer, { kind: 'stretch', ratio: r, mode }, p)).then(() => setBpmText(String(projectBpm)));
                }}
              ><Icon name="bolt" size={11} /> Sync to song tempo{sampleBpm ? ` (${sampleBpm} → ${projectBpm} BPM)` : ''}</button>
            </div>
            <p className="set-hint">Drag the ⇔ handle at the end of the waveform to make the sound longer or shorter right away. Pitch moves notes up or down without changing the speed. “Ambient” turns sounds into smooth endless pads (try ×4 to ×8).</p>
          </div>
        )}

        {tab === 'chop' && (
          <div className="lab-panel">
            <div className="lab-row">
              <div className="lab-col">
                <span className="label">Chop by</span>
                <div className="se-toolbar">
                  {([['hits', 'Hits'], ['equal', 'Equal parts'], ['beats', 'Beat grid'], ['manual', 'By hand']] as const).map(([m, l]) => (
                    <button key={m} className={`btn small ${chopMode === m ? 'on' : ''}`} onClick={() => { if (m === 'manual' && chopMode !== 'manual') setManual(cuts); setChopMode(m); }}>{l}</button>
                  ))}
                </div>
              </div>
              {chopMode === 'hits' && <Knob value={sens} min={0} max={1} defaultValue={0.5} size={40} label="Sensitivity" format={(v) => `${Math.round(v * 100)}%`} onChange={setSens} />}
              {chopMode === 'equal' && (
                <div className="lab-col"><span className="label">Parts</span>
                  <div className="se-toolbar">{[2, 4, 8, 16, 32].map((n) => <button key={n} className={`btn small ${equal === n ? 'on' : ''}`} onClick={() => setEqual(n)}>{n}</button>)}</div>
                </div>
              )}
              {chopMode === 'beats' && (
                <div className="lab-col"><span className="label">Every (at {sampleBpm ?? projectBpm} BPM)</span>
                  <div className="se-toolbar">{[[4, '1/4'], [8, '1/8'], [16, '1/16']].map(([n, l]) => <button key={n} className={`btn small ${division === n ? 'on' : ''}`} onClick={() => setDivision(n as number)}>{l}</button>)}</div>
                </div>
              )}
              <span className="label lab-count">{cuts.length + 1} chops</span>
            </div>
            <div className="se-toolbar">
              <button className="btn primary" disabled={!!busy} title="Every chop on its own drum pad, with a pattern that plays the original groove – then rearrange the steps" onClick={() => {
                const r = chopsToPads(buffer, cuts, name, sampleBpm ?? projectBpm);
                toast(`${r.channels.length} pads + pattern made – rearrange the chops in the Drum Machine`, 'ok', true);
              }}><Icon name="drums" size={11} /> Chops → drum pads</button>
              <button className="btn" disabled={!!busy} title="One sampler: C3 plays chop 1, C#3 chop 2 … (like an MPC / Slicex)" onClick={() => {
                chopsToSampler(buffer, cuts, name, sampleBpm ?? projectBpm);
                toast(`Chops on the keys from C3 – play or draw them in the Piano Roll`, 'ok', true);
              }}><Icon name="piano" size={11} /> Chops → keys</button>
              <button className="btn" disabled={!!busy || cuts.length < 2} title="Plays the chops in a new random order – instant flip" onClick={() => {
                const r = rng(Math.floor(Math.random() * 1e9));
                const order = Array.from({ length: cuts.length + 1 }, (_, i) => i);
                for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
                const chs = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
                commit(toBuffer(rearrange(chs, cuts, order), sr));
                toast('Chops shuffled – Undo brings the original back', 'info');
              }}>🎲 Shuffle chops</button>
              <button className="btn" disabled={!!busy} title="Every chop as its own sound in My Sounds" onClick={async () => {
                const pieces = cutPieces(buffer, cuts).slice(0, 64);
                setBusy({ label: 'Saving chops', p: 0 });
                try {
                  for (let i = 0; i < pieces.length; i++) {
                    await addToLibrary(pieces[i], `${name} chop ${i + 1}`);
                    setBusy({ label: 'Saving chops', p: (i + 1) / pieces.length });
                  }
                  toast(`${pieces.length} chops saved to My Sounds`, 'ok');
                } finally {
                  setBusy(null);
                }
              }}><Icon name="save" size={11} /> Chops → My Sounds</button>
            </div>
            <p className="set-hint">Click a chop to hear it. Drag a yellow line to move it, double-click to add or remove one.</p>
          </div>
        )}

        {tab === 'enhance' && (
          <div className="lab-panel">
            <div className="lab-presets">
              {ENHANCE_PRESETS.map((p) => (
                <button key={p.id} className={`lab-preset ${p.id === 'magic' ? 'magic' : ''}`} disabled={!!busy} title={p.text} onClick={() => void onPart(p.name, async (part, progress) => {
                  const r = await applyEnhance(part, p.id, getProject().bpm, progress);
                  setNotes(r.notes);
                  return r.buffer;
                })}>
                  <span className="lab-preset-icon">{p.icon}</span>
                  <span className="lab-preset-main"><b>{p.name}</b><span>{p.text}</span></span>
                </button>
              ))}
            </div>
            {notes.length > 0 && <p className="set-hint lab-notes"><b>Done:</b> {notes.join(' · ')}. Not happy? <b>Undo</b> – or compare with <b>A/B</b>.</p>}
          </div>
        )}

        {tab === 'fx' && (
          <div className="se-fx">
            <FxChainEditor ops={ops} effects={effects} title="Effects (preview with Play, then apply)" />
            <div className="se-fx-actions">
              <button className="btn primary" disabled={!effects.length || !!busy} onClick={() => void applyEffects()}>{busy ? 'Working…' : sel ? 'Apply effects to selection' : 'Apply effects to sample'}</button>
            </div>
          </div>
        )}

        <div className="se-toolbar lab-footer">
          <span className="spacer" />
          <button className="btn small" disabled={!!busy} title="Put the sound on the selected playlist row at the playhead" onClick={async () => {
            const id = await current();
            if (!id) return;
            const p = getProject();
            const trackId = ui().selectedTrackId ?? p.tracks[0].id;
            ensureTrackInsert(trackId);
            placeAudioClip(id, trackId, Math.round(engine.transport?.getTick() ?? 0));
            toast('Added to the playlist', 'ok');
          }}><Icon name="playlist" size={10} /> To playlist</button>
          <button className="btn small" disabled={!!busy} title="A new sampler channel with this sound" onClick={async () => {
            const id = await current();
            if (!id) return;
            setUI({ selectedChannelId: addChannel('sampler', { assetId: id, name, rootNote: root ?? 60 }) });
            toast('Sampler channel added', 'ok');
          }}><Icon name="sample" size={10} /> To sampler</button>
          {own && <button className="btn small primary" disabled={!dirty || !!busy} onClick={() => void save(false)}><Icon name="save" size={10} /> Save</button>}
          <button className="btn small" disabled={!!busy} onClick={() => void save(true)}>Save as new…</button>
        </div>
        {!isLibrarySample(assetId) && <p className="set-hint">This is a built-in sound – your changes are saved as a new sound in “My Sounds”.</p>}
      </div>
    </Window>
  );
}
