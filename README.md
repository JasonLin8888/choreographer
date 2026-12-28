# Groovy

*Get groovy.* Software for a choreographer's whole process, from the music cut to the final recording. My final project for TDM 155AI (Fall 2026). (Internal names, like the repository and the browser's saved data, still say "choreographer".)

## Run it

```sh
pnpm install
pnpm dev
```

Then open the address it prints. Everything is saved in your browser (IndexedDB): no server. Google sign-in (for Drive) and Firebase need settings in `.env.local` (see `.env.example`): the OAuth client's ID and secret, a cookie key, and the Firebase web app's config. Without them, everything else works. `pnpm dev` also runs the sign-in server (`api/auth/`), which on Vercel runs as serverless functions.

## What works so far

1. **Home:** sign in with Google, then start a new dance (it needs a name) or reopen one at the stage you left it. Dances belong to the Google account that made them, and every dance is kept online (in Firebase, private until you share it), so it opens on any computer you sign in on; each browser also keeps a copy, so it works offline. A browser lists and opens only the signed-in account's dances (dances made before accounts go to the first account that signs in, and go online then). The app's files go into a "Groovy" folder inside the linked troupe folder, or "Groovy/<dance name>" in your own Drive, with a subfolder for each page: "Music" (songs), "Music cut" (the finished cut, saved with "Save the cut to Drive"), "Record" (takes, saved as they're recorded or uploaded), "Rehearsal" and "Final edit". Light or dark mode with the switch at the top right, remembered in the browser.
2. **Music:** upload songs (drag and drop or the Upload button), up to 99:59 in all. Each song's tempo and first beat are detected, and a trimmer opens for each new song: two knobbed handles on the whole song to keep the part you want. Hovering shows a grey line and the time; clicking moves the playhead, and a handle let go near the paused playhead snaps to it. Play/pause (Space), ±5 s (← →), speed 0.25×–2×, exact start and end boxes, paired −1 s/+1 s and −0.1 s/+0.1 s nudges, "Start/End at the playhead" ([ and ]), and "Hear the first/last 5 s". "Trim" on a song reopens it. A fold-out explains how to get a song file from Spotify, Apple Music or YouTube, since Groovy can't take links.
3. **Music cut**, in three steps (everything stays editable in every step):
   1. **Arrange:** click a song (a "clip") at the top to add it after the last one, or drag it. Clips make room for each other: dropping one between two pushes the later ones along and keeps their gaps. Drag a clip to the empty row below ("Drag a clip here to play it at the same time as another") to overlap it. Clicking a clip moves the playhead there. Split (S), duplicate (⌘D), copy/paste (⌘C/⌘V), remove (⌫). Each clip has a fade-in and fade-out (length chips, a slider or an exact number; a shape, Even/Smooth/Quick/Late, that plays when clicked) and can start or end at part volume, set with the dots on the clip or a % box. Silence clips go between songs. Quick buttons: line up end to end, 1 s gaps, 3 s gaps, fade every song (3 s, smooth).
   2. **Counts:** leaving step 1 asks "Do you want to check the counts?" (play with the counts, tap them myself, or skip). The ruler numbers the 8-counts straight through the cut, and a big count shows the count playing. The panel follows the song playing. "Tap 1 here" on its own row; Tempo (exact BPM box, counts too fast/slow); Timing (counts earlier/later by 0.02 s); 8s/6s/4s; speed 0.25×–2×.
   3. **Finish:** the cut's length against a 3:00 or 5:00 limit, or no limit. Save to Drive or download a WAV; EQ presets and master volume under "More". Undo/redo with ⌘Z / ⇧⌘Z; space plays and pauses.

4. **Notes:**
   - The cut laid out as a column of 8-counts (or 6s or 4s), numbered straight through the piece, with the lyrics sung in each. It scrolls along with the music like Spotify's lyrics ("Follow music"); click any count or lyric to jump there.
   - Notes pinned to a count go in the left margin, notes pinned to a lyric in the right margin, like comments in Google Docs, with your name on them. Double-click a count or lyric, use the + beside a lyric, or press N (count) or L (lyric) at the playhead while the music plays.
   - Lyrics are looked up on LRCLIB automatically (matching the song's length), or searched, pasted (plain or LRC), and nudged earlier or later. Plain lyrics can be timed by tapping T as each line starts.
   - Karaoke: the line being sung lights up word by word. "Time the words" listens to the song on this computer (Whisper small in the browser, about 250 MB the first time) and matches what it hears to the known lyrics, so held words and pauses light up on time; "Tap the words" times a line by hand at 0.25×–1×. Without word times, the speed is learned from the song's own line spacing.
   - Lyrics shown as the original, romanized (Korean, Japanese, Chinese) and/or a pasted translation; edited like text, one line or all at once.
   - The 8-counts follow the lyrics: Groovy suggests where count 1 is (and whether the tempo is double) from where the lines start; "Start an 8-count here" on any line; a line starting just before a count 1 goes in the 8-count it leads into.
   - Notes point at a moment in the original song, so they stay put when the cut changes; notes on parts cut out are kept in a list at the bottom.
   - Parts and ripples: a note on a count can be for everyone, a group or chosen dancers (picked under the note), and the notes of an 8-count line up in lanes by who does them. "Ripple" on an 8-count makes a canon: dancers in an order (left to right, center out… from where they stand in Blocking, or dragged), a gap (½, 1 or 2 counts) and a move; the card lists who goes on which count. Blocking rings each dancer in their part's color and pulses them as the ripple reaches them; Record shows each part, and a dancer's own part and ripple count stand out.
   - A count strip above the player shows the next few counts, and playback goes from 0.25× to 2× without changing pitch.

5. **Blocking** (first part):
   - Dancers: add them one by one or paste a list. Each has a color and is labeled on stage by initials (with extra letters when two would match, like arrangeus), with the full name underneath.
   - A stage seen from above, audience at the bottom, with a grid and numbered marks along the front (0 at center). Dancers waiting offstage stand in the wings.
   - Formations are set on a count (snapped to a count 1, or any count), and dancers move into each one over a set number of counts just before (2, 4, 8, 16, any number, or untimed). The formation bar under the stage shows where each one is set and how long each transition takes, and flags a transition that's longer than the time since the last formation.
   - Drag dancers (shift-click or drag a box to move several), nudge with the arrows, drag into the wings to take them offstage. Recolor dancers within one formation to show different choreography (left vs right side, canon entrances).
   - Play the music and watch dancers move between formations, at any speed from 0.25× to 2×.
6. **Blocking paths** (second part):
   - Planned paths: every transition is planned so dancers don't run into each other. Each dancer starts with a straight line; the longest moves are planned first, and anyone who'd come too close to someone curves to one side or starts a count or two later. Dashed lines on the stage show where each dancer goes. "Straight" turns planning off.
   - Transition check: lists pairs who still bump into each other (and when) and dancers who'd have to run (more than 1.5 squares a count). Clicking one picks those dancers and jumps there. The formation bar marks transitions with problems.
   - Least walking: swaps who stands in which spot so everyone (or the selected dancers) walks as little as possible from the formation before (the Hungarian algorithm).

7. **Record:**
   - Film yourself with the camera after a countdown (none, 3, 5 or 10 s, with beeps), starting at the playhead or from the top. The music is recorded straight from the app into the video, so takes sound clean and line up with the counts exactly; the microphone can be mixed in for counting out loud.
   - While recording, the screen shows the 8-count and count in big type, the lyric being sung and the next one, and the notes pinned to this 8-count and the next.
   - Or upload videos: each one is lined up with the music automatically by matching its sound to the cut (or by hand, a count or a tenth of a second at a time).
   - Watch takes mirrored, at 0.25× to 2×, with the same notes on screen, and press N or L to add a note on the count or lyric you're watching. Those notes stay on the take until pinned (the pin on the note), which puts them in the plan: in Notes (marked with the take's name, which opens that moment) and on the prompter while recording. "Ends here" makes a note cover a stretch. Notes on footage after the music ended stay on the take.
   - "Stop with the music" (off by default): otherwise recording continues past the end of the music until Stop, so improvising after the music is still filmed.
   - Takes from Drive: pick videos already in Google Drive; they're added and lined up like uploads.
   - Clips: I and O mark the best part of a take, Save clip keeps it (just the in and out points). Clips and whole takes go to the demo.
   - Rename, download (MP4 where the browser can record it), or delete takes.

7b. **Demo:** a small video editor for putting the best parts of takes together. The music cut sits on its own track (with its waveform and 8-counts; drag it to start later), video tracks below. Pieces land where they were danced to the music and snap back there when dragged (Alt places freely); edges trim. Where pieces overlap, the screen is split: an automatic grid, or a preset (big + small, two-thirds, center + corners), or boxes dragged and resized by hand, with a chosen front piece; changes animate. Gaps hold the last picture or go black (asked the first time). Sound: the music cut, the videos' own sound, or a mix, with each piece's volume. View and Export: as laid out, one layer, or one track (a single angle). Export makes an MP4 on the computer (WebCodecs + ffmpeg.wasm) to download or save to Drive's "Demo" folder; the preview and the export draw with the same code (`src/lib/demo.ts`), so they match. A dance can have several named demos.

**Layers** (Record, Notes, Demo): for several choreographies at once on the same music (a group in front, floor work behind). Pick a layer and new takes, clips and notes go in it; lists show that layer plus what's for everyone, and All shows everything. A take's layer can be changed (its clips and notes move with it), a note's layer from its card, and a layer can be tied to a group of dancers. In Demo, tracks take the layer of the first piece put on them (or are set by hand), are named and colored after it, and View/Export can show one layer's own split screen. With no layers, nothing about the app changes but a small "Add a layer" button.

8. **Rehearsal** (core):
   - Upload rehearsal videos (button or drag and drop). Each is lined up with the music cut by its sound, like Record's uploads, so the video always shows which 8-count and count you're on.
   - Comment on an exact frame: pause, step frame by frame (← →, Shift for a second), and press C. Draw on the frame with an arrow, circle, or pen in five colors; the drawing shows again whenever you land on that frame, and follows mirror view.
   - Type @ to tag dancers from Blocking ("@Amy Chen arms higher"), and filter comments by dancer.
   - Replies, and a Fix check on each comment, so cleaning notes become a checklist: "To fix", "Fixed", or all.
   - Markers on the scrubber show every comment (red to fix, green fixed), with the counts' 8-count marks underneath. Speeds 0.25× to 2×.

9. **Final edit** (core):
   - Upload the final recording (or pick any take or rehearsal video). Its phone sound is swapped for the clean music cut, lined up by sound automatically.
   - Trim and cut: split (S) where the dancers stopped, click the stop and cut it out (⌫), drag a part's ends, or trim to the playhead (I / O). The strip shows the whole video as pictures, with gold lines where each 8-count starts in the music; cut-out stretches can be put back. Playing skips what's cut out.
   - If the dancers restarted the music, each part can be lined up with the music on its own (by sound, or a count or 0.1 s at a time).
   - Color looks (Bright, Warm stage, Cool, Vivid, Moody, Soft, Black & white) and sliders for brightness, contrast, color and warmth; hold a button to see before.
   - Effects that follow the dancers' bodies (MediaPipe Pose, up to 6 dancers, in the browser): Glow skeleton, Trails, Sparkles and Connect, with a color, a strength and a time range. The poses are found once per video (about 13 MB to download the first time) and kept on this computer; the effect is burned into the export.
   - Export an MP4 (720p, 1080p, or the original size), made in the browser by ffmpeg.wasm. Its 31 MB engine comes with the app and loads on the first export. It can also be saved to Drive.

10. **Google Drive** (sharing, part 1):
   - Sign in with Google (the Drive button at the top). A small sign-in server keeps you signed in until you sign out and quietly renews Drive access every hour.
   - Then link a dance to the troupe's Drive folder by pasting its link. Linking adds nothing to the folder.
   - Rehearsal's "Add from Drive" lists the folder's videos that aren't in the dance yet, including those in folders inside it, grouped by folder and newest first; the button shows how many are new. Pick some (or a whole folder) to add them. Videos aren't uploaded from the computer, so everyone the dance is shared with can watch them. The list in Rehearsal is grouped by folder too. Each one downloads when it's opened, with a progress bar, and is lined up with the music the first time; a line-up by sound is only kept when the sounds really match.
   - The app's own files (songs saved with "Save to Drive", videos uploaded in the app, final exports) go into a "Groovy" folder inside the linked folder, one subfolder per page, so they stay apart from the troupe's videos. If Drive doesn't let you add files to the folder, the app saves into a folder of its own in your Drive.
   - Downloaded videos are kept in the browser; "Free space on this computer" drops the copy (it downloads again when opened). Removing a Drive video takes it out of the app but leaves it in Drive.
11. **Show only** (Rehearsal): pick a dancer to see only the comments that tag them, and a small stage map of the formation at the video's count, with that dancer picked out and everyone else grayed. Click a dancer on the map to pick them.

12. **Sharing** (part 2a), like Google Docs:
   - A shared dance's songs are saved to its Drive folder on their own, so everyone can hear the music; a banner says when they can't be yet.
   - The Share button puts the dance in Firebase. It starts private: invite people by email as co-choreographer (edits everything), assistant choreographer (comments; suggestions later), dancer (comments and replies; matched to their name in the cast), or viewer. Or let anyone with the link view or comment.
   - Someone who opens the link without access can request it; the owner lets them in from the Share screen. Dances shared with you are listed on the home screen.
   - The owner picks which stages dancers and viewers can open. Notes and the final edit are stored apart, so hiding them really hides them.
   - Edits, comments and replies show up for everyone live. Each browser keeps its own copy, so it works offline and catches up later. Firestore's rules (`firestore.rules`, pasted into the Firebase console) enforce who may do what.

   - History (part 2b): every edit is tagged with who made it. The History button (the choreography team only) lists changes in plain words, newest first, and can show one person's; formations, notes and videos say who last edited them. Each formation keeps its earlier versions (small floor plans under "See earlier versions" in Blocking, or Restore in the History) so a change nobody likes can be undone later. A dance that isn't shared keeps the same history in this browser (separate from the dance, so undo doesn't erase it), with its own History button and formation versions. Notes in a shared dance carry the Google account's name.

   - Assistant choreographers suggest notes (part 2c): in Notes, an assistant's note is a suggestion (dashed, marked "suggestion") until the owner or a co-choreographer approves it (it becomes a note, still with the assistant's name) or turns it down. The Notes tab shows how many are waiting. Dancers and viewers can't change notes or the blocking: the controls aren't there for them.

13. **Groups and the dancer's view** (part 3):
   - Named groups of dancers ("Front line"), made in Blocking from the dancers picked. Comments and notes can tag a group (@Front line) or @everyone, and "Show only" a dancer also shows what tags their group or everyone.
   - A dancer opening a shared dance sees it from their side: Rehearsal starts on "About me", Notes has an About me switch, and Blocking picks them out on the stage (Highlight me). Someone not matched to the cast in the Share screen says which dancer they are (remembered in that browser).
   - Rehearsal and the final edit take videos from this computer too ("Upload from device"): they're kept in the browser and saved to the dance's Drive folder, so everyone can watch them. The final edit can also pick its video from Drive.

Next: pose tracking (MediaPipe) for comparing dancers to a reference video in Rehearsal, and drawn effects that follow dancers in the final edit.

**Ask Groovy (AI assistant choreographer):** on Notes, Record and Blocking, ask for ideas about the 8-count at the playhead (moves, levels and floorwork, hands, ripples, lyric images, formation changes). It sees that part's music reading, lyrics, notes, parts, ripples and formation, and on Record two or three still frames plus body-tracking measures (level, size and speed of movement). It replies to every new comment and note (labeled AI; a per-dance switch turns it off). Suggestions from the dance library (`src/data/danceLibrary.ts`: 64 techniques, formations, moves and traditions, each with its history, creator and sources) are cited; anything else is marked as Groovy's idea. Claude runs through Harvard HUIT's Bedrock endpoint in `api/assistant.js` (signed-in users only; the key stays on the server). **Ideas from the music** marks 8-counts that suit a ripple, a formation change, fast or slow moves, or a lyric image (`src/lib/musicMap.ts`, on this computer).

**Tutorial and tips:** each page has a short tour of pop-ups pointing at its features (it starts by itself the first time the page opens; × or Esc ends the tutorial), and ⓘ icons explain controls on hover or tap. The ? at the top right shows a page's tips again or restarts the tutorial. The tours are in `src/tours/<page>.ts` (targets are `data-tour` attributes); the framework is `src/lib/tour.ts`, `src/components/Tour.tsx` and `src/components/Info.tsx`. What's been seen is kept in this browser (localStorage `groovy-tour`).

## Hosting on Vercel

The repository deploys to Vercel as it is (`vercel.json`): the page is a static Vite build, and `api/auth/` runs as Vercel functions. Pushing to `main` deploys again. Once, by hand:

1. **Vercel:** Add New → Project → import `JasonLin8888/choreographer`. Under Environment Variables, paste everything in `.env.local` (the VITE_ ones and the two secrets). Deploy, and note the address (say `https://groovy-dance.vercel.app`).
2. **Google Cloud** (APIs & Services → Credentials → the OAuth client): add `https://<address>` to Authorized JavaScript origins and `https://<address>/api/auth/callback` to Authorized redirect URIs.
3. **Firebase** (Authentication → Settings → Authorized domains): add the address.
4. **API key** (Google Cloud → Credentials → the Browser key Firebase made): Application restrictions → Websites: `https://<address>/*` and `http://localhost:5173/*`.
5. **Rules:** paste `firestore.rules` into Firestore → Rules → Publish whenever it changes.

Share links use the address the page was opened from, so links copied from the hosted site work for everyone.

## Code map

| Path | What |
| --- | --- |
| `src/lib/types.ts` | The project data model |
| `src/lib/counts.ts` | Beat grids and counts: song time ↔ timeline time ↔ counts |
| `src/lib/audio/engine.ts` | Playback and export (Web Audio), and the WAV encoder |
| `src/lib/audio/analysis.ts` | Waveforms, loudness, tempo detection |
| `src/lib/audio/eq.ts` | EQ bands and presets |
| `src/lib/store.ts` | The open project, undo/redo, autosave |
| `src/lib/storage.ts` | Saving projects and audio in the browser |
| `src/lib/lyrics.ts` | LRCLIB search, LRC parsing |
| `src/lib/demo.ts` | The demo: where pieces sit, stretches, split-screen layouts (auto grid, presets, custom), transitions, gaps, and drawing a frame (shared by preview and export) |
| `src/lib/demoExport.ts` | Exporting a demo: drawing every frame, mixing the sound, making the MP4 |
| `src/lib/layers.ts` | Layers (parallel choreographies) and the layer being worked on |
| `src/lib/script.ts` | The notes stage's column of 8-counts, lyrics in the cut, and where each note shows up |
| `src/lib/parts.ts` | Parts (who a note is for), lanes, ripples (who starts when) and ordering dancers by where they stand |
| `src/lib/blocking.ts` | The stage, dancer labels, formations in time, and where every dancer is at any moment |
| `src/lib/paths.ts` | Path planning between formations, the transition check, and least-walking spot assignment |
| `src/lib/video.ts` | Recording format, video length, and lining videos up with the music by sound |
| `src/lib/comments.ts` | Tagging dancers in rehearsal comments (@Name) |
| `src/lib/finalEdit.ts` | The final edit's kept parts, edited time ↔ video time, and its soundtrack |
| `src/lib/looks.ts` | Color looks, as an SVG color matrix (preview) and ffmpeg filters (export) |
| `src/lib/exportVideo.ts` | MP4 export with ffmpeg.wasm |
| `api/auth/` | The sign-in server (Vercel functions, plain JavaScript; `pnpm dev` runs them too, see `vite.config.ts`): Google's consent page, the encrypted cookie with Google's refresh token, fresh access tokens, sign-out; also `youtube.js`, which downloads a song from a YouTube link (`api/_lib/youtube.js`, with youtubei.js) in pieces under Vercel's 4.5 MB response limit, for signed-in people only |
| `src/lib/google/auth.ts` | Google sign-in on the page: who's signed in, and a fresh token for each Drive request |
| `src/lib/firebase.ts` | The Firebase project (for the shared dance and live comments, part 2) |
| `src/lib/cloud.ts` | Shared dances in Firestore: sharing, roles, access requests, and live sync both ways |
| `src/components/SharePanel.tsx` | The Share screen |
| `src/lib/changes.ts` | What changed between two versions of a dance, in plain words (for the history) |
| `src/components/HistoryPanel.tsx` | The History panel: who changed what |
| `src/lib/localHistory.ts` | The history of a dance that isn't shared, kept in this browser |
| `src/stages/blocking/FormationVersions.tsx` | Earlier versions of a formation, and bringing one back |
| `firestore.rules` | Who may read and change shared dances (enforced by Firebase) |
| `src/lib/google/drive.ts` | Drive REST calls: folders, listing, download with progress, resumable upload; a fake Drive for development |
| `src/lib/driveSync.ts` | Linking a dance to a folder, adding its videos, saving songs, uploads and exports to Drive |
| `src/lib/media.ts` | A song's or video's file: the browser's copy, or downloaded from Drive and cached |
| `src/lib/author.ts` | The name shown on notes (kept in this browser) |
| `src/stages/` | One component per stage; the music cut is in `CutStage.tsx` and `cut/`, notes in `NotesStage.tsx` and `notes/`, blocking in `BlockingStage.tsx` and `blocking/`, recording in `RecordStage.tsx` and `record/`, the demo in `DemoStage.tsx` and `demo/`, rehearsal in `RehearsalStage.tsx` and `rehearsal/`, final edit in `FinalStage.tsx` and `final/`; `video/` is shared by Record and Rehearsal (lining videos up) |
| `src/dev.ts` | Dev only: `__choreo.addTestSong(bpm, seconds, name, accents)` in the console makes a click-track song (accents: an irregular pattern, for testing lining videos up); `__choreo.makeTestVideo(seconds, from)` makes a video with the cut's sound from `from` seconds in, for testing uploads; `__choreo.fakeDrive()` signs in to a fake Drive (link the folder `fake-rehearsal-folder-1`) and `__choreo.addDriveVideo(seconds, from, name)` puts a test video in it |
