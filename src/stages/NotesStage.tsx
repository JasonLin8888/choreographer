import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Transport, usePlayhead } from "../components/Transport";
import { engine } from "../lib/audio/engine";
import { authorFor, getAuthor, setAuthor } from "../lib/author";
import { activeClipAt, countAt, timelineDuration } from "../lib/counts";
import { bestMatch, karaokeParts, lyricsFromResult, searchLrclib, searchPhrase, singingTime, syllableSeconds } from "../lib/lyrics";
import { needsDictionary, romanizeLines } from "../lib/romanize";
import { useJump } from "../lib/jump";
import { blockAt, blockLabel, buildScript, lineAt, lyricBlockAt, momentLabel, placeNotes, songMomentAt, type Block, type PlacedNote, type ScriptLine } from "../lib/script";
import { useProject } from "../lib/store";
import { canEdit } from "../lib/cloud";
import { useGoogle } from "../lib/google/auth";
import type { CountsPerPhrase, Dancer, Note, Project } from "../lib/types";
import { isAbout, taggables, taggedIds } from "../lib/comments";
import { useMyDancer } from "../lib/me";
import { formatTime, uid, SPEEDS, speedLabel } from "../lib/util";
import { CountStrip } from "./notes/CountStrip";
import { LyricsPanel, type LyricsFocus } from "./notes/LyricsPanel";
import { LyricsCheck, needsCheck, songsToCheck } from "./notes/LyricsCheck";
import { LyricEditor } from "./notes/LyricEditor";
import { heardWordTimes } from "../lib/hearWords";
import { partFill } from "../lib/wordTiming";
import "./notes/notes.css";
import { DraftCard, NoteCard } from "./notes/NoteCard";
import { Info } from "../components/Info";
import { AskGroovy, WHAT_IT_SEES } from "../components/AskGroovy";

const NOTES_PROMPTS = ["Ideas for this 8-count", "Change levels / add floorwork", "More intricate hands", "A ripple here?", "Match the lyrics"];
import { startTour } from "../components/Tour";
import { useTour } from "../lib/tour";
import { lanes, partHas, partOf, placeRipples, type PlacedRipple } from "../lib/parts";
import { RippleCard } from "./notes/RippleCard";
import { RippleMaker } from "./notes/RippleMaker";
import type { Part, Ripple } from "../lib/types";
import { MOMENTS_INFO, MomentChips, useMusicIdeas, useMusicMap } from "../components/Moments";
import type { EightInfo } from "../lib/musicMap";
import { inLayer, useCurrentLayer } from "../lib/layers";
import { LayerBar } from "../components/Layers";

// Stage 3: notes for building the choreography. The music cut is laid out as a column of 8-counts with the lyrics sung
// in each, scrolling along with the music like Spotify's lyrics. Notes pinned to a count go in the left margin, notes
// pinned to a lyric in the right margin, like comments in Google Docs. The line being sung lights up word by word,
// like karaoke, and songs in Korean, Japanese or Chinese can show a romanized line and a pasted translation under each.

const NO_NOTES: PlacedNote[] = [];
const NO_RIPPLES: PlacedRipple[] = [];

// What each lyric line shows: the words as sung, a romanized line, a translation (any of them).
interface LyricView {
  original: boolean;
  romanized: boolean;
  translation: boolean;
}
const VIEW_KEY = "groovy.lyricView";
function savedView(): LyricView {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null") as LyricView | null;
    if (v && (v.original || v.romanized || v.translation)) return v;
  } catch { /* use the default */ }
  return { original: true, romanized: true, translation: true };
}

// A song's extra lines, by line (its place in lyrics.lines).
interface LineExtras {
  roman?: (string | null)[];
  trans?: string[];
}
const NO_EXTRAS = new Map<string, LineExtras>();

// The line being sung, and how far through it the singing is (0 to 1).
interface Karaoke {
  key: string;
  progress: number;
  fill?: number[]; // how far each part of the line's words is sung (0 to 1), when the line's words are timed
}

// Which line is being edited: the clip it's heard in, and its place in the song's lyrics.
interface EditingLine {
  clipId: string;
  index: number;
}

// Romanized lines for the songs in the cut, worked out when asked for (the libraries load only then). Kana are
// romanized at once; kanji wait for the Japanese dictionary.
function useRomanized(project: Project, on: boolean) {
  const [map, setMap] = useState(new Map<string, (string | null)[]>());
  const [dictionary, setDictionary] = useState(false);
  const songs = useMemo(() => {
    const used = new Set(project.clips.map((c) => c.sourceId));
    return project.sources.filter((s) => used.has(s.id) && s.lyrics?.lines.length).map((s) => ({ id: s.id, texts: s.lyrics!.lines.map((l) => l.text) }));
  }, [project.sources, project.clips]);
  const key = JSON.stringify(songs);
  useEffect(() => {
    if (!on || !songs.length) return;
    let live = true;
    void (async () => {
      const next = new Map<string, (string | null)[]>();
      for (const song of songs) next.set(song.id, await romanizeLines(song.texts, false));
      if (!live) return;
      setMap(new Map(next));
      const kanji = songs.filter((s) => needsDictionary(s.texts));
      if (!kanji.length) return;
      setDictionary(true);
      for (const song of kanji) next.set(song.id, await romanizeLines(song.texts, true));
      if (!live) return;
      setDictionary(false);
      setMap(new Map(next));
    })();
    return () => { live = false; };
  }, [on, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { roman: map, loadingDictionary: dictionary };
}

// The words of the line being sung, lit up as far as the singing has got.
function KaraokeText({ text, progress, fill }: { text: string; progress: number; fill?: number[] }) {
  const parts = useMemo(() => karaokeParts(text), [text]);
  // With word timing, each part fills by its own times; otherwise by its share of the line.
  const timed = fill?.length === parts.length;
  return (
    <span className="karaoke" style={{ "--p": progress } as React.CSSProperties}>
      {parts.map((part, i) => (
        <span key={i} style={(timed ? { "--p": fill![i], "--a": 0, "--d": 1 } : { "--a": part.from, "--d": Math.max(0.001, part.to - part.from) }) as unknown as React.CSSProperties}>{part.text}</span>
      ))}
    </span>
  );
}

const KEYS: [string, string][] = [
  ["Space", "Play / pause"],
  ["← →", "Back / forward 5 seconds"],
  ["N", "Note on the count at the playhead"],
  ["L", "Note on the lyric being sung"],
  ["E", "Edit the lyric being sung"],
  ["T", "Tap, while timing or lining up lyrics"],
  ["Esc", "Cancel a note or an edit"],
];

interface Draft {
  on: Note["on"];
  sourceId: string;
  songTime: number;
  time: number; // where in the cut it was started
}

function useEngineState() {
  const [, bump] = useState(0);
  useEffect(() => {
    const unsubscribe = engine.subscribe(() => bump((n) => n + 1));
    return () => { unsubscribe(); };
  }, []);
  return { rate: engine.rate, preparing: engine.preparing };
}

// "count 5", or "5 &" for the off-beat after it.
function countName(project: Project, sourceId: string, songTime: number) {
  const source = project.sources.find((s) => s.id === sourceId);
  if (!source) return "";
  const { count, offBeat } = countAt(source, songTime, project.countsPerPhrase);
  if (Math.abs(Math.abs(offBeat) - 0.5) < 0.15) return offBeat > 0 ? `${count} &` : `& before ${count}`;
  return `count ${count}`;
}

function anchorText(project: Project, block: Block | undefined, on: Note["on"], sourceId: string, songTime: number, line?: ScriptLine) {
  const where = block ? blockLabel(block, project.countsPerPhrase) : "";
  if (on === "lyric") {
    const words = line?.text || "♪";
    return `“${words.length > 60 ? `${words.slice(0, 57)}…` : words}”`;
  }
  return `${where} · ${countName(project, sourceId, songTime)}`;
}

// What this person may do with notes: editors change them; assistants suggest notes (and change their own suggestions);
// dancers and viewers only read.
interface Powers {
  edit: boolean;
  suggest: boolean;
  email: string;
}

interface RowProps {
  blocks: Block[];
  powers: Powers;
  tags: Dancer[];
  project: Project;
  block: Block;
  isNow: boolean;
  nowTime: number | null; // the playhead, only for the row it's in
  notes: PlacedNote[];
  draft: Draft | null;
  editingId: string | null;
  author: string;
  showSong: boolean;
  actions: RowActions;
  karaoke: Karaoke | null; // only for the row with the line being sung
  editingLine: EditingLine | null;
  view: LyricView;
  extras: Map<string, LineExtras>;
  tourLine: string | null; // the first lyric line, which the tutorial points at (its pencil shows while it does)
  ripples: PlacedRipple[];
  me: string | null; // the dancer this person is, in a shared dance
  tourRipple: boolean; // the 8-count whose ripple button the tutorial points at
  moment?: EightInfo; // ideas from the music for this 8-count (when shown)
}

interface RowActions {
  editLine: (line: EditingLine | null) => void;
  seek: (time: number) => void;
  addNote: (on: Note["on"], time: number) => void;
  saveDraft: (text: string, part?: Part | null) => void;
  cancelDraft: () => void;
  edit: (id: string | null) => void;
  saveEdit: (id: string, text: string, part?: Part | null) => void;
  ripple: (block: Block, placed?: PlacedRipple) => void;
  removeRipple: (id: string) => void;
  remove: (id: string) => void;
  approve: (id: string) => void;
  pin: (id: string) => void;
  setLayer: (id: string, layerId: string | undefined) => void;
  openTake: (note: Note, time: number) => void;
}

const ScriptRow = memo(function ScriptRow({ blocks, powers, tags, project, block, isNow, nowTime, notes, draft, editingId, author, showSong, actions, karaoke, editingLine, view, extras, tourLine, ripples, me, tourRipple, moment }: RowProps) {
  const n = project.countsPerPhrase;
  const nowBeat = nowTime === null ? -1 : block.beats.reduce((found, beat, i) => (beat.time <= nowTime + 0.03 ? i : found), -1);
  const source = project.sources.find((s) => s.id === block.clip.sourceId);
  const noteBeats = new Set(notes.filter((p) => p.note.on === "count").map((p) => block.beats.reduce((best, beat, i) => (Math.abs(beat.time - p.time) < Math.abs(block.beats[best].time - p.time) ? i : best), 0)));
  const noteLines = new Set(notes.filter((p) => p.note.on === "lyric").map((p) => p.lineKey));
  const draftLine = draft?.on === "lyric" ? block.lines.filter((l) => l.time <= draft.time + 0.05).pop() : undefined;

  const card = (p: PlacedNote) => {
    const suggestion = Boolean(p.note.suggestedBy);
    const mine = suggestion && p.note.suggestedBy === powers.email;
    return (
    <NoteCard
      key={`${p.note.id}:${p.time}`}
      note={p.note}
      canChange={suggestion ? mine : powers.edit}
      tags={tags}
      onApprove={suggestion && powers.edit ? () => actions.approve(p.note.id) : undefined}
      anchor={anchorText(project, block, p.note.on, p.note.sourceId, p.note.songTime, block.lines.find((l) => l.key === p.lineKey))}
      repeat={p.repeat}
      from={p.note.takeId ? project.takes.find((t) => t.id === p.note.takeId)?.name : undefined}
      onFrom={p.note.takeId && project.takes.some((t) => t.id === p.note.takeId) ? () => actions.openTake(p.note, p.time) : undefined}
      onPin={p.note.takeId && powers.edit ? () => actions.pin(p.note.id) : undefined}
      layers={project.layers}
      onLayer={(l) => actions.setLayer(p.note.id, l)}
      until={p.end !== undefined ? momentLabel(blocks, project.countsPerPhrase, p.end) : undefined}
      active={nowTime !== null && Math.abs(nowTime - p.time) < 0.6}
      editing={editingId === p.note.id}
      onSeek={() => actions.seek(p.time)}
      onEdit={() => actions.edit(p.note.id)}
      onDelete={() => actions.remove(p.note.id)}
      onSave={(text, part) => actions.saveEdit(p.note.id, text, part)}
      onCancel={() => actions.edit(null)}
      cast={powers.edit && project.dancers.length ? project : undefined}
    />
    );
  };
  const draftCard = (on: Note["on"]) =>
    draft?.on === on && <DraftCard key={`${draft.sourceId}:${draft.songTime}`} suggest={powers.suggest} author={author} on={on} anchor={anchorText(project, block, on, draft.sourceId, draft.songTime, draftLine)} onSave={actions.saveDraft} onCancel={actions.cancelDraft} cast={project.dancers.length ? project : undefined} />;
  // Notes on counts go in lanes by part (everyone, then each group or set of dancers), with the 8-count's ripples.
  const countNotes = notes.filter((p) => p.note.on === "count");
  const countLanes = lanes(countNotes, (p) => p.note, project);
  const plain = !ripples.length && countLanes.every((l) => !l.part);

  return (
    <section className={`script-row${isNow ? " is-now" : ""}`} data-block={block.key}>
      <div className="note-col note-col-count">
        {plain ? countNotes.map(card) : countLanes.map((lane) => (
          <div key={lane.key} className="part-lane" style={{ "--part": lane.color } as React.CSSProperties}>
            <span className="part-lane-label">{lane.label}</span>
            {lane.items.map(card)}
          </div>
        ))}
        {ripples.map((r) => (
          <RippleCard key={`${r.ripple.id}:${r.time}`} ripple={r.ripple} project={project} repeat={r.repeat} me={me} active={nowTime !== null && nowTime >= r.time - 0.1 && nowTime < r.time + (r.ripple.dancerIds.length * r.ripple.gapBeats + 1) * (block.beats.length > 1 ? block.beats[1].time - block.beats[0].time : 0.5)} canChange={powers.edit} onSeek={() => actions.seek(r.time)} onEdit={() => actions.ripple(block, r)} onDelete={() => actions.removeRipple(r.ripple.id)} />
        ))}
        {draftCard("count")}
      </div>

      <div className="block">
        {showSong && source && <p className="block-song"><Icon name="music" size={13} /> {source.name}</p>}
        <header className="block-head">
          <span className="block-label">{blockLabel(block, n)}</span>
          <span className="block-head-end">
            {powers.edit && project.dancers.length > 1 && block.beats.length > 0 && <button className="block-ripple" data-tour={tourRipple ? "notes-ripple" : undefined} title="Make a ripple: one move passed down a line of dancers" onClick={() => actions.ripple(block)}><Icon name="follow" size={13} /> Ripple</button>}
            <button className="block-time" onClick={() => actions.seek(block.start)}>{formatTime(block.start)}</button>
          </span>
        </header>
        {moment && <MomentChips info={moment} />}
        <div className="counts" data-tour="notes-counts" style={{ gridTemplateColumns: `repeat(${Math.max(n, block.beats.length)}, 1fr)` }}>
          {block.beats.map((beat, i) => (
            <button
              key={i}
              className={`count-cell${beat.count === 1 ? " one" : ""}${i === nowBeat ? " is-now" : ""}${noteBeats.has(i) ? " has-note" : ""}`}
              title={`Go to ${beat.count} (double-click to add a note)`}
              onClick={() => actions.seek(beat.time)}
              onDoubleClick={() => (powers.edit || powers.suggest) && actions.addNote("count", beat.time)}
            >
              {beat.count}
            </button>
          ))}
        </div>
        {block.lines.length > 0 && (
          <ol className="lyric-lines">
            {block.lines.map((line) => {
              if (editingLine && editingLine.clipId === block.clip.id && editingLine.index === line.index) {
                return (
                  <li key={line.key} className="lyric-line is-editing">
                    <LyricEditor line={line} onMoved={(index) => actions.editLine({ clipId: block.clip.id, index })} onClose={() => actions.editLine(null)} />
                  </li>
                );
              }
              const now = karaoke?.key === line.key;
              const more = extras.get(line.sourceId);
              const roman = view.romanized ? more?.roman?.[line.index] : null;
              const translation = view.translation ? more?.trans?.[line.index] : null;
              // With the original words hidden, the romanized line takes their place.
              const main = view.original || !roman ? line.text : roman;
              const showMain = view.original || Boolean(roman) || !translation;
              return (
                <li key={line.key} data-tour={line.key === tourLine ? "notes-line" : undefined} className={`lyric-line${now ? " is-now" : ""}${noteLines.has(line.key) ? " has-note" : ""}${line.carried ? " carried" : ""}${!line.text ? " gap" : ""}`}>
                  <button
                    className="lyric-text"
                    title="Click to play from here · double-click to add a note"
                    onClick={() => actions.seek(line.time)}
                    onDoubleClick={() => (powers.edit || powers.suggest) && actions.addNote("lyric", line.time)}
                  >
                    {showMain && <span className="lyric-main">{now && main ? <KaraokeText text={main} progress={karaoke!.progress} fill={main === line.text ? karaoke!.fill : undefined} /> : main || "♪"}</span>}
                    {view.original && roman && <span className="lyric-roman">{roman}</span>}
                    {translation && <span className="lyric-translation">{translation}</span>}
                  </button>
                  {powers.edit && line.text !== undefined && (
                    <button className="lyric-add lyric-edit" data-tour={line.key === tourLine ? "notes-pencil" : undefined} title="Edit this line: its words and where it starts (E for the line being sung)" aria-label="Edit this lyric line" onClick={() => actions.editLine({ clipId: block.clip.id, index: line.index })}>
                      <Icon name="pencil" size={13} />
                    </button>
                  )}
                  {(powers.edit || powers.suggest) && (
                    <button className="lyric-add" title={`${powers.suggest ? "Suggest" : "Add"} a note on this lyric (L for the line being sung)`} aria-label="Add a note on this lyric" onClick={() => actions.addNote("lyric", line.time)}>
                      <Icon name="plus" size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="note-col note-col-lyric">
        {notes.filter((p) => p.note.on === "lyric").map(card)}
        {draftCard("lyric")}
      </div>
    </section>
  );
});

export default function NotesStage({ onNext, onEditCut }: { onNext: () => void; onEditCut: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit, update } = useProject.getState();
  const { position, playing } = usePlayhead();
  const { rate, preparing } = useEngineState();
  const [author, setAuthorState] = useState(getAuthor);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [lookup, setLookup] = useState<string | null>(null);
  const [lyricsFocus, setLyricsFocus] = useState<LyricsFocus | null>(null);
  const [editingLine, setEditingLine] = useState<EditingLine | null>(null);
  const [view, setViewState] = useState(savedView);
  const setView = (next: LyricView) => {
    if (!next.original && !next.romanized && !next.translation) return; // keep at least one
    setViewState(next);
    localStorage.setItem(VIEW_KEY, JSON.stringify(next));
  };
  const [keysOpen, setKeysOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const latest = useRef(project);
  latest.current = project;
  const duration = timelineDuration(project);

  // Decode the songs (if this is the first stage opened) and go back to normal speed on the way out.
  useEffect(() => {
    project.sources.forEach((s) => void engine.load(s));
    return () => engine.setRate(latest.current, 1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const role = project.share?.role ?? null;
  const email = useGoogle((s) => s.session?.user.email.toLowerCase() ?? "");
  const powers = useMemo<Powers>(() => ({ edit: canEdit(role), suggest: role === "assistant", email }), [role, email]);
  const powersRef = useRef(powers);
  powersRef.current = powers;
  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const ideasOn = useMusicIdeas((s) => s.on);
  const musicMap = useMusicMap(project, ideasOn);
  const moments = useMemo(() => new Map((musicMap ?? []).map((m) => [m.key, m] as const)), [musicMap]);
  // Notes can tag dancers, groups and everyone (@Name). A dancer can show only the notes about them.
  const tags = useMemo(() => taggables(project), [project.dancers, project.groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const [myDancer] = useMyDancer();
  const [aboutMe, setAboutMe] = useState(role === "dancer");
  // Notes written on takes and not pinned yet are hidden unless asked for.
  const [withTakeNotes, setWithTakeNotes] = useState(false);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;
  const takeNoteCount = project.notes.filter((n) => n.takeOnly && n.takeTime === undefined).length;
  const onlyMine = aboutMe && myDancer;
  const [layer] = useCurrentLayer();
  const layerRef = useRef(layer);
  layerRef.current = layer;
  // Suggested notes show in place too, marked as suggestions.
  const { placed, outside } = useMemo(() => {
    let notes = project.suggestions?.length ? [...project.notes, ...project.suggestions] : project.notes;
    if (layer) notes = notes.filter((n) => inLayer(layer, n));
    if (onlyMine) notes = notes.filter((n) => {
      const part = partOf(n, project);
      return part ? partHas(part, onlyMine, project) : isAbout(taggedIds(n.text, tags), onlyMine, project.groups);
    });
    return placeNotes(notes === project.notes ? project : { ...project, notes }, blocks, withTakeNotes ? "all" : "none");
  }, [project, blocks, onlyMine, tags, withTakeNotes, layer]);
  const ripplesPlaced = useMemo(() => {
    const all = placeRipples(project, blocks);
    return onlyMine ? { placed: all.placed.filter((r) => r.ripple.dancerIds.includes(onlyMine)), outside: all.outside } : all;
  }, [project, blocks, onlyMine]);
  const ripplesByBlock = useMemo(() => {
    const map = new Map<string, PlacedRipple[]>();
    for (const r of ripplesPlaced.placed) map.set(r.blockKey, [...(map.get(r.blockKey) ?? []), r]);
    return map;
  }, [ripplesPlaced]);
  const tourRippleBlock = blocks.find((b) => b.number !== null)?.key;
  const [rippleFor, setRippleFor] = useState<{ block: Block; placed?: PlacedRipple } | null>(null);
  const waiting = project.suggestions?.length ?? 0;
  const notesByBlock = useMemo(() => {
    const map = new Map<string, PlacedNote[]>();
    for (const p of placed) map.set(p.blockKey, [...(map.get(p.blockKey) ?? []), p]);
    return map;
  }, [placed]);
  // What's heard now: while playing, the speakers (Bluetooth headphones especially) are a moment behind the app, so
  // the counts and lyrics light up with what's heard, not what's been sent out.
  const heard = playing ? Math.max(0, position - engine.latency()) : position;
  const nowBlock = blockAt(blocks, heard);
  const allLines = useMemo(() => blocks.flatMap((b) => b.lines), [blocks]);
  const lineBlock = useMemo(() => new Map(blocks.flatMap((b) => b.lines.map((l) => [l.key, b.key] as const))), [blocks]);
  const nowLine = lineAt(allLines, heard);
  const karaoke: Karaoke | null = nowLine ? { key: nowLine.key, progress: Math.min(1, Math.max(0, (heard - nowLine.time) / singingTime(nowLine.text, nowLine.end - nowLine.time, syllableSeconds(project.sources.find((s) => s.id === nowLine.sourceId)?.lyrics)))) } : null;
  // Words timed by listening or tapping light up as they're sung.
  const nowSource = nowLine ? project.sources.find((s) => s.id === nowLine.sourceId) : undefined;
  const nowWords = nowLine && nowSource?.lyrics?.lines[nowLine.index] ? heardWordTimes(nowSource.lyrics, nowSource.lyrics.lines[nowLine.index]) : null;
  if (karaoke && nowLine && nowWords) {
    const moment = songMomentAt(project, heard);
    const at = moment?.sourceId === nowLine.sourceId ? moment.songTime : nowLine.songTime + (heard - nowLine.time);
    karaoke.fill = partFill(nowWords, at);
  }
  const karaokeBlock = nowLine ? lineBlock.get(nowLine.key) : undefined;
  const tourLine = useMemo(() => allLines.find((l) => l.text)?.key ?? null, [allLines]);

  const { roman, loadingDictionary } = useRomanized(project, view.romanized);
  const extras = useMemo(() => {
    if (!view.romanized && !view.translation) return NO_EXTRAS;
    const map = new Map<string, LineExtras>();
    for (const s of project.sources) map.set(s.id, { roman: roman.get(s.id), trans: s.lyrics?.translation });
    return map;
  }, [project.sources, roman, view.romanized, view.translation]);

  // Look up lyrics for songs in the cut that haven't been looked up yet. Each song is looked up once per visit; a song
  // only takes the result if it still has no lyrics, so a late answer never overwrites lyrics chosen meanwhile.
  const looked = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const used = new Set(project.clips.map((c) => c.sourceId));
    const todo = project.sources.filter((s) => used.has(s.id) && s.lyrics === undefined && !looked.current.has(s.id));
    if (!todo.length) return;
    todo.forEach((s) => looked.current.add(s.id));
    void (async () => {
      setLookup(`Looking up lyrics for ${todo.length === 1 ? todo[0].name : `${todo.length} songs`}…`);
      let failed = false;
      for (const source of todo) {
        try {
          const match = bestMatch(await searchLrclib(searchPhrase(source)), source.duration);
          if (!mounted.current) return;
          update((p) => ({ ...p, sources: p.sources.map((s) => (s.id === source.id && s.lyrics === undefined ? { ...s, lyrics: match ? lyricsFromResult(match) : null } : s)) }));
        } catch {
          failed = true;
          looked.current.delete(source.id); // try again next visit
        }
      }
      if (mounted.current) setLookup(failed ? "Couldn't reach LRCLIB to look up lyrics. You can search again or paste them in Lyrics." : null);
    })();
  }, [project.sources, project.clips, update]);

  // Follow the music: keep the current 8-count in the middle while playing.
  useEffect(() => {
    if (!follow || !playing || !nowBlock) return;
    const row = scroller.current?.querySelector<HTMLElement>(`[data-block="${CSS.escape(nowBlock.key)}"]`);
    row?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [nowBlock?.key, follow, playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = useCallback((time: number) => engine.seek(latest.current, time), []);

  const addNote = useCallback((on: Note["on"], time: number) => {
    if (!powersRef.current.edit && !powersRef.current.suggest) return;
    const moment = songMomentAt(latest.current, time + 1e-3);
    if (!moment) return;
    setEditingId(null);
    setDraft({ on, time, ...moment });
  }, []);

  // A note on the lyric being sung always goes with the lyrics (on the right), pinned to the start of the line, even
  // when the line began in the 8-count before. Between lines it's pinned to the playhead.
  const addLyricNote = useCallback(() => {
    const p = latest.current;
    const at = engine.playing ? Math.max(0, engine.position() - engine.latency()) : engine.position();
    const lines = buildScript(p).flatMap((b) => b.lines);
    const line = lineAt(lines, at);
    addNote("lyric", line ? line.time : at);
  }, [addNote]);

  // Edit the words of the line being sung.
  const editLineNow = useCallback(() => {
    if (!powersRef.current.edit) return;
    const p = latest.current;
    const at = engine.playing ? Math.max(0, engine.position() - engine.latency()) : engine.position();
    const line = lineAt(buildScript(p).flatMap((b) => b.lines), at);
    if (!line) return;
    const clip = activeClipAt(p, line.time + 1e-4);
    if (!clip) return;
    engine.pause();
    setDraft(null);
    setEditingLine({ clipId: clip.id, index: line.index });
  }, []);

  // A new note (or a line being edited) may be in another 8-count than the one in view: bring it into view.
  useEffect(() => {
    if (!draft && !editingLine) return;
    const frame = requestAnimationFrame(() => scroller.current?.querySelector(".note-draft, .lyric-editor")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    return () => cancelAnimationFrame(frame);
  }, [draft, editingLine]);

  const authorRef = useRef(author);
  authorRef.current = author;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const actions = useMemo<RowActions>(() => ({
    editLine: (line) => { if (line) setDraft(null); setEditingLine(line); },
    seek,
    addNote,
    ripple: (block, placed) => { setDraft(null); setRippleFor({ block, placed }); },
    removeRipple: (id) => commit((p) => ({ ...p, ripples: (p.ripples ?? []).filter((r) => r.id !== id) })),
    saveDraft: (text, part) => {
      const d = draftRef.current;
      if (!d) return;
      const now = Date.now();
      const note: Note = { id: uid("n_"), sourceId: d.sourceId, songTime: d.songTime, on: d.on, text, author: useProject.getState().project?.share ? authorFor(true) : authorRef.current.trim() || "Choreographer", createdAt: now, updatedAt: now, ...(part && d.on === "count" ? { part } : {}), ...(layerRef.current ? { layerId: layerRef.current } : {}) };
      // An assistant's note is a suggestion until the choreographer approves it.
      if (powersRef.current.suggest) commit((p) => ({ ...p, suggestions: [...(p.suggestions ?? []), { ...note, suggestedBy: powersRef.current.email }] }));
      else commit((p) => ({ ...p, notes: [...p.notes, note] }));
      setDraft(null);
    },
    cancelDraft: () => setDraft(null),
    edit: (id) => { setDraft(null); setEditingId(id); },
    saveEdit: (id, text, part) => {
      const change = (n: Note) => {
        if (n.id !== id) return n;
        if (part === undefined) return { ...n, text, updatedAt: Date.now() };
        const { part: _old, ...rest } = n;
        return { ...rest, text, updatedAt: Date.now(), ...(part ? { part } : {}) };
      };
      commit((p) => ({ ...p, notes: p.notes.map(change), suggestions: p.suggestions?.map(change) }));
      setEditingId(null);
    },
    remove: (id) => commit((p) => ({ ...p, notes: p.notes.filter((n) => n.id !== id), suggestions: p.suggestions?.filter((n) => n.id !== id) })),
    // Approving moves a suggestion into the notes, still with its author's name.
    approve: (id) => commit((p) => {
      const found = p.suggestions?.find((n) => n.id === id);
      if (!found) return p;
      const { suggestedBy: _s, ...note } = found;
      return { ...p, notes: [...p.notes, { ...note, updatedAt: Date.now() }], suggestions: p.suggestions!.filter((n) => n.id !== id) };
    }),
    setLayer: (id, layerId) => commit((p) => ({ ...p, notes: p.notes.map((n) => (n.id === id ? { ...n, layerId, updatedAt: Date.now() } : n)) })),
    pin: (id) => commit((p) => ({ ...p, notes: p.notes.map((n) => (n.id === id ? { ...n, takeOnly: n.takeOnly ? undefined : true, updatedAt: Date.now() } : n)) })),
    // "from Take 3": open Record on that take, at the moment the note was written.
    openTake: (note, time) => {
      const take = useProject.getState().project?.takes.find((t) => t.id === note.takeId);
      if (!take) return;
      useJump.getState().set({ takeId: take.id, time: Math.max(0, time - take.start) });
      onNextRef.current();
    },
  }), [seek, addNote, commit]);

  // Keys: space plays, N adds a note on the count at the playhead, L on the lyric being sung.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " ") {
        if (target?.closest("button")) return;
        e.preventDefault();
        engine.toggle(latest.current);
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        addNote("count", engine.position());
      } else if (e.key === "l" || e.key === "L") {
        e.preventDefault();
        addLyricNote();
      } else if (e.key === "e" || e.key === "E") {
        e.preventDefault();
        editLineNow();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (target?.closest("[role=slider], select")) return; // the seek bar moves itself
        e.preventDefault();
        seek(engine.position() + (e.key === "ArrowLeft" ? -5 : 5));
      } else if (e.key === "?") {
        setKeysOpen((open) => !open);
      } else if (e.key === "Escape") {
        setDraft(null);
        setKeysOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addNote, addLyricNote, editLineNow, seek]);

  // "Check the lyrics" when the page opens, once lyrics have been looked up, if a song needs it and the choreographer
  // hasn't skipped it for this dance.
  const [checkOpen, setCheckOpen] = useState(false);
  const [checking, setChecking] = useState<string | null>(null);
  const checkAsked = useRef(false);
  const lookingUp = Boolean(lookup?.startsWith("Looking"));
  useEffect(() => {
    if (checkAsked.current || !powers.edit || project.lyricsChecked || lookingUp) return;
    const songs = songsToCheck(project);
    if (songs.some((s) => s.lyrics === undefined && !lookup)) return; // not looked up yet
    checkAsked.current = true;
    if (songs.some(needsCheck)) setCheckOpen(true);
  }, [project, lookingUp, lookup, powers.edit]);

  // The tutorial waits for "Check the lyrics": if it started just before the pop-up opened, it's put away (not marked
  // seen), and it starts once the pop-up is closed.
  useEffect(() => {
    if ((checkOpen || checking || rippleFor) && useTour.getState().active?.id === "notes") useTour.setState({ active: null });
  }, [checkOpen, checking, rippleFor]);
  const tourAfterCheck = () => window.setTimeout(() => {
    const { seen, off, active } = useTour.getState();
    if (!off && !seen.notes && !active && !document.querySelector(".modal-backdrop")) startTour("notes");
  }, 500);

  const draftBlock = draft ? (draft.on === "lyric" ? lyricBlockAt : blockAt)(blocks, draft.time) : undefined;
  const lyricCount = project.sources.filter((s) => s.lyrics?.lines.some((l) => l.time >= 0) && project.clips.some((c) => c.sourceId === s.id)).length;
  const hasTranslation = project.sources.some((s) => s.lyrics?.translation?.some(Boolean));
  const songsInCut = new Set(project.clips.map((c) => c.sourceId)).size;
  const missingLyrics = project.sources.some((s) => s.lyrics === undefined && project.clips.some((c) => c.sourceId === s.id));
  const lookupNote = lookup && (missingLyrics || lookup.startsWith("Looking")) ? lookup : null;

  if (!project.clips.length) {
    return (
      <main className="stage empty-stage">
        <h1>Notes</h1>
        <p className="muted">Notes are pinned to the counts and lyrics of your music cut. Put some music on the timeline first.</p>
        <button className="btn btn-primary" onClick={onEditCut}>Go to the music cut</button>
      </main>
    );
  }

  return (
    <main className="stage notes-stage">
      <div className="toolbar">
        {/* In a shared dance, notes carry the Google account's name instead. */}
        {!project.share && (
          <label className="name-field">
            <span className="seg-label">Your name</span>
            <input value={author} placeholder="Shown on your notes" onChange={(e) => { setAuthorState(e.target.value); setAuthor(e.target.value); }} />
          </label>
        )}
        {(powers.edit || powers.suggest) && <>
          <button className="btn btn-sm" data-tour="notes-add" onClick={() => addNote("count", engine.position())} title={`${powers.suggest ? "Suggest" : "Add"} a note on the count at the playhead (N)`}><Icon name="note" size={15} /> {powers.suggest ? "Suggest on count" : "Note on count"} <kbd>N</kbd></button>
          <button className="btn btn-sm" onClick={addLyricNote} title={`${powers.suggest ? "Suggest" : "Add"} a note on the lyric being sung (L)`}><Icon name="note" size={15} /> {powers.suggest ? "Suggest on lyric" : "Note on lyric"} <kbd>L</kbd></button>
        </>}
        {(project.layers?.length ?? 0) > 0 && <LayerBar compact />}
        {takeNoteCount > 0 && <span className="row-tight" data-tour="notes-take-notes"><button className={`toggle${withTakeNotes ? " toggle-on" : ""}`} aria-pressed={withTakeNotes} onClick={() => setWithTakeNotes(!withTakeNotes)}>Take notes <span className="muted small">{takeNoteCount}</span></button><Info>Notes you wrote while watching takes that aren't pinned to the plan yet. Turn this on to see them here; pin one (the pin on its card) to keep it in the plan and on the prompter while recording.</Info></span>}
        {myDancer && (
          <button className={`toggle${aboutMe ? " toggle-on" : ""}`} aria-pressed={aboutMe} onClick={() => setAboutMe(!aboutMe)} title="Show only the notes that tag you, your group, or everyone">About me</button>
        )}
        {waiting > 0 && <span className="suggestion-count" title={powers.edit ? "Approve or turn down each one on its card" : "Waiting for the choreographer to approve"}>{waiting} suggestion{waiting > 1 ? "s" : ""} waiting</span>}
        {powers.edit && <span className="row-tight" data-tour="notes-count-in"><div className="seg" role="group" aria-label="Count in">
          <span className="seg-label">Count in</span>
          {([8, 6, 4] as CountsPerPhrase[]).map((c) => (
            <button key={c} aria-pressed={project.countsPerPhrase === c} onClick={() => commit((p) => ({ ...p, countsPerPhrase: c }))}>{c}s</button>
          ))}
        </div><Info>How many counts go in each row. Most songs dance in 8s; pick 6s for a waltz feel or 4s for shorter phrases.</Info></span>}
        {lyricCount > 0 && (
          <span className="row-tight" data-tour="notes-view"><div className="seg lyric-view" role="group" aria-label="Lyrics show">
            <span className="seg-label">Show</span>
            <button aria-pressed={view.original} title="The words as sung" onClick={() => setView({ ...view, original: !view.original })}>Original</button>
            <button aria-pressed={view.romanized} title="Korean, Japanese and Chinese lyrics in the Latin alphabet" onClick={() => setView({ ...view, romanized: !view.romanized })}>Romanized</button>
            <button aria-pressed={view.translation} title={hasTranslation ? "The translation you pasted in Lyrics" : "Paste a translation in Lyrics (Add translation) to show it here"} onClick={() => setView({ ...view, translation: !view.translation })}>Translation</button>
          </div><Info>Romanized spells Korean, Japanese and Chinese lyrics in English letters, so you can sing along. Translation shows one you pasted in Lyrics (Add translation).</Info></span>
        )}
        {view.romanized && loadingDictionary && <span className="toolbar-hint small working">Loading the Japanese dictionary to romanize kanji…</span>}
        <span className="row-tight"><AskGroovy task="ideas" at={heard} tour="notes-ask" prompts={NOTES_PROMPTS} /><Info>{WHAT_IT_SEES}</Info></span>
        <button className={`toggle${lyricsOpen ? " toggle-on" : ""}`} data-tour="notes-lyrics" aria-pressed={lyricsOpen} onClick={() => setLyricsOpen(!lyricsOpen)} title="Find, time, edit and translate the lyrics">
          <Icon name="lyrics" size={16} /> Lyrics <span className="muted small">{lyricCount}/{songsInCut}</span>
        </button>
        <span className="row-tight" data-tour="notes-follow"><button className={`toggle${follow ? " toggle-on" : ""}`} aria-pressed={follow} onClick={() => setFollow(!follow)} title="Keep the current count in view while playing">
          <Icon name="follow" size={16} /> Follow music
        </button><Info>While the music plays, the page scrolls so the 8-count you hear stays in the middle. Scrolling yourself turns it off; "Back to the music" turns it on again.</Info></span>
        <span className="row-tight" data-tour="notes-moments"><button className={`toggle${ideasOn ? " toggle-on" : ""}`} aria-pressed={ideasOn} onClick={() => useMusicIdeas.getState().set(!ideasOn)} title="Show ideas from the music on the 8-counts: where it builds, drops, goes quiet or sings an image">
          <Icon name="music" size={16} /> Ideas from the music
        </button><Info>{MOMENTS_INFO}</Info></span>
        {lookupNote && !lyricsOpen && <span className="toolbar-hint small working">{lookup}</span>}
        <div className="keys-help">
          <button className={`toggle${keysOpen ? " toggle-on" : ""}`} data-tour="notes-keys" aria-expanded={keysOpen} onClick={() => setKeysOpen(!keysOpen)} title="Keyboard shortcuts (?)">Keys <kbd>?</kbd></button>
          {keysOpen && (
            <div className="keys-pop" role="dialog" aria-label="Keyboard shortcuts">
              <ul>
                {KEYS.map(([key, what]) => <li key={key}><kbd>{key}</kbd><span>{what}</span></li>)}
              </ul>
            </div>
          )}
        </div>
      </div>

      <div className={`notes-body${lyricsOpen ? " with-panel" : ""}`}>
        <div
          className="script-scroll"
          ref={scroller}
          onWheel={() => playing && follow && setFollow(false)}
          onTouchMove={() => playing && follow && setFollow(false)}
        >
          <div className="script-cols" data-tour="notes-columns">
            <span data-tour="notes-parts">Notes on counts{project.dancers.length > 0 && <Info side="bottom" label="About parts">A note can be for everyone, a group or certain dancers: pick who under the note as you write it. Notes in an 8-count line up by who does them, so different people can do different moves at once.</Info>}</span>
            <span>Counts &amp; lyrics</span>
            <span>Notes on lyrics</span>
          </div>
          {blocks.map((block, i) => (
            <ScriptRow
              key={block.key}
              blocks={blocks}
              powers={powers}
              tags={tags}
              project={project}
              block={block}
              isNow={block === nowBlock}
              nowTime={block === nowBlock ? heard : null}
              karaoke={block.key === karaokeBlock ? karaoke : null}
              editingLine={editingLine}
              view={view}
              extras={extras}
              tourLine={tourLine}
              ripples={ripplesByBlock.get(block.key) ?? NO_RIPPLES}
              me={myDancer}
              tourRipple={block.key === tourRippleBlock}
              moment={moments.get(block.key)}
              notes={notesByBlock.get(block.key) ?? NO_NOTES}
              draft={draftBlock === block ? draft : null}
              editingId={editingId}
              author={project.share ? authorFor(true) : author.trim() || "Choreographer"}
              showSong={i === 0 || blocks[i - 1].clip.sourceId !== block.clip.sourceId}
              actions={actions}
            />
          ))}
          {(outside.length > 0 || ripplesPlaced.outside.length > 0) && (
            <section className="outside-notes">
              <h3>Notes on music that's no longer in the cut</h3>
              <p className="muted small">They're kept in case you put that part back.</p>
              <ul>
                {outside.map((note) => {
                  const source = project.sources.find((s) => s.id === note.sourceId);
                  return (
                    <li key={note.id}>
                      <span className="muted small">{source?.name} · {formatTime(note.songTime)}</span>
                      <span className="grow">{note.text}</span>
                      {(note.suggestedBy ? note.suggestedBy === powers.email || powers.edit : powers.edit) && <button className="icon-btn" aria-label="Delete note" onClick={() => actions.remove(note.id)}><Icon name="trash" size={15} /></button>}
                    </li>
                  );
                })}
                {ripplesPlaced.outside.map((r) => (
                  <li key={r.id}>
                    <span className="muted small">{project.sources.find((s) => s.id === r.sourceId)?.name} · {formatTime(r.songTime)}</span>
                    <span className="grow">Ripple: {r.text}</span>
                    {powers.edit && <button className="icon-btn" aria-label="Delete ripple" onClick={() => actions.removeRipple(r.id)}><Icon name="trash" size={15} /></button>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!follow && playing && (
            <button className="btn btn-sm btn-primary back-to-music" onClick={() => setFollow(true)}><Icon name="follow" size={15} /> Back to the music</button>
          )}
        </div>
        {lyricsOpen && <LyricsPanel project={project} lookup={lookupNote} focus={lyricsFocus} onClose={() => setLyricsOpen(false)} />}
      </div>

      {(checkOpen || checking) && (
        <LyricsCheck
          project={project}
          onOpen={(sourceId, mode) => {
            setCheckOpen(false);
            setLyricsOpen(true);
            setLyricsFocus({ sourceId, mode, n: Date.now() });
          }}
          onChecking={(id) => {
            setChecking(id);
            if (id) setFollow(true);
          }}
          onClose={(forGood) => {
            setCheckOpen(false);
            setChecking(null);
            if (forGood) commit((p) => ({ ...p, lyricsChecked: true }));
            tourAfterCheck();
          }}
        />
      )}

      {rippleFor && (
        <RippleMaker
          project={project}
          block={rippleFor.block}
          ripple={rippleFor.placed?.ripple}
          time={rippleFor.placed?.time}
          author={project.share ? authorFor(true) : author.trim() || "Choreographer"}
          onClose={() => setRippleFor(null)}
          onDelete={rippleFor.placed ? () => { actions.removeRipple(rippleFor.placed!.ripple.id); setRippleFor(null); } : undefined}
          onSave={(ripple: Ripple) => {
            commit((p) => {
              const list = p.ripples ?? [];
              return { ...p, ripples: list.some((r) => r.id === ripple.id) ? list.map((r) => (r.id === ripple.id ? ripple : r)) : [...list, ripple] };
            });
            setRippleFor(null);
          }}
        />
      )}

      <CountStrip blocks={blocks} notes={placed} position={heard} duration={duration} onSeek={seek} />

      <footer className="cut-footer">
        <Transport duration={duration} onToggle={() => engine.toggle(project)} onSeek={seek}>
          <div className="seg speed" data-tour="notes-speed" role="group" aria-label="Speed" title="Play slower to learn the moves (the pitch stays the same)">
            <span className="seg-label">{preparing ? "Preparing…" : "Speed"}</span>
            {SPEEDS.map((s) => (
              <button key={s} aria-pressed={rate === s} disabled={preparing} onClick={() => engine.setRate(project, s)}>{speedLabel(s)}</button>
            ))}
          </div>
        </Transport>
        <button className="btn btn-primary" onClick={onNext}>Record <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}
