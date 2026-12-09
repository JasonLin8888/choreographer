// The shape of a saved dance project. Everything here is plain JSON, saved in the browser (see storage.ts); the audio
// files themselves are saved separately, keyed by Source.fileKey.

export type StageId = "music" | "cut" | "notes" | "record" | "blocking" | "rehearsal" | "final";

export const stages: { id: StageId; label: string }[] = [
  { id: "music", label: "Music" },
  { id: "cut", label: "Music cut" },
  { id: "notes", label: "Notes" },
  { id: "record", label: "Record" },
  { id: "blocking", label: "Blocking" },
  { id: "rehearsal", label: "Rehearsal" },
  { id: "final", label: "Final edit" },
];

export type CountsPerPhrase = 4 | 6 | 8;

// An uploaded song. Its beat grid lives here, in the song's own time, so the counts stay right however it's cut.
export interface Source {
  id: string;
  name: string;
  fileKey: string;
  duration: number; // seconds
  bpm: number;
  // The time (in the song) of a count 1. Every beat is count1 + k * 60 / bpm, for any whole k.
  count1: number;
  bpmSource: "detected" | "manual";
  rmsDb: number; // loudness, for normalizing
  peakDb: number;
  lyrics?: Lyrics | null; // null: looked for and none found (or removed)
}

// A line of lyrics. time is in the song's own seconds; -1 until an unsynced line is timed.
export interface LyricLine {
  time: number;
  text: string;
}

export interface Lyrics {
  lines: LyricLine[];
  synced: boolean;
  origin: "lrclib" | "pasted";
  instrumental?: boolean;
  title?: string;
  artist?: string;
  offset: number; // seconds added to every line, to line LRCLIB's timing up with this file
}

// A note for building the choreography, pinned to a count or a lyric. Like everything placed in time, it points at a
// moment in an original song, so it stays put when the cut changes.
export interface Note {
  id: string;
  sourceId: string;
  songTime: number;
  on: "count" | "lyric";
  text: string;
  author: string;
  createdAt: number;
  updatedAt: number;
}

// A piece of a song placed on the timeline.
export interface Clip {
  id: string;
  sourceId: string;
  track: number; // row, from 0
  start: number; // where it starts on the timeline, seconds
  in: number; // where in the song it starts, seconds
  out: number; // where in the song it ends, seconds
  gainDb: number;
  normalize: boolean;
  muffle: boolean;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
}

export interface EqSettings {
  preset: string;
  gains: number[]; // dB, one per band in eq.ts
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  stage: StageId;
  countsPerPhrase: CountsPerPhrase;
  sources: Source[];
  clips: Clip[];
  trackCount: number;
  eq: EqSettings;
  masterGainDb: number;
  notes: Note[];
}

// The most audio a project can hold, so times always fit in m:ss (99:59).
export const MAX_TOTAL_SECONDS = 99 * 60 + 59;
