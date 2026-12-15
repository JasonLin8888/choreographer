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
  takeId?: string; // written while watching this video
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
  dancers: Dancer[];
  formations: Formation[];
  takes: Take[];
}

// A video of the dance: recorded in the app (with the music recorded straight from the app) or uploaded. `start` is
// where in the music cut the video's first frame falls, so notes made while watching land on the right count.
export interface Take {
  id: string;
  name: string;
  fileKey: string;
  mime: string;
  duration: number;
  start: number; // timeline seconds at the video's 0:00
  origin: "recorded" | "uploaded";
  synced: "recorded" | "auto" | "manual" | "unsynced";
  createdAt: number;
}

// A dancer in the piece. Their label on stage (initials) is worked out from the names, so it stays unique.
export interface Dancer {
  id: string;
  name: string;
  color: string;
}

// Where a dancer stands, in stage units (see blocking.ts): x from stage center (negative is the audience's left),
// y from the front edge of the stage toward the back. A color here overrides the dancer's own color in this formation
// only, e.g. to show who does the left side or who comes in on which count of a canon.
export interface Spot {
  x: number;
  y: number;
  color?: string;
}

// A formation, pinned (like a note) to the moment in a song when dancers are set in it. They move into it over the
// transition's counts just before; null means the transition hasn't been timed yet.
export interface Formation {
  id: string;
  name: string;
  sourceId: string;
  songTime: number;
  transition: number | null;
  spots: Record<string, Spot>; // by dancer id; a dancer without a spot is offstage
}

// The most audio a project can hold, so times always fit in m:ss (99:59).
export const MAX_TOTAL_SECONDS = 99 * 60 + 59;
