import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="music-upload"]', title: "Add your songs", body: "Drag song files here, or press Upload. Groovy finds each song's tempo and beat so everything after this can follow the counts." },
  { target: '[data-tour="music-help"]', title: "Song on Spotify or YouTube?", body: "Groovy needs the song as a file. Open this for how to get one, then upload it." },
  { target: '[data-tour="music-songs"]', title: "Your songs", body: "Each song shows its length and the tempo Groovy found. If the counts feel off later, you can fix them in the Music cut." },
  { target: '[data-tour="music-trim"]', title: "Keep the part you want", body: "Trim opens the song with two handles. Drag them to the part you'll dance to, or press [ and ] to set them at the playhead. Change it any time." },
  { target: '[data-tour="music-next"]', title: "Next: the music cut", body: "When your songs are in, put them together in the Music cut: order, fades, silences and counts." },
  { target: '[data-tour="help"]', title: "Tips any time", body: "Press ? to see a page's tips again or restart the tutorial. Hover over any ⓘ to see what a control does.", side: "left" },
];
