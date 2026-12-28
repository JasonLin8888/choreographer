import { Icon } from "../../components/Icon";
import { clipItem, makeItem, newDemo } from "../../lib/demo";
import { useProject } from "../../lib/store";
import type { Project, Take, VideoClip } from "../../lib/types";
import { formatTime } from "../../lib/util";

// A take's clips (its best parts, marked with In and Out while watching), under it in the takes list. A clip is only
// where it is in the take; "Add to demo" puts it on the demo where it was danced to the music.

export function addToDemo(from: { takeId: string; in: number; out: number; clipId?: string }) {
  const { commit } = useProject.getState();
  commit((p) => {
    const demos = p.demos?.length ? p.demos : [newDemo("Demo")];
    const demo = demos[0];
    const { item, trackCount, trackLayers } = makeItem(demo, p.takes, from);
    return { ...p, demos: demos.map((d, i) => (i === 0 ? { ...d, items: [...d.items, item], trackCount, ...(trackLayers ? { trackLayers } : {}) } : d)) };
  });
}

export function TakeClips({ project, take, onSeek }: { project: Project; take: Take; onSeek: (videoTime: number) => void }) {
  const { commit } = useProject.getState();
  const clips = (project.videoClips ?? []).filter((c) => c.takeId === take.id).sort((a, b) => a.in - b.in);
  if (!clips.length) return null;
  const inDemo = (c: VideoClip) => (project.demos ?? []).some((d) => d.items.some((i) => i.clipId === c.id));
  const change = (id: string, fields: Partial<VideoClip>) => commit((p) => ({ ...p, videoClips: (p.videoClips ?? []).map((c) => (c.id === id ? { ...c, ...fields } : c)) }));
  return (
    <ul className="take-clips">
      {clips.map((c) => (
        <li key={c.id} className="take-clip">
          <div className="row-tight">
            <Icon name="film" size={13} />
            <input className="take-clip-name" defaultValue={c.name} key={c.name} aria-label="Clip name" onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && change(c.id, { name: e.target.value.trim() })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
            <button className="link small" title="Watch this clip" onClick={() => onSeek(c.in)}>{formatTime(c.in)}–{formatTime(c.out)}</button>
          </div>
          <input className="take-clip-note" defaultValue={c.note ?? ""} key={c.note} placeholder="Note (e.g. chorus, sharp version)" aria-label="Clip note" onBlur={(e) => e.target.value !== (c.note ?? "") && change(c.id, { note: e.target.value.trim() || undefined })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
          <div className="row-tight">
            <button className="btn btn-sm btn-ghost" disabled={inDemo(c)} title="Put it on the demo where it was danced to the music" onClick={() => addToDemo(clipItem(c))}>{inDemo(c) ? "In the demo" : "Add to demo"}</button>
            <button className="icon-btn" title="Delete clip" aria-label="Delete clip" onClick={() => commit((p) => ({ ...p, videoClips: (p.videoClips ?? []).filter((x) => x.id !== c.id) }))}><Icon name="trash" size={14} /></button>
          </div>
        </li>
      ))}
    </ul>
  );
}
