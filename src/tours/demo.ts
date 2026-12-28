import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="demo-library"]', title: "Your takes and clips", body: "Add a whole take or a clip you marked in Record. Each one lands where it was danced to the music, on the first free track.", side: "left" },
  { target: '[data-tour="demo-timeline"]', title: "Like a video editor", body: "The music cut is on top, with its 8-counts; video tracks are below. Drag a piece to move it (it snaps back to where it was danced; hold Alt to place it freely), drag its edges to trim, and drag the music to start it later.", side: "top" },
  { target: '[data-tour="demo-layouts"]', title: "Split screen", body: "Where pieces overlap, they share the screen. Pick a layout, drag a box to move it, or its corner to resize it. Reset to auto goes back to the even grid.", side: "top" },
  { target: '[data-tour="demo-view"]', title: "All, a layer, or one angle", body: "All shows every piece. Pick a layer to see just its choreography, or a track to watch one angle on its own.", side: "top" },
  { target: '[data-tour="demo-sound"]', title: "Music or the videos' sound", body: "Use the clean music, what the videos recorded (your counting, say), or a mix of both. Each piece has its own volume.", side: "bottom" },
  { target: '[data-tour="demo-export"]', title: "Export an MP4", body: "Download the demo or save it to the dance's Drive folder: as laid out, one layer only, or one track only. It matches the preview.", side: "left" },
];
