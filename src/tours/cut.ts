import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="cut-step-1"]', title: "Three steps", body: "You start in Arrange: put the songs in order. Then check the Counts, and Finish to save. Jump between steps any time; everything stays editable." },
  { target: '[data-tour="cut-bin"] .bin-card:not(.bin-silence)', title: "Add a song", body: "Click a song to add it to the end of the cut, or drag it to an exact spot. Clips already there move over to make room." },
  { target: '[data-tour="cut-silence"]', title: "Add silence", body: "Drag Silence to the start, between songs, or to the end for the bow. The default is 1 s; select it after to change the length." },
  { target: '[data-tour="cut-timeline"]', title: "Your timeline", body: "Click a clip to select it and move the playhead there. Drag a clip to move it, or drag its ends to trim. Space plays and pauses." },
  { target: '[data-tour="cut-new-row"]', title: "Play two at once", body: "Drag a clip onto this empty row to play it over another one, like a sound effect over a song, or one song fading into the next." },
  { target: '[data-tour="cut-inspector"]', title: "Fades and volume", body: "Select a clip and this panel shows how it starts and ends: fade length, shape, and volume. The dots that appear on the clip set the volume too.", side: "right" },
  { target: '[data-tour="cut-keys"]', title: "Shortcuts", body: "With a clip selected: S splits it at the playhead, ⌘C and ⌘V copy and paste, ⌘D duplicates, ⌫ removes. ⌘Z undoes anything.", side: "right" },
  { target: '[data-tour="cut-quick"]', title: "Quick buttons", body: "Line every song up end to end, or with 1 s or 3 s gaps. Or give every song a 3 s smooth fade in and out in one click." },
  { target: '[data-tour="cut-step-2"]', title: "Check the counts", body: "Play the cut and count along with the big number. If the counts are off, tap them in with the space bar, or fix the tempo and timing." },
  { target: '[data-tour="cut-step-3"]', title: "Finish and save", body: "See the cut's length against a 3:00 or 5:00 limit, then save it to Drive so your dancers can get it, or download it." },
];
