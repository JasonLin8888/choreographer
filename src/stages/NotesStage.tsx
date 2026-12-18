import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Transport, usePlayhead } from "../components/Transport";
import { engine } from "../lib/audio/engine";
import { authorFor, getAuthor, setAuthor } from "../lib/author";
import { countAt, timelineDuration } from "../lib/counts";
import { bestMatch, lyricsFromResult, searchLrclib, searchPhrase } from "../lib/lyrics";
import { blockAt, blockLabel, buildScript, lineAt, placeNotes, songMomentAt, type Block, type PlacedNote, type ScriptLine } from "../lib/script";
import { useProject } from "../lib/store";
import { canEdit } from "../lib/cloud";
import { useGoogle } from "../lib/google/auth";
import type { CountsPerPhrase, Dancer, Note, Project } from "../lib/types";
import { isAbout, taggables, taggedIds } from "../lib/comments";
import { useMyDancer } from "../lib/me";
import { formatTime, uid } from "../lib/util";
import { CountStrip } from "./notes/CountStrip";
import { LyricsPanel } from "./notes/LyricsPanel";
import { DraftCard, NoteCard } from "./notes/NoteCard";

// Stage 3: notes for building the choreography. The music cut is laid out as a column of 8-counts with the lyrics sung
// in each, scrolling along with the music like Spotify's lyrics. Notes pinned to a count go in the left margin, notes
// pinned to a lyric in the right margin, like comments in Google Docs.

const SPEEDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
const NO_NOTES: PlacedNote[] = [];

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
}

interface RowActions {
  seek: (time: number) => void;
  addNote: (on: Note["on"], time: number) => void;
  saveDraft: (text: string) => void;
  cancelDraft: () => void;
  edit: (id: string | null) => void;
  saveEdit: (id: string, text: string) => void;
  remove: (id: string) => void;
  approve: (id: string) => void;
}

const ScriptRow = memo(function ScriptRow({ powers, tags, project, block, isNow, nowTime, notes, draft, editingId, author, showSong, actions }: RowProps) {
  const n = project.countsPerPhrase;
  const nowBeat = nowTime === null ? -1 : block.beats.reduce((found, beat, i) => (beat.time <= nowTime + 0.03 ? i : found), -1);
  const lineNow = nowTime === null ? undefined : lineAt(block.lines, nowTime);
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
      active={nowTime !== null && Math.abs(nowTime - p.time) < 0.6}
      editing={editingId === p.note.id}
      onSeek={() => actions.seek(p.time)}
      onEdit={() => actions.edit(p.note.id)}
      onDelete={() => actions.remove(p.note.id)}
      onSave={(text) => actions.saveEdit(p.note.id, text)}
      onCancel={() => actions.edit(null)}
    />
    );
  };
  const draftCard = (on: Note["on"]) =>
    draft?.on === on && <DraftCard suggest={powers.suggest} author={author} on={on} anchor={anchorText(project, block, on, draft.sourceId, draft.songTime, draftLine)} onSave={actions.saveDraft} onCancel={actions.cancelDraft} />;

  return (
    <section className={`script-row${isNow ? " is-now" : ""}`} data-block={block.key}>
      <div className="note-col note-col-count">
        {notes.filter((p) => p.note.on === "count").map(card)}
        {draftCard("count")}
      </div>

      <div className="block">
        {showSong && source && <p className="block-song"><Icon name="music" size={13} /> {source.name}</p>}
        <header className="block-head">
          <span className="block-label">{blockLabel(block, n)}</span>
          <button className="block-time" onClick={() => actions.seek(block.start)}>{formatTime(block.start)}</button>
        </header>
        <div className="counts" style={{ gridTemplateColumns: `repeat(${Math.max(n, block.beats.length)}, 1fr)` }}>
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
            {block.lines.map((line) => (
              <li key={line.key} className={`lyric-line${line === lineNow ? " is-now" : ""}${noteLines.has(line.key) ? " has-note" : ""}${line.carried ? " carried" : ""}${!line.text ? " gap" : ""}`}>
                <button className="lyric-text" onClick={() => actions.seek(line.time)} onDoubleClick={() => (powers.edit || powers.suggest) && actions.addNote("lyric", line.time)}>
                  {line.text || "♪"}
                </button>
                {(powers.edit || powers.suggest) && (
                  <button className="lyric-add" title={powers.suggest ? "Suggest a note on this lyric" : "Add a note on this lyric"} aria-label="Add a note on this lyric" onClick={() => actions.addNote("lyric", line.time)}>
                    <Icon name="plus" size={14} />
                  </button>
                )}
              </li>
            ))}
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
  // Notes can tag dancers, groups and everyone (@Name). A dancer can show only the notes about them.
  const tags = useMemo(() => taggables(project), [project.dancers, project.groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const [myDancer] = useMyDancer();
  const [aboutMe, setAboutMe] = useState(role === "dancer");
  const onlyMine = aboutMe && myDancer;
  // Suggested notes show in place too, marked as suggestions.
  const { placed, outside } = useMemo(() => {
    let notes = project.suggestions?.length ? [...project.notes, ...project.suggestions] : project.notes;
    if (onlyMine) notes = notes.filter((n) => isAbout(taggedIds(n.text, tags), onlyMine, project.groups));
    return placeNotes(notes === project.notes ? project : { ...project, notes }, blocks);
  }, [project, blocks, onlyMine, tags]);
  const waiting = project.suggestions?.length ?? 0;
  const notesByBlock = useMemo(() => {
    const map = new Map<string, PlacedNote[]>();
    for (const p of placed) map.set(p.blockKey, [...(map.get(p.blockKey) ?? []), p]);
    return map;
  }, [placed]);
  const nowBlock = blockAt(blocks, position);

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

  const authorRef = useRef(author);
  authorRef.current = author;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const actions = useMemo<RowActions>(() => ({
    seek,
    addNote,
    saveDraft: (text) => {
      const d = draftRef.current;
      if (!d) return;
      const now = Date.now();
      const note: Note = { id: uid("n_"), sourceId: d.sourceId, songTime: d.songTime, on: d.on, text, author: useProject.getState().project?.share ? authorFor(true) : authorRef.current.trim() || "Choreographer", createdAt: now, updatedAt: now };
      // An assistant's note is a suggestion until the choreographer approves it.
      if (powersRef.current.suggest) commit((p) => ({ ...p, suggestions: [...(p.suggestions ?? []), { ...note, suggestedBy: powersRef.current.email }] }));
      else commit((p) => ({ ...p, notes: [...p.notes, note] }));
      setDraft(null);
    },
    cancelDraft: () => setDraft(null),
    edit: (id) => { setDraft(null); setEditingId(id); },
    saveEdit: (id, text) => {
      const change = (n: Note) => (n.id === id ? { ...n, text, updatedAt: Date.now() } : n);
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
        const block = blockAt(blocks, engine.position());
        const line = block && lineAt(block.lines, engine.position());
        addNote(line ? "lyric" : "count", line ? line.time : engine.position());
      } else if (e.key === "Escape") setDraft(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [addNote, blocks]);

  const draftBlock = draft ? blockAt(blocks, draft.time) : undefined;
  const lyricCount = project.sources.filter((s) => s.lyrics?.synced && s.lyrics.lines.length && project.clips.some((c) => c.sourceId === s.id)).length;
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
          <button className="btn btn-sm" onClick={() => addNote("count", engine.position())} title={`${powers.suggest ? "Suggest" : "Add"} a note on the count at the playhead (N)`}><Icon name="note" size={15} /> {powers.suggest ? "Suggest on count" : "Note on count"} <kbd>N</kbd></button>
          <button className="btn btn-sm" onClick={() => { const b = blockAt(blocks, engine.position()); const l = b && lineAt(b.lines, engine.position()); addNote(l ? "lyric" : "count", l ? l.time : engine.position()); }} title={`${powers.suggest ? "Suggest" : "Add"} a note on the lyric being sung (L)`}><Icon name="note" size={15} /> {powers.suggest ? "Suggest on lyric" : "Note on lyric"} <kbd>L</kbd></button>
        </>}
        {myDancer && (
          <button className={`toggle${aboutMe ? " toggle-on" : ""}`} aria-pressed={aboutMe} onClick={() => setAboutMe(!aboutMe)} title="Show only the notes that tag you, your group, or everyone">About me</button>
        )}
        {waiting > 0 && <span className="suggestion-count" title={powers.edit ? "Approve or turn down each one on its card" : "Waiting for the choreographer to approve"}>{waiting} suggestion{waiting > 1 ? "s" : ""} waiting</span>}
        {powers.edit && <div className="seg" role="group" aria-label="Count in">
          <span className="seg-label">Count in</span>
          {([8, 6, 4] as CountsPerPhrase[]).map((c) => (
            <button key={c} aria-pressed={project.countsPerPhrase === c} onClick={() => commit((p) => ({ ...p, countsPerPhrase: c }))}>{c}s</button>
          ))}
        </div>}
        <button className={`toggle${lyricsOpen ? " toggle-on" : ""}`} aria-pressed={lyricsOpen} onClick={() => setLyricsOpen(!lyricsOpen)}>
          <Icon name="lyrics" size={16} /> Lyrics <span className="muted small">{lyricCount}/{songsInCut}</span>
        </button>
        <button className={`toggle${follow ? " toggle-on" : ""}`} aria-pressed={follow} onClick={() => setFollow(!follow)} title="Keep the current count in view while playing">
          <Icon name="follow" size={16} /> Follow music
        </button>
        {lookupNote && !lyricsOpen && <span className="toolbar-hint small working">{lookup}</span>}
      </div>

      <div className={`notes-body${lyricsOpen ? " with-panel" : ""}`}>
        <div
          className="script-scroll"
          ref={scroller}
          onWheel={() => playing && follow && setFollow(false)}
          onTouchMove={() => playing && follow && setFollow(false)}
        >
          <div className="script-cols" aria-hidden="true">
            <span>Notes on counts</span>
            <span>Counts &amp; lyrics</span>
            <span>Notes on lyrics</span>
          </div>
          {blocks.map((block, i) => (
            <ScriptRow
              key={block.key}
              powers={powers}
              tags={tags}
              project={project}
              block={block}
              isNow={block === nowBlock}
              nowTime={block === nowBlock ? position : null}
              notes={notesByBlock.get(block.key) ?? NO_NOTES}
              draft={draftBlock === block ? draft : null}
              editingId={editingId}
              author={project.share ? authorFor(true) : author.trim() || "Choreographer"}
              showSong={i === 0 || blocks[i - 1].clip.sourceId !== block.clip.sourceId}
              actions={actions}
            />
          ))}
          {outside.length > 0 && (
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
              </ul>
            </section>
          )}
          {!follow && playing && (
            <button className="btn btn-sm btn-primary back-to-music" onClick={() => setFollow(true)}><Icon name="follow" size={15} /> Back to the music</button>
          )}
        </div>
        {lyricsOpen && <LyricsPanel project={project} lookup={lookupNote} onClose={() => setLyricsOpen(false)} />}
      </div>

      <CountStrip blocks={blocks} notes={placed} position={position} duration={duration} onSeek={seek} />

      <footer className="cut-footer">
        <Transport duration={duration} onToggle={() => engine.toggle(project)} onSeek={seek}>
          <div className="seg speed" role="group" aria-label="Speed">
            <span className="seg-label">{preparing ? "Preparing…" : "Speed"}</span>
            {SPEEDS.map((s) => (
              <button key={s} aria-pressed={rate === s} disabled={preparing} onClick={() => engine.setRate(project, s)}>{s === 1 ? "1×" : `${s}`}</button>
            ))}
          </div>
        </Transport>
        <button className="btn btn-primary" onClick={onNext}>Record <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}
