// Right-click a clip in the playlist → Beat Extend: prepares what audio clips
// need (a shuffled variation, the melody without drums, a stutter fill – all
// offline in workers), then changes the song in ONE undo step.
import { assets } from '../../audio/assets';
import { labProcess, toBuffer } from '../../audio/sampleLab';
import { separateStems } from '../../audio/stems';
import { applyExtend, audioNeeds, sectionOf, type DerivedAudio, type ExtendAction } from '../../project/extend';
import { markAssetPending } from '../../project/manager';
import { getProject, update } from '../../state/store';
import type { AssetMeta, Clip, Project } from '../../state/types';
import { setUI, toast, ui } from '../../state/ui';
import { ticksPerBar, ticksToSeconds, uid } from '../../state/utils';

export const EXTEND_LABELS: Record<ExtendAction, string> = {
  similar: 'Similar part after it',
  intro: 'Clean intro before it',
  fill: 'Fill at the end',
  outro: 'Outro after it',
  song: 'Make a whole song from it',
};

let running = false;

/** The part of the source sound an audio clip plays (seconds → samples). */
function clipRegion(p: Project, c: Clip, lastSeconds?: number): AudioBuffer | null {
  const b = c.assetId ? assets.get(c.assetId) : undefined;
  if (!b) return null;
  const sp = c.speed ?? 1;
  const sr = b.sampleRate;
  const dur = ticksToSeconds(c.length, p.bpm) * sp;
  let from = Math.max(0, Math.floor(c.offset * sr));
  const to = Math.min(b.length, Math.ceil((c.offset + dur) * sr));
  if (lastSeconds !== undefined && (to - from) / sr > lastSeconds * 1.5) from = Math.max(from, to - Math.round(lastSeconds * sr));
  if (to - from < sr * 0.05) return null;
  const out = new AudioBuffer({ length: to - from, numberOfChannels: b.numberOfChannels, sampleRate: sr });
  for (let ch = 0; ch < b.numberOfChannels; ch++) out.copyToChannel(b.getChannelData(ch).subarray(from, to), ch);
  return out;
}

export async function runBeatExtend(clipId: string, action: ExtendAction) {
  if (running) {
    toast('Beat Extend is still working …', 'info');
    return;
  }
  const p = getProject();
  const ids = ui().selectedClipIds.includes(clipId) ? ui().selectedClipIds : [clipId];
  const sec = sectionOf(p, ids);
  if (!sec) return;
  running = true;
  const seed = (Math.random() * 0xffffffff) >>> 0;
  const derived: Record<string, DerivedAudio> = {};
  const newAssets: AssetMeta[] = [];
  try {
    const audio = sec.clips.filter((c) => c.kind === 'audio' && c.assetId && assets.has(c.assetId));
    if (audio.length) {
      toast(`Beat Extend: listening to the audio of the part … (${audio.length > 1 ? `${audio.length} clips, ` : ''}a few seconds)`, 'info');
      const keep = (b: AudioBuffer, name: string) => {
        const id = uid('au');
        assets.add(id, b, name);
        markAssetPending(id);
        newAssets.push({ id, name, duration: b.duration, sampleRate: b.sampleRate, channels: b.numberOfChannels });
        return id;
      };
      for (const c of audio) {
        const name = assets.name(c.assetId!);
        const bpm = p.bpm / (c.speed ?? 1);
        const d: DerivedAudio = {};
        for (const need of audioNeeds(action)) {
          if (need === 'similar') {
            const region = clipRegion(p, c);
            if (region) d.similar = keep(await labProcess(region, { kind: 'shuffle', bpm, seed: seed ^ c.id.length }), `${name} (variation)`);
          } else if (need === 'melody') {
            const region = clipRegion(p, c);
            if (!region) continue;
            const stems = await separateStems(region, ['melody'], 0.5, () => undefined);
            const m = stems.melody;
            if (m) d.melody = keep(toBuffer([m[0], m[1]], region.sampleRate), `${name} (melody)`);
          } else if (need === 'fill') {
            const barSec = ticksToSeconds(ticksPerBar(p.timeSig), p.bpm) * (c.speed ?? 1);
            const region = clipRegion(p, c, barSec);
            if (region) d.fill = keep(await labProcess(region, { kind: 'fill', bpm }), `${name} (fill)`);
          }
        }
        derived[c.id] = d;
      }
    }
    let summary: ReturnType<typeof applyExtend> = null;
    update(`Beat Extend: ${EXTEND_LABELS[action]}`, (draft) => {
      for (const a of newAssets) draft.assets[a.id] = a;
      summary = applyExtend(draft, ids, { action, seed, derived });
    });
    const s = summary as ReturnType<typeof applyExtend>;
    if (s) {
      setUI({ selectedClipIds: s.clipIds });
      toast(`✨ ${s.message} – Ctrl+Z undoes it, do it again for another version`, 'ok', true);
    }
  } catch (err) {
    toast(`Beat Extend failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
  } finally {
    running = false;
  }
}
