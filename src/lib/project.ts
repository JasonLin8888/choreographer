import { computeLoudness, detectTempo } from "./audio/analysis";
import { engine } from "./audio/engine";
import { presetGains } from "./audio/eq";
import { deleteFile, saveFile } from "./storage";
import { MAX_TOTAL_SECONDS, type Clip, type Project, type Source } from "./types";
import { formatTime, uid } from "./util";

export function newProject(name: string): Project {
  const now = Date.now();
  return {
    id: uid("p_"),
    name: name.trim() || "Untitled dance",
    createdAt: now,
    updatedAt: now,
    stage: "music",
    countsPerPhrase: 8,
    sources: [],
    clips: [],
    trackCount: 3,
    eq: { preset: "flat", gains: presetGains("flat") },
    masterGainDb: 0,
    notes: [],
    dancers: [],
    formations: [],
    takes: [],
    comments: [],
    edit: null,
    drive: null,
  };
}

// Fill in fields added after a project was first saved.
export function migrate(project: Project): Project {
  // Drive videos used to carry their folder in their name ("Rehearsal Videos / 10/24 / IMG_4873").
  const takes = (project.takes ?? []).map((t) => {
    if (!t.driveId || t.folder !== undefined || !t.name.includes(" / ")) return t;
    const at = t.name.lastIndexOf(" / ");
    return { ...t, folder: t.name.slice(0, at), name: t.name.slice(at + 3) };
  });
  return { ...project, notes: project.notes ?? [], dancers: project.dancers ?? [], formations: project.formations ?? [], takes, comments: project.comments ?? [], edit: project.edit ?? null, drive: project.drive ?? null };
}

export const totalSourceSeconds = (project: Project) => project.sources.reduce((sum, s) => sum + s.duration, 0);

export function songTitle(fileName: string) {
  return fileName.replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_]+/g, " ").trim() || "Untitled song";
}

export interface ImportResult {
  sources: Source[];
  errors: string[];
}

// Decode, save, and analyze each file. Stops adding songs once the project would go past 99:59 of audio.
export async function importSongs(files: File[], existingSeconds: number, onProgress?: (name: string) => void): Promise<ImportResult> {
  const sources: Source[] = [];
  const errors: string[] = [];
  let total = existingSeconds;
  for (const file of files) {
    onProgress?.(file.name);
    let buffer: AudioBuffer;
    try {
      buffer = await engine.decode(file);
    } catch {
      errors.push(`${file.name}: this file couldn't be read as audio.`);
      continue;
    }
    if (total + buffer.duration > MAX_TOTAL_SECONDS) {
      errors.push(`${file.name} (${formatTime(buffer.duration)}) would take the project past ${formatTime(MAX_TOTAL_SECONDS)} of music.`);
      continue;
    }
    total += buffer.duration;
    const id = uid("s_");
    const fileKey = `file_${id}`;
    await saveFile(fileKey, file);
    engine.remember(id, buffer);
    const tempo = await detectTempo(buffer);
    const loudness = computeLoudness(buffer);
    sources.push({
      id,
      name: songTitle(file.name),
      fileKey,
      duration: buffer.duration,
      bpm: tempo ? Math.round(tempo.bpm * 10) / 10 : 120,
      count1: tempo ? tempo.firstBeat : 0,
      bpmSource: tempo ? "detected" : "manual",
      ...loudness,
    });
  }
  return { sources, errors };
}

export async function removeSource(project: Project, sourceId: string): Promise<Project> {
  const source = project.sources.find((s) => s.id === sourceId);
  if (source) await deleteFile(source.fileKey);
  return { ...project, sources: project.sources.filter((s) => s.id !== sourceId), clips: project.clips.filter((c) => c.sourceId !== sourceId), notes: project.notes.filter((n) => n.sourceId !== sourceId), formations: project.formations.filter((f) => f.sourceId !== sourceId), ...(project.ripples ? { ripples: project.ripples.filter((r) => r.sourceId !== sourceId) } : {}) };
}

// A song placed on the timeline, trimmed to the part picked on the Music page.
export function makeClip(source: Source, track: number, start: number): Clip {
  const { trimIn, trimOut } = songTrim(source);
  return { id: uid("c_"), sourceId: source.id, track, start, in: trimIn, out: trimOut, gainDb: 0, normalize: false, muffle: false, fadeIn: 0, fadeOut: 0 };
}

export function songTrim(source: Source) {
  const trimIn = Math.max(0, Math.min(source.trimIn ?? 0, source.duration - 0.5));
  const trimOut = Math.max(trimIn + 0.5, Math.min(source.trimOut ?? source.duration, source.duration));
  return { trimIn, trimOut };
}

export const SILENCE = "silence";

export function makeSilence(start: number, length: number): Clip {
  return { id: uid("c_"), sourceId: SILENCE, silence: true, track: 0, start, in: 0, out: length, gainDb: 0, normalize: false, muffle: false, fadeIn: 0, fadeOut: 0 };
}
