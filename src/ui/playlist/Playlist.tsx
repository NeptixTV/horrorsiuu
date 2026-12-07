import { useCallback, useEffect, useRef, useState, type DragEvent, type PointerEvent as RPE } from 'react';
import { confirmDelete, patternHasContent } from '../commands';
import { getProject, beginGesture, endGesture, update, useProject } from '../../state/store';
import { openWindow, setUI, ui, useUI, type PlaylistTool } from '../../state/ui';
import type { Clip, Project } from '../../state/types';
import { PPQ, TICKS_PER_STEP } from '../../state/types';
import { clamp, formatBBS, secondsToTicks, snapTicks, ticksPerBar, uid } from '../../state/utils';
import {
  addPattern, addTrack, clonePattern, deleteClips, duplicateClips, removePattern, removeTrack, setLoop, sliceClip, updateClips, updatePattern, updateTrack,
} from '../../state/actions';
import { patternLength, songLength } from '../../audio/sequencer';
import { engine } from '../../audio/engine';
import { assets } from '../../audio/assets';
import { theme, themeVersion } from '../../styles/themes';
import { onFrame } from '../components/frameLoop';
import { Icon } from '../components/Icon';
import { showMenu, type MenuItem } from '../components/ContextMenu';
import { EXTEND_LABELS, runBeatExtend } from './beatExtend';
import { colorMenu } from '../components/ColorPicker';
import { readDragPayload } from '../browser/Browser';
import { decodeAudioFile, placeAudioClip, protectedAssets, registerAsset } from '../../project/manager';
import { addChannel } from '../../state/actions';
import { drawClips, drawGrid, drawLoop, drawRuler, fadeGeometry, FADE_R, hasFadeHandles, markerAt, RULER_H, type View } from './draw';
import { addMarker, duplicateTrack, insertTrack, moveTrack, removeMarker, updateMarker } from '../../state/actions';
import { registerKeyOverride } from '../shortcuts';
import { exportPatternMidi, importMidiFile } from '../../midi/midiProject';
import { openClipSettings, openTrackSettings } from '../settings/SettingsWindows';
import { FX_CATEGORIES, FX_CHAINS } from '../../audio/effects/fxPresets';
import { ensureTrackInsert, fxApplyChain, toggleTrackSolo, updateClip } from '../../state/actions';
import { saveClipToLibrary } from '../library/libraryStore';
import { toast } from '../../state/ui';
import { rgba } from '../../state/utils';
import './playlist.css';
import { askText } from '../dialogs/askText';
import { Select } from '../components/Select';

type Drag =
  | { kind: 'move'; startTick: number; startTrack: number; anchorId: string; orig: Map<string, { start: number; track: number }>; moved: boolean }
  | { kind: 'resize'; id: string; origStart: number; origLen: number; maxLen: number; pressTick: number; moved: boolean }
  | { kind: 'trim'; id: string; origStart: number; origLen: number; origOffset: number; audio: boolean; speed: number; pressTick: number; moved: boolean }
  | { kind: 'fade'; id: string; side: 'in' | 'out'; moved: boolean }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; add: boolean }
  | { kind: 'seek' }
  | { kind: 'loop'; anchor: number };

const SNAPS: { label: string; value: number }[] = [
  { label: 'None', value: 1 },
  { label: '1/16 (Step)', value: TICKS_PER_STEP },
  { label: '1/8', value: PPQ / 2 },
  { label: '1/4 (Beat)', value: PPQ },
  { label: '1/2 Bar', value: PPQ * 2 },
  { label: 'Bar', value: PPQ * 4 },
];

function trackIndexOf(project: Project, trackId: string) {
  return project.tracks.findIndex((t) => t.id === trackId);
}

let clipClipboard: Clip[] | null = null;

export function Playlist() {
  const vpRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const rulerRef = useRef<HTMLCanvasElement>(null);
  const headersRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const rulerHeadRef = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ w: 0, h: 0, scrollX: 0, scrollY: 0, pxPerTick: 22 / PPQ, trackH: 44 });
  const dirty = useRef(true);
  const drag = useRef<Drag | null>(null);
  const hoverCursor = useRef('default');
  const hover = useRef<{ clipId: string; tick: number } | null>(null);
  const [dropHint, setDropHint] = useState(false);

  const tracks = useProject((s) => s.project.tracks);
  const patterns = useProject((s) => s.project.patterns);
  const songLen = useProject((s) => songLength(s.project));
  const zoom = useUI((s) => s.playlistZoom);
  const trackH = useUI((s) => s.trackHeight);
  const tool = useUI((s) => s.playlistTool);
  const snap = useUI((s) => s.playlistSnap);
  const snapMode = useUI((s) => s.snapMode);
  const selectedPatternId = useUI((s) => s.selectedPatternId);
  const selectedTrackId = useUI((s) => s.selectedTrackId);
  const follow = useUI((s) => s.followPlayhead);
  const mode = useUI((s) => s.mode);
  const recording = useUI((s) => s.recording);

  view.current.pxPerTick = zoom / PPQ;
  view.current.trackH = trackH;

  const totalW = (songLen + ticksPerBar([4, 4]) * 32) * (zoom / PPQ);
  const totalH = tracks.length * trackH + 80;

  // mark dirty on any relevant change
  useEffect(() => {
    const unsubP = useProject.subscribe((s, prev) => {
      if (s.project !== prev.project) dirty.current = true;
    });
    const unsubU = useUI.subscribe((s, prev) => {
      if (s.selectedClipIds !== prev.selectedClipIds || s.playlistZoom !== prev.playlistZoom || s.trackHeight !== prev.trackHeight || s.theme !== prev.theme || s.accent !== prev.accent || s.custom !== prev.custom) dirty.current = true;
    });
    const unsubA = assets.subscribe(() => { dirty.current = true; });
    return () => { unsubP(); unsubU(); unsubA(); };
  }, []);
  useEffect(() => { dirty.current = true; }, [zoom, trackH, tracks]);

  // canvas sizing
  useEffect(() => {
    const vp = vpRef.current!;
    const resize = () => {
      const w = vp.clientWidth;
      const h = vp.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      for (const cv of [gridRef.current!, overlayRef.current!]) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
        cv.style.width = `${w}px`;
        cv.style.height = `${h}px`;
      }
      const r = rulerRef.current!;
      r.width = Math.round(w * dpr);
      r.height = Math.round(RULER_H * dpr);
      r.style.width = `${w}px`;
      view.current.w = w;
      view.current.h = h;
      dirty.current = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(vp);
    return () => ro.disconnect();
  }, []);

  // render loop
  // Only what changed is drawn: the grid and the ruler when the project or the
  // view changes, the overlay for recording / slicing / selecting, and the
  // playhead is an element that only moves (no repaint while the song plays).
  useEffect(() => {
    let lastTheme = -1;
    let rulerKey = '';
    let rulerProject: unknown = null;
    let overlayKey = '';
    let headX = NaN;
    let headCol = '';
    return onFrame(() => {
      const v = view.current;
      const project = getProject();
      const t = theme();
      const dpr = window.devicePixelRatio || 1;
      if (themeVersion() !== lastTheme) {
        lastTheme = themeVersion();
        dirty.current = true;
        rulerKey = '';
      }
      if (dirty.current && gridRef.current && rulerRef.current) {
        dirty.current = false;
        const g = gridRef.current.getContext('2d')!;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawGrid(g, v, project, t);
        drawLoop(g, v, project, t);
        drawClips(g, v, project, new Set(ui().selectedClipIds), t);
        if (headersRef.current) headersRef.current.style.transform = `translateY(${-v.scrollY}px)`;
      }
      const o = overlayRef.current?.getContext('2d');
      const r = rulerRef.current?.getContext('2d');
      if (!o || !r) return;
      const rk = `${v.scrollX}|${v.w}|${v.pxPerTick}|${dpr}`;
      if (rk !== rulerKey || project !== rulerProject) {
        rulerKey = rk;
        rulerProject = project;
        r.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawRuler(r, v.w, RULER_H, v.scrollX, v.pxPerTick, project, t);
      }

      // playhead
      const tr = engine.transport;
      let x = NaN;
      if (tr && (tr.mode === 'song' || !tr.playing)) {
        const tick = tr.getTick();
        x = tick * v.pxPerTick - v.scrollX;
        if (tr.playing && ui().followPlayhead && tr.mode === 'song' && vpRef.current) {
          if (x > v.w * 0.92 || x < 0) {
            vpRef.current.scrollLeft = Math.max(0, tick * v.pxPerTick - v.w * 0.08);
            x = tick * v.pxPerTick - vpRef.current.scrollLeft;
          }
        }
        if (x < -6 || x > v.w + 6) x = NaN;
      }
      const hx = Math.round(x * 2) / 2;
      if (hx !== headX && !(Number.isNaN(hx) && Number.isNaN(headX))) {
        headX = hx;
        for (const el of [playheadRef.current, rulerHeadRef.current]) {
          if (!el) continue;
          if (Number.isNaN(hx)) el.style.display = 'none';
          else {
            el.style.display = '';
            el.style.transform = `translate3d(${hx}px,0,0)`;
          }
        }
      }
      const col = engine.recording ? t.rec : t.accent2;
      if (col !== headCol) {
        headCol = col;
        playheadRef.current?.style.setProperty('--ph', col);
        rulerHeadRef.current?.style.setProperty('--ph', col);
      }

      const rec = engine.recording;
      const cap = engine.input?.capture;
      const hv = hover.current;
      const d = drag.current;
      const ok = rec && cap
        ? `rec${cap.samples}|${v.scrollX}|${v.scrollY}`
        : `${v.scrollX}|${v.scrollY}|${v.w}|${v.h}|${v.pxPerTick}|${v.trackH}|${hv && ui().playlistTool === 'slice' ? `${hv.clipId}@${hv.tick}` : ''}|${d?.kind === 'marquee' ? `${d.x0},${d.y0},${d.x1},${d.y1}` : ''}`;
      if (ok === overlayKey) return;
      overlayKey = ok;
      o.setTransform(dpr, 0, 0, dpr, 0, 0);
      o.clearRect(0, 0, v.w, v.h);
      // recording clip
      if (rec && cap) {
        const ti = trackIndexOf(project, rec.trackId);
        const x = rec.startTick * v.pxPerTick - v.scrollX;
        const secs = cap.samples / engine.ctx.sampleRate;
        const w = secondsToTicks(secs, project.bpm) * v.pxPerTick;
        const y = ti * v.trackH - v.scrollY + 1;
        const h = v.trackH - 3;
        o.fillStyle = rgba(t.rec, 0.25);
        o.fillRect(x, y, w, h);
        o.fillStyle = t.rec;
        o.fillRect(x, y, w, 11);
        o.fillStyle = '#fff';
        o.font = '600 9px Inter, sans-serif';
        o.fillText('● REC', x + 3, y + 8.5);
        o.fillStyle = rgba('#ffffff', 0.85);
        const per = engine.input.peakBlock / engine.ctx.sampleRate;
        const pxPer = secondsToTicks(per, project.bpm) * v.pxPerTick;
        const mid = y + 11 + (h - 11) / 2;
        const amp = (h - 13) / 2;
        for (let i = 0; i < cap.peaks.length; i++) {
          const px = x + i * pxPer;
          if (px < -2 || px > v.w) continue;
          const a = Math.min(1, cap.peaks[i]) * amp;
          o.fillRect(px, mid - a, Math.max(1, pxPer - 0.3), Math.max(1, a * 2));
        }
      }
      // slice preview: exactly where the cut will happen
      if (hv && ui().playlistTool === 'slice') {
        const hc = project.clips.find((c) => c.id === hv.clipId);
        if (hc) {
          const ti = trackIndexOf(project, hc.trackId);
          const x = hv.tick * v.pxPerTick - v.scrollX;
          const y = ti * v.trackH - v.scrollY;
          o.strokeStyle = '#fff';
          o.setLineDash([4, 3]);
          o.lineWidth = 1.5;
          o.beginPath();
          o.moveTo(Math.round(x) + 0.5, y);
          o.lineTo(Math.round(x) + 0.5, y + v.trackH);
          o.stroke();
          o.setLineDash([]);
          o.fillStyle = 'rgba(0,0,0,0.75)';
          o.fillRect(x + 4, y + 2, 64, 13);
          o.fillStyle = '#fff';
          o.font = '600 9px Inter, sans-serif';
          o.fillText(formatBBS(hv.tick, project.timeSig), x + 7, y + 11.5);
        }
      }
      // marquee
      if (d?.kind === 'marquee') {
        o.strokeStyle = t.accent;
        o.fillStyle = rgba(t.accent, 0.12);
        const x = Math.min(d.x0, d.x1) - v.scrollX;
        const y = Math.min(d.y0, d.y1) - v.scrollY;
        o.fillRect(x, y, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
        o.strokeRect(x + 0.5, y + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      }
    });
  }, []);

  const onScroll = () => {
    const vp = vpRef.current!;
    view.current.scrollX = vp.scrollLeft;
    view.current.scrollY = vp.scrollTop;
    dirty.current = true;
  };

  // ---------- coordinate helpers ----------
  const toContent = (e: { clientX: number; clientY: number }) => {
    const r = gridRef.current!.getBoundingClientRect();
    const v = view.current;
    const x = e.clientX - r.left + v.scrollX;
    const y = e.clientY - r.top + v.scrollY;
    return { x, y, tick: x / v.pxPerTick, track: Math.floor(y / v.trackH) };
  };

  const hitClip = (x: number, y: number): { clip: Clip; edge: 'left' | 'right' | 'fadeIn' | 'fadeOut' | null } | null => {
    const project = getProject();
    const v = view.current;
    for (let i = project.clips.length - 1; i >= 0; i--) {
      const c = project.clips[i];
      const ti = trackIndexOf(project, c.trackId);
      const cx = c.start * v.pxPerTick;
      const cw = c.length * v.pxPerTick;
      const cy = ti * v.trackH;
      if (x >= cx && x < cx + cw && y >= cy && y < cy + v.trackH) {
        // the fade dots at the top corners come first (a bit bigger than drawn, easy to grab)
        if (hasFadeHandles(c, cw, v.trackH)) {
          const fg = fadeGeometry(c, cx, cy + 1, cw, v.trackH, v.pxPerTick, project.bpm);
          const near = (hx: number) => Math.hypot(x - hx, y - fg.dotY) <= FADE_R + 3;
          if (near(fg.inX)) return { clip: c, edge: 'fadeIn' };
          if (near(fg.outX)) return { clip: c, edge: 'fadeOut' };
        }
        const edgeW = Math.min(8, cw / 4);
        return { clip: c, edge: x > cx + cw - edgeW ? 'right' : x < cx + edgeW ? 'left' : null };
      }
    }
    return null;
  };

  /**
   * Where a clip edge, cut or new clip lands. "Free" (default): exactly under
   * the mouse – never pulled onto other clips' edges or nearby lines.
   * "Grid": hard snap to the grid size (hold Alt for free placement).
   */
  const place = (raw: number, e: { altKey: boolean }, mode: 'round' | 'floor' = 'round'): number =>
    Math.max(0, ui().snapMode === 'grid' && !e.altKey ? snapTicks(raw, ui().playlistSnap, mode) : Math.round(raw * 100) / 100);

  // ---------- pointer handling ----------
  const onPointerDown = (e: RPE) => {
    setUI({ focus: 'playlist' });
    void engine.resume();
    const { x, y, tick, track } = toContent(e);
    const project = getProject();
    const hit = hitClip(x, y);
    const s = ui();
    if (e.button === 2) return; // context menu handler
    if (e.button === 1) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (track >= 0 && track < project.tracks.length) setUI({ selectedTrackId: project.tracks[track].id });

    if (s.playlistTool === 'slice') {
      if (hit) sliceClip(hit.clip.id, place(tick, e));
      return;
    }
    if (hit) {
      const { clip, edge } = hit;
      let selected = s.selectedClipIds.includes(clip.id) ? s.selectedClipIds : [clip.id];
      if (e.ctrlKey || e.metaKey) selected = s.selectedClipIds.includes(clip.id) ? s.selectedClipIds.filter((i) => i !== clip.id) : [...s.selectedClipIds, clip.id];
      if (clip.kind === 'pattern' && clip.patternId) setUI({ selectedPatternId: clip.patternId });
      beginGesture();
      if (edge === 'fadeIn' || edge === 'fadeOut') {
        drag.current = { kind: 'fade', id: clip.id, side: edge === 'fadeIn' ? 'in' : 'out', moved: false };
        setUI({ selectedClipIds: [clip.id] });
        return;
      }
      if (edge === 'right') {
        const buf = clip.kind === 'audio' && clip.assetId ? assets.get(clip.assetId) : undefined;
        const maxLen = buf ? secondsToTicks((buf.duration - clip.offset) / (clip.speed ?? 1), project.bpm) : Infinity;
        drag.current = { kind: 'resize', id: clip.id, origStart: clip.start, origLen: clip.length, maxLen, pressTick: tick, moved: false };
        setUI({ selectedClipIds: [clip.id] });
        return;
      }
      if (edge === 'left') {
        drag.current = { kind: 'trim', id: clip.id, origStart: clip.start, origLen: clip.length, origOffset: clip.offset, audio: clip.kind === 'audio', speed: clip.speed ?? 1, pressTick: tick, moved: false };
        setUI({ selectedClipIds: [clip.id] });
        return;
      }
      let ids = selected;
      if (e.shiftKey) {
        // shift-drag duplicates
        const copies = project.clips.filter((c) => selected.includes(c.id)).map((c) => ({ ...c, id: uid('c') }));
        update('Duplicate clips', (d) => { d.clips.push(...copies); });
        ids = copies.map((c) => c.id);
      }
      setUI({ selectedClipIds: ids });
      const p2 = getProject();
      const orig = new Map(p2.clips.filter((c) => ids.includes(c.id)).map((c) => [c.id, { start: c.start, track: trackIndexOf(p2, c.trackId) }]));
      const anchorId = e.shiftKey ? ids[selected.indexOf(clip.id)] ?? ids[0] : clip.id;
      drag.current = { kind: 'move', startTick: tick, startTrack: track, anchorId, orig, moved: false };
      return;
    }
    // empty area
    if (s.playlistTool === 'select' || e.ctrlKey || e.metaKey) {
      drag.current = { kind: 'marquee', x0: x, y0: y, x1: x, y1: y, add: e.ctrlKey || e.metaKey };
      return;
    }
    // draw tool: place the selected pattern
    if (track < 0 || track >= project.tracks.length) {
      setUI({ selectedClipIds: [] });
      return;
    }
    const pattern = project.patterns.find((p) => p.id === s.selectedPatternId) ?? project.patterns[0];
    if (!pattern) return;
    beginGesture();
    const start = place(tick, e, 'floor');
    const id = uid('c');
    const clip: Clip = { id, trackId: project.tracks[track].id, kind: 'pattern', start, length: patternLength(pattern, project.timeSig), offset: 0, patternId: pattern.id };
    update('Add clip', (d) => { d.clips.push(clip); });
    setUI({ selectedClipIds: [id] });
    drag.current = { kind: 'move', startTick: tick, startTrack: track, anchorId: id, orig: new Map([[id, { start, track }]]), moved: false };
  };

  const onPointerMove = (e: RPE) => {
    const d = drag.current;
    const { x, y, tick, track } = toContent(e);
    const project = getProject();
    if (!d) {
      const hit = hitClip(x, y);
      hover.current = hit && ui().playlistTool === 'slice' ? { clipId: hit.clip.id, tick: place(tick, e) } : null;
      const cur = ui().playlistTool === 'slice' && hit ? 'crosshair' : hit?.edge === 'fadeIn' || hit?.edge === 'fadeOut' ? 'col-resize' : hit?.edge ? 'ew-resize' : hit ? 'grab' : ui().playlistTool === 'draw' ? 'copy' : 'default';
      if (cur !== hoverCursor.current) {
        hoverCursor.current = cur;
        (e.currentTarget as HTMLElement).style.cursor = cur;
      }
      return;
    }
    // a few pixels of hand jitter while clicking never moves or resizes anything
    const still = (from: number) => Math.abs(tick - from) * view.current.pxPerTick < 3;
    if (d.kind === 'move') {
      const a = d.orig.get(d.anchorId);
      if (!a) return;
      let dt = place(a.start + (tick - d.startTick), e) - a.start;
      let dTrack = track - d.startTrack;
      const origs = [...d.orig.values()];
      const minStart = Math.min(...origs.map((o) => o.start));
      if (minStart + dt < 0) dt = -minStart;
      const minT = Math.min(...origs.map((o) => o.track));
      const maxT = Math.max(...origs.map((o) => o.track));
      dTrack = clamp(dTrack, -minT, project.tracks.length - 1 - maxT);
      if (!d.moved && dTrack === 0 && (dt === 0 || still(d.startTick))) return;
      d.moved = true;
      update('Move clips', (dr) => {
        for (const c of dr.clips) {
          const o = d.orig.get(c.id);
          if (!o) continue;
          c.start = o.start + dt;
          c.trackId = dr.tracks[o.track + dTrack].id;
        }
      });
    } else if (d.kind === 'resize') {
      if (!d.moved && still(d.pressTick)) return;
      d.moved = true;
      const minLen = ui().snapMode === 'grid' && !e.altKey ? Math.max(1, ui().playlistSnap) : 1;
      const end = place(d.origStart + d.origLen + (tick - d.pressTick), e);
      const len = Math.min(d.maxLen, Math.max(minLen, end - d.origStart));
      update('Resize clip', (dr) => {
        const c = dr.clips.find((k) => k.id === d.id);
        if (c) c.length = Math.round(len * 100) / 100;
      });
    } else if (d.kind === 'trim') {
      if (!d.moved && still(d.pressTick)) return;
      d.moved = true;
      const end = d.origStart + d.origLen;
      let start = place(d.origStart + (tick - d.pressTick), e);
      const minStart = d.audio ? d.origStart - secondsToTicks(d.origOffset / d.speed, project.bpm) : 0;
      start = clamp(start, Math.max(0, minStart), end - 1);
      const delta = start - d.origStart;
      update('Trim clip', (dr) => {
        const c = dr.clips.find((k) => k.id === d.id);
        if (!c) return;
        c.start = start;
        c.length = end - start;
        c.offset = d.audio ? Math.max(0, d.origOffset + (delta / PPQ) * (60 / project.bpm) * d.speed) : d.origOffset + delta;
      });
    } else if (d.kind === 'fade') {
      const c = project.clips.find((k) => k.id === d.id);
      if (!c) return;
      const v = view.current;
      const cx = c.start * v.pxPerTick;
      const cw = c.length * v.pxPerTick;
      const fg = fadeGeometry(c, cx, 0, cw, v.trackH, v.pxPerTick, project.bpm);
      // the two fades together never get longer than the clip
      const other = d.side === 'in' ? fg.outPx : fg.inPx;
      let px = clamp(d.side === 'in' ? x - cx : cx + cw - x, 0, Math.max(0, cw - other));
      if (px < 3) px = 0;
      const secs = Math.round((px / fg.pxPerSec) * 1000) / 1000;
      const key = d.side === 'in' ? 'fadeIn' : 'fadeOut';
      if (!d.moved && Math.abs(secs - (c[key] ?? 0)) < 1e-6) return;
      d.moved = true;
      update(d.side === 'in' ? 'Fade in' : 'Fade out', (dr) => {
        const k = dr.clips.find((q) => q.id === d.id);
        if (k) k[key] = secs;
      });
    } else if (d.kind === 'marquee') {
      d.x1 = x;
      d.y1 = y;
      const v = view.current;
      const x0 = Math.min(d.x0, d.x1) / v.pxPerTick;
      const x1 = Math.max(d.x0, d.x1) / v.pxPerTick;
      const t0 = Math.floor(Math.min(d.y0, d.y1) / v.trackH);
      const t1 = Math.floor(Math.max(d.y0, d.y1) / v.trackH);
      const ids = project.clips.filter((c) => {
        const ti = trackIndexOf(project, c.trackId);
        return ti >= t0 && ti <= t1 && c.start < x1 && c.start + c.length > x0;
      }).map((c) => c.id);
      setUI({ selectedClipIds: d.add ? [...new Set([...ui().selectedClipIds, ...ids])] : ids });
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && d.kind !== 'marquee') endGesture();
    dirty.current = true;
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const { x, y } = toContent(e);
    const hit = hitClip(x, y);
    // double-click on a fade dot removes that fade
    if (hit?.edge === 'fadeIn' || hit?.edge === 'fadeOut') {
      updateClip(hit.clip.id, hit.edge === 'fadeIn' ? { fadeIn: 0 } : { fadeOut: 0 }, hit.edge === 'fadeIn' ? 'Remove fade in' : 'Remove fade out');
      return;
    }
    if (hit?.clip.kind === 'audio') {
      openClipSettings(hit.clip.id);
      return;
    }
    if (hit?.clip.kind === 'automation') {
      openWindow({ kind: 'automation', clipId: hit.clip.id });
      return;
    }
    if (hit?.clip.kind === 'pattern' && hit.clip.patternId) {
      const pat = getProject().patterns.find((p) => p.id === hit.clip.patternId);
      const hasNotes = pat && Object.values(pat.notes).some((l) => l.length);
      setUI({ selectedPatternId: hit.clip.patternId, dockOpen: true, dockTab: hasNotes ? 'piano' : 'rack' });
      if (hasNotes && pat) {
        const ch = Object.keys(pat.notes).find((k) => pat.notes[k].length);
        if (ch) setUI({ pianoChannelId: ch });
      }
    }
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const { x, y, tick } = toContent(e);
    const hit = hitClip(x, y);
    const project = getProject();
    if (!hit) {
      showMenu(e.clientX, e.clientY, [
        { label: 'Paste selected pattern here', disabled: !ui().selectedPatternId, onClick: () => onPointerDownPlace(e) },
        { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => setUI({ selectedClipIds: project.clips.map((c) => c.id) }) },
        { label: 'Set loop to this bar', onClick: () => { const bar = ticksPerBar(project.timeSig); const s = Math.floor(tick / bar) * bar; setLoop({ enabled: true, start: s, end: s + bar }); } },
      ]);
      return;
    }
    const c = hit.clip;
    const ids = ui().selectedClipIds.includes(c.id) ? ui().selectedClipIds : [c.id];
    if (!ui().selectedClipIds.includes(c.id)) setUI({ selectedClipIds: [c.id] });
    const items: MenuItem[] = c.kind === 'automation' ? [
      { label: 'Edit automation…', onClick: () => openWindow({ kind: 'automation', clipId: c.id }) },
      { label: 'Duplicate', shortcut: 'Ctrl+D', onClick: () => setUI({ selectedClipIds: duplicateClips(new Set(ids)) }) },
      { label: ids.length > 1 ? `Delete ${ids.length} clips` : 'Delete', shortcut: 'Del', danger: true, onClick: () => { deleteClips(new Set(ids)); setUI({ selectedClipIds: [] }); } },
    ] : [
      { label: 'Settings… (volume, effects, voice)', onClick: () => openClipSettings(c.id) },
      {
        label: '✨ Beat Extend', submenu: (['similar', 'intro', 'fill', 'outro', 'song'] as const).flatMap((a) => [
          ...(a === 'song' ? [{ separator: true }] as MenuItem[] : []),
          { label: EXTEND_LABELS[a], onClick: () => void runBeatExtend(c.id, a) },
        ]),
      },
      ...(c.kind === 'audio' && c.assetId ? [{ label: 'Open in Sample Lab (stretch, chop, enhance)…', onClick: () => openWindow({ kind: 'sampleEditor', assetId: c.assetId! }) }] as MenuItem[] : []),
      ...(c.kind === 'audio' ? [{
        label: 'Sound FX', submenu: FX_CATEGORIES.map((cat) => ({
          label: cat, submenu: FX_CHAINS.filter((f) => f.category === cat).map((f) => ({ label: `${f.icon} ${f.name}`, onClick: () => { fxApplyChain({ kind: 'clip', id: c.id }, f.effects, 'replace', f.name); toast(`${f.icon} ${f.name}`, 'ok'); } })),
        })),
      }, { label: 'Remove clip effects', disabled: !(c.fx?.length), onClick: () => updateClips(new Set([c.id]), (k) => { k.fx = []; }, 'Remove effects') }] as MenuItem[] : []),
      { separator: true },
      { label: ids.length > 1 ? `Delete ${ids.length} clips` : 'Delete', shortcut: 'Del', danger: true, onClick: () => { deleteClips(new Set(ids)); setUI({ selectedClipIds: [] }); } },
      { label: 'Duplicate', shortcut: 'Ctrl+D', onClick: () => setUI({ selectedClipIds: duplicateClips(new Set(ids)) }) },
      { label: 'Slice here (exactly at the mouse)', onClick: () => sliceClip(c.id, place(tick, e)) },
      { label: 'Slice at playhead', disabled: !(engine.transport && engine.transport.getTick() > c.start && engine.transport.getTick() < c.start + c.length), onClick: () => sliceClip(c.id, Math.round(engine.transport.getTick() * 100) / 100) },
      { separator: true },
    ];
    if (c.kind === 'pattern' && c.patternId) {
      const pat = project.patterns.find((p) => p.id === c.patternId);
      items.push(
        { label: 'Open in piano roll', onClick: () => setUI({ selectedPatternId: c.patternId!, dockTab: 'piano', dockOpen: true }) },
        { label: 'Open in channel rack', onClick: () => setUI({ selectedPatternId: c.patternId!, dockTab: 'rack', dockOpen: true }) },
        { label: 'Make unique', onClick: () => { const id = clonePattern(c.patternId!); if (id) { updateClips(new Set([c.id]), (k) => { k.patternId = id; }, 'Make unique'); setUI({ selectedPatternId: id }); } } },
        { label: 'Rename pattern…', onClick: () => { void askText('Pattern name', pat?.name).then((n) => { if (n && pat) updatePattern(pat.id, { name: n }); }); } },
        { label: 'Pattern colour', submenu: colorMenu(pat?.color ?? '', (col) => pat && updatePattern(pat.id, { color: col })) },
        { label: 'Fit length to pattern', onClick: () => pat && updateClips(new Set([c.id]), (k) => { k.length = patternLength(pat, project.timeSig); k.offset = 0; }, 'Fit clip') },
      );
    } else {
      items.push(
        { label: 'Volume +3 dB', onClick: () => updateClips(new Set(ids), (k) => { k.gain = Math.min(4, (k.gain ?? 1) * 1.413); }, 'Clip gain') },
        { label: 'Volume −3 dB', onClick: () => updateClips(new Set(ids), (k) => { k.gain = (k.gain ?? 1) / 1.413; }, 'Clip gain') },
        { label: 'Save to My Library', onClick: () => { if (c.assetId) void saveClipToLibrary(c.id); } },
        { label: 'Create sampler channel from clip', onClick: () => { if (c.assetId) setUI({ selectedChannelId: addChannel('sampler', { assetId: c.assetId, name: assets.name(c.assetId) }) }); } },
      );
    }
    showMenu(e.clientX, e.clientY, items);
  };

  const onPointerDownPlace = (e: { clientX: number; clientY: number }) => {
    const { tick, track } = toContent(e);
    const project = getProject();
    const pattern = project.patterns.find((p) => p.id === ui().selectedPatternId);
    if (!pattern || track < 0 || track >= project.tracks.length) return;
    update('Add clip', (d) => {
      d.clips.push({ id: uid('c'), trackId: project.tracks[track].id, kind: 'pattern', start: place(tick, { altKey: false }, 'floor'), length: patternLength(pattern, project.timeSig), offset: 0, patternId: pattern.id });
    });
  };

  const onWheel = (e: React.WheelEvent) => {
    const vp = vpRef.current!;
    if (e.ctrlKey || e.metaKey) {
      const { tick } = toContent(e);
      const r = gridRef.current!.getBoundingClientRect();
      const mouseX = e.clientX - r.left;
      const z = clamp(ui().playlistZoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 3, 400);
      setUI({ playlistZoom: z });
      requestAnimationFrame(() => { vp.scrollLeft = tick * (z / PPQ) - mouseX; });
    } else if (e.altKey) {
      setUI({ trackHeight: clamp(ui().trackHeight + (e.deltaY < 0 ? 4 : -4), 24, 140) });
    } else if (e.shiftKey) {
      vp.scrollLeft += e.deltaY || e.deltaX;
    } else {
      vp.scrollLeft += e.deltaX;
      vp.scrollTop += e.deltaY;
    }
  };

  // ---------- ruler ----------
  const rulerTick = (e: { clientX: number }) => {
    const r = rulerRef.current!.getBoundingClientRect();
    return Math.max(0, (e.clientX - r.left + view.current.scrollX) / view.current.pxPerTick);
  };
  const onRulerDown = (e: RPE) => {
    const tick = rulerTick(e);
    // marker flags live in the top 12 px of the ruler
    const rr = rulerRef.current!.getBoundingClientRect();
    const mk = e.clientY - rr.top <= 12 ? markerAt(getProject(), e.clientX - rr.left, view.current.scrollX, view.current.pxPerTick) : null;
    if (mk) {
      const m = getProject().markers?.find((x) => x.id === mk);
      if (!m) return;
      if (e.button === 2) {
        showMenu(e.clientX, e.clientY, [
          { label: 'Play from here', onClick: () => { engine.transport.setMode('song'); engine.transport.setPosition(m.tick); if (!engine.transport.playing) engine.transport.play(m.tick); } },
          { label: 'Rename…', onClick: () => { void askText('Marker name', m.name).then((n) => { if (n) updateMarker(m.id, { name: n }); }); } },
          { label: 'Move to playhead', onClick: () => updateMarker(m.id, { tick: Math.round(engine.transport.getTick()) }) },
          { label: 'Colour', submenu: colorMenu(m.color, (c) => updateMarker(m.id, { color: c })) },
          { label: 'Delete marker', danger: true, onClick: () => removeMarker(m.id) },
        ]);
      } else {
        if (engine.transport.mode !== 'song') engine.transport.setMode('song');
        engine.transport.setPosition(m.tick);
      }
      return;
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (e.button === 2 || e.shiftKey || e.ctrlKey) {
      const s = snapTicks(tick, Math.max(PPQ, ui().playlistSnap), 'floor');
      drag.current = { kind: 'loop', anchor: s };
      beginGesture();
      setLoop({ enabled: true, start: s, end: s + Math.max(PPQ, ui().playlistSnap) });
      return;
    }
    drag.current = { kind: 'seek' };
    if (engine.transport.mode !== 'song') {
      engine.transport.setMode('song');
    }
    engine.transport.setPosition(snapTicks(tick, e.altKey ? 1 : ui().playlistSnap, 'floor'));
  };
  const onRulerMove = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    const tick = rulerTick(e);
    if (d.kind === 'seek' && !engine.transport.playing) engine.transport.setPosition(snapTicks(tick, e.altKey ? 1 : ui().playlistSnap, 'floor'));
    if (d.kind === 'loop') {
      const sn = Math.max(TICKS_PER_STEP, ui().playlistSnap);
      const b = snapTicks(tick, sn);
      const start = Math.min(d.anchor, b);
      const end = Math.max(d.anchor + (b >= d.anchor ? 0 : sn), b);
      if (end > start) setLoop({ enabled: true, start, end });
    }
    dirty.current = true;
  };
  const onRulerUp = () => {
    if (drag.current?.kind === 'loop') endGesture();
    drag.current = null;
  };

  // ---------- drag & drop from browser / OS ----------
  const onDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!dropHint) setDropHint(true);
  };
  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDropHint(false);
    const { tick, track } = toContent(e);
    const project = getProject();
    const tIdx = clamp(track, 0, project.tracks.length - 1);
    const trackId = project.tracks[tIdx].id;
    const start = place(tick, e, 'floor');
    const all = Array.from(e.dataTransfer.files ?? []);
    for (const f of all.filter((x) => /\.(mid|midi)$/i.test(x.name))) {
      await importMidiFile(f).catch((err) => toast(err instanceof Error ? err.message : 'MIDI import failed', 'error'));
    }
    const files = all.filter((f) => !/\.(mid|midi)$/i.test(f.name) && (f.type.startsWith('audio') || /\.(wav|mp3|ogg|flac|m4a|aac|webm)$/i.test(f.name)));
    if (files.length) {
      let at = start;
      for (const f of files) {
        const res = await decodeAudioFile(f);
        if (res) {
          placeAudioClip(res.id, trackId, at);
          at += Math.round(secondsToTicks(res.buffer.duration, project.bpm));
        }
      }
      return;
    }
    const payload = readDragPayload(e);
    setUI({ dragPayload: null });
    if (!payload) return;
    if (payload.type === 'fxchain') {
      const chain = FX_CHAINS.find((c) => c.name === payload.name);
      const { x, y } = toContent(e);
      const hit = hitClip(x, y);
      if (!chain) return;
      if (hit?.clip.kind === 'audio') {
        fxApplyChain({ kind: 'clip', id: hit.clip.id }, chain.effects, 'replace', chain.name);
        setUI({ selectedClipIds: [hit.clip.id] });
        toast(`${chain.icon} ${chain.name} → clip`, 'ok');
      } else {
        const ins = ensureTrackInsert(trackId);
        fxApplyChain({ kind: 'mixer', id: ins }, chain.effects, 'add', chain.name);
        toast(`${chain.icon} ${chain.name} → row “${project.tracks[tIdx].name}”`, 'ok');
      }
      return;
    }
    if (payload.type === 'pattern') {
      const pat = project.patterns.find((p) => p.id === payload.patternId);
      if (pat) update('Add clip', (d) => { d.clips.push({ id: uid('c'), trackId, kind: 'pattern', start, length: patternLength(pat, project.timeSig), offset: 0, patternId: pat.id }); });
    } else if (payload.type === 'sample') {
      placeAudioClip(payload.assetId, trackId, start);
    }
  };

  // clipboard: Ctrl+C / Ctrl+X / Ctrl+V (paste at the play position)
  useEffect(() => registerKeyOverride((e, down) => {
    if (!down || ui().focus !== 'playlist' || !(e.ctrlKey || e.metaKey)) return false;
    const k = e.key.toLowerCase();
    if (k === 'c' || k === 'x') {
      const ids = ui().selectedClipIds;
      if (!ids.length) return false;
      const p = getProject();
      clipClipboard = p.clips.filter((c) => ids.includes(c.id)).map((c) => structuredClone(c));
      protectedAssets.clear();
      for (const c of clipClipboard) if (c.assetId) protectedAssets.add(c.assetId);
      if (k === 'x') {
        deleteClips(new Set(ids));
        setUI({ selectedClipIds: [] });
      }
      toast(`${k === 'x' ? 'Cut' : 'Copied'} ${clipClipboard.length} clip${clipClipboard.length === 1 ? '' : 's'}`, 'info');
      return true;
    }
    if (k === 'v') {
      if (!clipClipboard?.length) return false;
      const p = getProject();
      const at = place(engine.transport.mode === 'song' ? engine.transport.getTick() : 0, { altKey: false }, 'floor');
      const first = Math.min(...clipClipboard.map((c) => c.start));
      const trackIds = new Set(p.tracks.map((t) => t.id));
      const patternIds = new Set(p.patterns.map((x) => x.id));
      const copies = clipClipboard
        .filter((c) => c.kind !== 'pattern' || patternIds.has(c.patternId ?? ''))
        .map((c) => ({ ...structuredClone(c), id: uid('c'), start: Math.max(0, c.start - first + at), trackId: trackIds.has(c.trackId) ? c.trackId : p.tracks[0].id }));
      for (const c of copies) if (c.assetId) registerAsset(c.assetId, assets.name(c.assetId));
      if (!copies.length) return true;
      update('Paste clips', (d) => { d.clips.push(...copies); });
      setUI({ selectedClipIds: copies.map((c) => c.id) });
      return true;
    }
    return false;
  }), []);

  const setTool = (t: PlaylistTool) => setUI({ playlistTool: t });
  const pattern = patterns.find((p) => p.id === selectedPatternId);

  const headerMenu = useCallback((e: React.MouseEvent, trackId: string) => {
    e.preventDefault();
    const project = getProject();
    const tr = project.tracks.find((t) => t.id === trackId);
    if (!tr) return;
    showMenu(e.clientX, e.clientY, [
      { label: 'Settings… (volume, effects)', onClick: () => openTrackSettings(tr.id) },
      { label: tr.solo ? 'Unsolo' : 'Solo', onClick: () => toggleTrackSolo(tr.id) },
      { separator: true },
      { label: 'Rename…', onClick: () => { void askText('Track name', tr.name).then((n) => { if (n) updateTrack(tr.id, { name: n }, 'Rename track'); }); } },
      { label: 'Colour', submenu: colorMenu(tr.color, (c) => updateTrack(tr.id, { color: c }, 'Track colour')) },
      { label: 'Record into this track', checked: ui().selectedTrackId === tr.id, onClick: () => setUI({ selectedTrackId: tr.id }) },
      { label: 'Route audio clips to', submenu: project.mixer.map((m, i) => ({ label: i === 0 ? 'Master' : `${i} · ${m.name}`, checked: tr.mixerTrackId === m.id, onClick: () => updateTrack(tr.id, { mixerTrackId: m.id }, 'Route track') })) },
      { separator: true },
      { label: tr.mute ? 'Unmute' : 'Mute', onClick: () => updateTrack(tr.id, { mute: !tr.mute }, 'Mute track') },
      { label: 'Select all clips on this track', onClick: () => setUI({ selectedClipIds: project.clips.filter((c) => c.trackId === tr.id).map((c) => c.id), focus: 'playlist' }) },
      { separator: true },
      { label: 'Move up', disabled: project.tracks[0]?.id === tr.id, onClick: () => moveTrack(tr.id, -1) },
      { label: 'Move down', disabled: project.tracks[project.tracks.length - 1]?.id === tr.id, onClick: () => moveTrack(tr.id, 1) },
      { label: 'Insert track above', onClick: () => insertTrack(project.tracks.findIndex((t) => t.id === tr.id)) },
      { label: 'Insert track below', onClick: () => insertTrack(project.tracks.findIndex((t) => t.id === tr.id) + 1) },
      { label: 'Duplicate track (with clips)', onClick: () => duplicateTrack(tr.id) },
      { label: 'Add track', onClick: () => addTrack() },
      { label: 'Delete track', danger: true, disabled: project.tracks.length <= 1, onClick: () => { if (confirmDelete(`track “${tr.name}”`, project.clips.some((c) => c.trackId === tr.id))) removeTrack(tr.id); } },
    ]);
  }, []);

  return (
    <div className="playlist" onPointerDown={() => setUI({ focus: 'playlist' })}>
      <div className="panel-title">
        <Icon name="playlist" size={13} />
        Playlist <span className="crumb">– Arrangement › {pattern?.name ?? '—'}</span>
        <div className="pl-tools">
          <button className={`btn icon small ${tool === 'draw' ? 'on' : ''}`} title="Draw / paint pattern clips" onClick={() => setTool('draw')}><Icon name="pencil" size={12} /></button>
          <button className={`btn icon small ${tool === 'select' ? 'on' : ''}`} title="Select (marquee)" onClick={() => setTool('select')}><Icon name="pointer" size={12} /></button>
          <button className={`btn icon small ${tool === 'slice' ? 'on' : ''}`} title="Slice clips" onClick={() => setTool('slice')}><Icon name="scissors" size={12} /></button>
        </div>
        <div className="pl-tools">
          <Icon name="magnet" size={12} style={{ color: 'var(--dim)' }} />
          <Select className="input small-select" value={snapMode} onChange={(e) => setUI({ snapMode: e.target.value as 'grid' | 'off' })} title="Free: clips move, resize and cut exactly at the mouse – no jumping to other clips' edges · Grid: snap to the grid size (Alt = free)">
            <option value="off">Free</option>
            <option value="grid">Grid</option>
          </Select>
          <Select className="input small-select" value={snap} onChange={(e) => setUI({ playlistSnap: Number(e.target.value) })} title="Grid size (hold Alt to bypass)">
            {SNAPS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </div>
        <div className="pl-tools" title="Horizontal zoom (Ctrl + wheel)">
          <Icon name="search" size={12} style={{ color: 'var(--dim)' }} />
          <input type="range" min={3} max={200} value={zoom} onChange={(e) => setUI({ playlistZoom: Number(e.target.value) })} className="zoom-range" />
        </div>
        <button className={`btn icon small ${follow ? 'on' : ''}`} title="Follow playhead" onClick={() => setUI({ followPlayhead: !follow })}><Icon name="follow" size={12} /></button>
        <span className="spacer" />
        {mode !== 'song' && <span className="pl-mode-hint" onClick={() => engine.transport.setMode('song')}>Pattern mode – click for SONG mode</span>}
        {recording && <span className="pl-rec-hint">● Recording</span>}
        <button className="btn small" onClick={() => { void askText('Marker name', `Part ${(getProject().markers?.length ?? 0) + 1}`).then((n) => { if (n) addMarker(engine.transport.getTick(), n); }); }} title="Add a marker at the play position (verse, chorus …). Click a marker to jump, right-click for options."><Icon name="marker" size={11} /> Marker</button>
        <button className="btn small" onClick={() => addTrack()} title="Add playlist track"><Icon name="plus" size={11} /> Track</button>
      </div>
      <div className="pl-body">
        <div className="pl-patterns">
          <div className="pl-patterns-head">
            Patterns
            <button className="btn ghost icon small" title="New pattern" onClick={() => setUI({ selectedPatternId: addPattern() })}><Icon name="plus" size={11} /></button>
          </div>
          <div className="scroll-y" style={{ flex: 1 }}>
            {patterns.map((p) => (
              <div
                key={p.id}
                className={`pl-pattern ${p.id === selectedPatternId ? 'active' : ''}`}
                style={{ ['--pc' as string]: p.color }}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData('application/x-goofy', JSON.stringify({ type: 'pattern', patternId: p.id })); setUI({ dragPayload: { type: 'pattern', patternId: p.id } }); }}
                onClick={() => { setUI({ selectedPatternId: p.id }); engine.transport.patternId = p.id; }}
                onDoubleClick={() => { void askText('Pattern name', p.name).then((n) => { if (n) updatePattern(p.id, { name: n }); }); }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  showMenu(e.clientX, e.clientY, [
                    { label: 'Rename…', onClick: () => { void askText('Pattern name', p.name).then((n) => { if (n) updatePattern(p.id, { name: n }); }); } },
                    { label: 'Clone', onClick: () => setUI({ selectedPatternId: clonePattern(p.id) }) },
                    { label: 'Colour', submenu: colorMenu(p.color, (c) => updatePattern(p.id, { color: c })) },
                    { label: 'Export as MIDI file', onClick: () => exportPatternMidi(p.id) },
                    { label: 'Delete', danger: true, disabled: patterns.length <= 1, onClick: () => { if (confirmDelete(`pattern “${p.name}”`, patternHasContent(p.id))) removePattern(p.id); } },
                  ]);
                }}
              >
                <span className="pl-pattern-color" />
                {p.name}
              </div>
            ))}
          </div>
        </div>
        <div className="pl-main">
          <div className="pl-ruler-row">
            <div className="pl-corner">
              <span className="label">Tracks</span>
            </div>
            <div className="pl-ruler-box">
            <canvas
              ref={rulerRef}
              className="pl-ruler"
              style={{ height: RULER_H }}
              onPointerDown={onRulerDown}
              onPointerMove={onRulerMove}
              onPointerUp={onRulerUp}
              onContextMenu={(e) => e.preventDefault()}
              onDoubleClick={() => setLoop({ enabled: !getProject().loop.enabled })}
              title="Click to set the play position · Shift/right-drag to set a loop region · double-click toggles the loop"
            />
            <div ref={rulerHeadRef} className="pl-ruler-head" style={{ display: 'none' }} />
            </div>
          </div>
          <div className="pl-area">
            <div className="pl-headers">
              <div ref={headersRef} className="pl-headers-inner">
                {tracks.map((t) => (
                  <div
                    key={t.id}
                    className={`pl-header ${selectedTrackId === t.id ? 'active' : ''}`}
                    style={{ height: trackH }}
                    onClick={() => setUI({ selectedTrackId: t.id })}
                    onContextMenu={(e) => headerMenu(e, t.id)}
                  >
                    <span className="pl-header-color" style={{ background: t.color }} />
                    <span className="pl-header-name" onDoubleClick={() => { void askText('Track name', t.name).then((n) => { if (n) updateTrack(t.id, { name: n }, 'Rename track'); }); }}>{t.name}</span>
                    {selectedTrackId === t.id && <Icon name="mic" size={10} style={{ color: 'var(--rec)', opacity: 0.8 }} />}
                    <button className={`pl-hbtn ${t.solo ? 'solo' : ''}`} title="Solo row" onClick={(e) => { e.stopPropagation(); toggleTrackSolo(t.id); }}>S</button>
                    <button className="pl-hbtn" title="Row settings (volume, effects)" onClick={(e) => { e.stopPropagation(); openTrackSettings(t.id); }}><Icon name="settings" size={10} /></button>
                    <span
                      className={`led ${t.mute ? '' : 'on'}`}
                      title={t.mute ? 'Unmute track' : 'Mute track'}
                      onClick={(e) => { e.stopPropagation(); updateTrack(t.id, { mute: !t.mute }, 'Mute track'); }}
                    />
                  </div>
                ))}
                <div className="pl-header add" onClick={() => addTrack()}><Icon name="plus" size={11} /> Add track</div>
              </div>
            </div>
            <div className={`pl-grid-wrap ${dropHint ? 'drop-target' : ''}`} onDragOver={onDragOver} onDragLeave={() => setDropHint(false)} onDrop={onDrop}>
              <div ref={vpRef} className="pl-viewport" onScroll={onScroll}>
                <div style={{ width: totalW, height: totalH }} />
              </div>
              <canvas ref={gridRef} className="pl-canvas" />
              <canvas
                ref={overlayRef}
                className="pl-canvas pl-overlay"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onDoubleClick={onDoubleClick}
                onContextMenu={onContextMenu}
                onWheel={onWheel}
              />
              <div ref={playheadRef} className="pl-playhead" style={{ display: 'none' }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
