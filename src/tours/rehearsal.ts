import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="rehearsal-add"]', title: "Add rehearsal videos", body: "Upload from this computer or add from the troupe's Drive folder. Each video is lined up with the music by its sound, so you always see the count.", side: "right" },
  { target: '[data-tour="rehearsal-lineup"]', title: "Check the line-up", body: "If the count on screen is off, nudge the video a count or 0.1 s at a time.", side: "right" },
  { target: '[data-tour="rehearsal-comment"]', title: "Comment on a frame", body: "Pause where something needs fixing and press C. Draw an arrow, circle or line on the frame, and type @ to tag a dancer.", side: "top" },
  { target: '[data-tour="rehearsal-scrub"]', title: "Every note on the timeline", body: "Red marks are notes to fix, green ones are fixed. Click one to jump to its frame. Numbers under the bar are 8-counts.", side: "top" },
  { target: '[data-tour="rehearsal-controls"]', title: "Slow it down, mirror it", body: "Watch at 0.25× to 2×. Mirror (M) flips the picture so dancers can learn facing the screen. ← → step one frame.", side: "top" },
  { target: '[data-tour="rehearsal-filters"]', title: "Your cleaning checklist", body: "Check off a comment when it's fixed. Show only what's left to fix, or only the notes for one dancer.", side: "left" },
  { target: '[data-tour="rehearsal-record"]', title: "Film right here", body: "Record a rehearsal with this computer's camera. The music plays from the app, so the video is already lined up.", side: "top" },
];
