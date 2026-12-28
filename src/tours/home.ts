import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="home-signin"]', title: "Welcome to Groovy", body: "Groovy follows a dance from the music cut to the final video. Sign in with Google so your dances are saved to your account and can be shared." },
  { target: '[data-tour="home-new"]', title: "Start a dance", body: "Groovy follows a dance from the music cut to the final video. Name a dance, then work through the pages in order: music, cut, notes, record, demo, blocking, rehearsal and the final edit. You can jump between them any time." },
  { target: '[data-tour="home-dances"]', title: "Your dances", body: "Every dance is saved online, so it opens on any computer you sign in on. It reopens on the page you left it." },
  { target: '[data-tour="home-shared"]', title: "Shared with you", body: "Dances another choreographer shared with you show up here, with what your role lets you do." },
  { target: '[data-tour="help"]', title: "Tips any time", body: "Each page shows its own tips the first time you open it. Press ? to see them again or restart the tutorial, and hover over an ⓘ to see what a control does.", side: "left" },
];
