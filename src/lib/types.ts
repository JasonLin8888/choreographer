// The shape of a saved dance project. Everything here is plain JSON, saved in the browser (see storage.ts); the audio
// files themselves are saved separately, keyed by Source.fileKey.

export type StageId = "music" | "cut" | "notes" | "record" | "demo" | "blocking" | "rehearsal" | "final";

export const stages: { id: StageId; label: string }[] = [
  { id: "music", label: "Music" },
  { id: "cut", label: "Music cut" },
  { id: "notes", label: "Notes" },
  { id: "record", label: "Record" },
  { id: "demo", label: "Demo" },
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
  bpmSource: "detected" | "manual" | "tapped";
  // "Not now" on the lyrics' count suggestion: which suggestion was turned down, for which counts. It shows again only
  // if the counts or the suggestion change (new lyrics, a new tempo).
  phraseDeclined?: string;
  // The part of the song to use, set in the trimmer on the Music page. A song added to the cut starts out trimmed to it.
  trimIn?: number;
  trimOut?: number;
  driveId?: string; // the song file saved in the dance's Drive folder
  rmsDb: number; // loudness, for normalizing
  peakDb: number;
  lyrics?: Lyrics | null; // null: looked for and none found (or removed)
}

// A line of lyrics. time is in the song's own seconds; -1 until an unsynced line is timed.
export interface LyricLine {
  time: number;
  text: string;
  words?: WordTimes; // when each word was sung (karaoke), found by listening or tapped
}

// When each part of a lyric line is sung: one [start, end] per part of karaokeParts(text), in the song's own seconds
// like LyricLine.time (so the lyrics' offset applies to them too). Only used while the line's text is still `text`.
export interface WordTimes {
  text: string;
  times: [number, number][];
  by: "heard" | "tapped";
}

export interface Lyrics {
  lines: LyricLine[];
  synced: boolean;
  origin: "lrclib" | "pasted";
  instrumental?: boolean;
  title?: string;
  artist?: string;
  offset: number; // seconds added to every line, to line LRCLIB's timing up with this file
  translation?: string[]; // a translation pasted in by the choreographer, one per line, matched to `lines` in order
  checked?: boolean; // the choreographer has checked the timing (or said it's fine)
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
  // A note written on a take stays on that take (shown with it, and in Notes under "Take notes") until it's pinned to
  // the plan, which shows it in Notes and on the recording prompter. Notes made elsewhere are always in the plan.
  takeOnly?: boolean;
  endSongTime?: number; // a note that covers a stretch of the music: where it ends (same song as songTime)
  // A note on footage after the music ended (the recording kept going): the take's own seconds. It has no count, so it
  // stays on its take.
  takeTime?: number;
  suggestedBy?: string; // a suggestion from an assistant choreographer (their email), waiting for the owner to approve
  part?: Part; // who does it: missing (or empty) means everyone
  ai?: boolean; // an idea from Groovy's assistant choreographer (author "Groovy (AI)"), added by the choreographer
  replies?: Reply[]; // a thread under the note (Groovy's AI replies, and people's)
  layerId?: string; // the layer (parallel choreography) it's for; missing means every layer
}

// Who a note is for: groups and/or chosen dancers (see parts.ts). Empty means everyone.
export interface Part {
  groupIds: string[];
  dancerIds: string[];
}

// A ripple (canon): the same move passed down a line of dancers, each starting a little after the one before. Pinned
// like a note to the moment in a song when the first dancer goes; each next dancer starts gapBeats later.
export interface Ripple {
  id: string;
  sourceId: string;
  songTime: number;
  dancerIds: string[]; // in the order they go
  gapBeats: number; // 1 (a count), 0.5 (an "and") or 2
  text: string; // the move
  author: string;
  createdAt: number;
  updatedAt: number;
}

// How a fade changes the volume. even: a steady rate. smooth: gentle at both ends (an S-curve). quick: most of the
// change right away. late: most of the change at the end.
export type FadeShape = "even" | "smooth" | "quick" | "late";

// A piece of a song placed on the timeline, or a stretch of silence (silence: true, sourceId "silence", in 0, out its
// length).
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
  fadeInShape?: FadeShape; // even when missing
  fadeOutShape?: FadeShape;
  fadeInFrom?: number; // the volume a fade-in starts at, 0 to 1 (0 when missing)
  fadeOutTo?: number; // the volume a fade-out ends at, 0 to 1 (0 when missing)
  silence?: boolean;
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
  cutLimit?: number; // seconds the cut should fit in (3 or 5 minutes); 180 when missing
  countsChecked?: boolean; // the choreographer has answered "Do you want to check the counts?"
  lyricsChecked?: boolean; // the choreographer skipped (or finished) "Check the lyrics" on the Notes page
  eq: EqSettings;
  masterGainDb: number;
  notes: Note[];
  suggestions?: Note[]; // assistants' suggested notes, waiting for approval (shared dances only)
  dancers: Dancer[];
  groups?: Group[]; // named groups of dancers, for tagging several at once
  ripples?: Ripple[]; // ripples (canons) made in Notes
  aiReplies?: boolean; // Groovy (AI) replies to new comments and notes; on when missing
  aiSince?: number; // when Groovy started replying: only comments and notes made after this get a reply
  formations: Formation[];
  stageSize?: { width: number; depth: number }; // Blocking's stage, in grid squares; 16 wide by 10 deep when missing
  takes: Take[];
  videoClips?: VideoClip[]; // the best parts of takes, marked in Record
  demos?: Demo[]; // demos put together from takes and clips (the Demo page)
  layers?: Layer[]; // choreographies running at the same time on the music (none: one choreography)
  comments: Comment[];
  edit: FinalEdit | null;
  drive: DriveLink | null;
  ownerEmail?: string; // the Google account that made the dance (dances are kept per account)
  ownFolder?: { id: string; name: string }; // where the app saves songs and videos when no troupe folder is linked
  share?: ShareInfo | null; // set when the dance is shared (kept in Firebase; this browser keeps a copy)
}

// Who can do what in a shared dance. owner: the choreographer who shared it. co: a co-choreographer (edits everything).
// assistant: an assistant choreographer (comments, and suggests notes for the owner to approve). dancer: sees
// the stages the owner allows, comments and replies. viewer: sees, doesn't comment.
export type Role = "owner" | "co" | "assistant" | "dancer" | "viewer";

export interface ShareInfo {
  role: Role; // this person's role
  owner: string; // the owner's name
  dancersSee: StageId[]; // the stages dancers and viewers can open
  syncedAt: number; // when this copy last matched the shared dance (this browser only)
  open?: boolean; // shared with anyone besides the owner (every dance is online; most are private)
}

// The Google Drive folder a dance is linked to: where the troupe's rehearsal videos are. New videos there show up in
// Rehearsal on their own. Files are downloaded when they're opened and kept in the browser as a cache (fileKey).
export interface DriveLink {
  folderId: string;
  folderName: string;
  url?: string;
  // Where the app saves its files (songs, uploads, exports): a "Groovy" folder inside the linked folder (saveInside),
  // or a folder of its own in the person's Drive when Drive doesn't let them add to the linked folder.
  saveFolderId?: string;
  saveFolderName?: string;
  saveInside?: boolean;
  hidden: string[]; // Drive files taken out of the app, so they aren't added back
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
  kind?: "rehearsal" | "final"; // a rehearsal video (stage 6) or a final recording (stage 7); otherwise a take from Record
  synced: "recorded" | "auto" | "manual" | "unsynced";
  createdAt: number;
  driveId?: string; // the video in the dance's Drive folder
  folder?: string; // which folder inside the linked Drive folder it's in ("Rehearsal Videos / 10/24")
  layerId?: string; // the layer (parallel choreography) it was danced for
}

// A dancer in the piece. Their label on stage (initials) is worked out from the names, so it stays unique.
export interface Dancer {
  id: string;
  name: string;
  color: string;
}

// A named group of dancers ("Front line", "Girls"), to tag several at once in comments and notes.
export interface Group {
  id: string;
  name: string;
  dancerIds: string[];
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

// A drawing on a frame, in the video's own picture: x and y from 0 to 1 (left to right, top to bottom, unmirrored).
// A pen line is all its points; an arrow goes from its first point to its second; a circle fills the box between them.
export interface Mark {
  tool: "pen" | "arrow" | "circle";
  color: string;
  points: [number, number][];
}

export interface Reply {
  id: string;
  text: string;
  author: string;
  authorEmail?: string; // in a shared dance: who wrote it
  createdAt: number;
  ai?: boolean; // written by Groovy's assistant choreographer (AI), not a person
}

// A rehearsal comment, pinned to one frame of a video (`time`, seconds into it), optionally with a drawing on that
// frame. Its count comes from where the video is lined up with the music cut, so it's worked out when shown.
export interface Comment {
  id: string;
  takeId: string;
  time: number;
  text: string;
  author: string;
  authorEmail?: string; // in a shared dance: who wrote it
  createdAt: number;
  updatedAt: number;
  marks: Mark[];
  dancerIds: string[]; // dancers tagged with @Name, and groups (their ids) and "everyone" tagged the same way
  fixed: boolean;
  fixedBy?: string;
  replies: Reply[];
}

// A kept part of the final recording, in the video's own seconds. Parts are kept in order; what's between them is cut
// out (a stop, a restart). `start` is where in the music cut this part's video 0:00 falls, for when the dancers
// restarted the music; without it, the video's own line-up (Take.start) is used.
export interface Segment {
  id: string;
  in: number;
  out: number;
  start?: number;
}

// A color look: brightness, contrast, saturation and warmth, each from -1 to 1 (0 is unchanged).
export interface Look {
  preset: string;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
}

// Stage 7: the final video being edited.
export interface FinalEdit {
  takeId: string;
  segments: Segment[];
  sound: "music" | "video"; // the clean music cut in place of the phone's sound, or the video's own sound
  look: Look;
  effect?: Effect | null; // an effect that follows the dancers' bodies (none when missing)
}

// An effect drawn from the dancers' poses (found on this computer by MediaPipe; the poses aren't synced, only this).
export interface Effect {
  kind: "glow" | "trails" | "sparkles" | "connect";
  strength: number; // 0 to 1
  color: string; // a color, or "dancer" for a color per dancer
  from?: number; // the video's own seconds; missing: from the start
  to?: number; // missing: to the end
}

// A choreography running at the same time as others on the same music (a hip-hop group in front, floor work, a smooth
// group behind): its takes, clips, notes and demo tracks are tagged with it. It can belong to a group of dancers.
export interface Layer {
  id: string;
  name: string;
  color: string;
  groupId?: string;
}

// The best part of a take, marked in Record: just where it is (nothing is copied or re-encoded).
export interface VideoClip {
  id: string;
  takeId: string;
  in: number; // the take's own seconds
  out: number;
  name: string;
  note?: string;
  layerId?: string;
  createdAt: number;
}

// A box in the demo's picture: x, y, width and height as fractions of the frame (0 to 1).
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type LayoutPreset = "auto" | "pip" | "two-thirds" | "quad-center" | "custom";

// A layout chosen for a stretch of the demo (from, to: demo seconds). Without one, a stretch is laid out automatically.
// boxes and order are by item id; an item missing from them is placed automatically.
export interface DemoLayout {
  id: string;
  from: number;
  to: number;
  preset: LayoutPreset;
  boxes?: Record<string, Box>;
  lead?: string; // the piece that gets a preset's big spot (otherwise the top track's)
  order?: string[]; // which piece is in front, front first (otherwise smaller boxes go in front of bigger ones)
}

// A piece of video on a demo track. at: where it starts in the demo; synced: it sits where it was danced to the music
// (so it moves with the music track), and at is worked out from the take's line-up.
export interface DemoItem {
  id: string;
  takeId: string;
  clipId?: string;
  in: number; // the take's own seconds
  out: number;
  track: number; // 0 is the top track (drawn in front)
  at: number;
  synced: boolean;
  volume: number; // its own sound, 0 to 1
  muted?: boolean;
}

export type GapFill = "hold" | "black";

// A demo: video tracks over the music cut, shown as a split screen where clips overlap, exported as one video.
export interface Demo {
  id: string;
  name: string;
  musicAt: number; // where the music cut starts in the demo (later: someone talks first)
  items: DemoItem[];
  trackCount: number;
  trackLayers?: (string | null)[]; // each track's layer, by track number
  layouts: DemoLayout[];
  gapFill?: GapFill; // asked the first time there's a gap
  gapFills?: Record<string, GapFill>; // one gap's own choice, by its start (ms, as text)
  sound: "music" | "video" | "mix"; // the clean music cut, the videos' own sound, or both (music quieter underneath)
  musicVolume: number; // in the mix, 0 to 1
  aspect: "16:9" | "9:16" | "1:1";
  createdAt: number;
}
