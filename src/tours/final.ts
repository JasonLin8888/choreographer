import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="final-upload"]', title: "Pick the final video", body: "Upload the final recording, pick it from Drive, or choose a take or rehearsal video you already have." },
  { target: '[data-tour="final-video"]', title: "Your video", body: "The video you're editing. Click its name to switch to another take or rehearsal video, or upload one. Switching starts a fresh edit.", side: "left" },
  { target: '[data-tour="final-sound"]', title: "Clean music, not phone sound", body: "The phone's sound is swapped for your clean music cut, lined up by sound. If the dancers restarted, select a part and line it up on its own.", side: "left" },
  { target: '[data-tour="final-tools"]', title: "Cut out the stops", body: "Press S to split where the dancers stopped, click that part and press ⌫ to cut it out. I and O cut everything before or after the playhead.", side: "top" },
  { target: '[data-tour="final-strip"]', title: "The whole video", body: "Click a part to select it, drag its ends to trim. Gold lines show where each 8-count starts in the music.", side: "top" },
  { target: '[data-tour="final-look"]', title: "Pick a look", body: "Color looks like Warm stage or Black & white, plus sliders. Hold \"Hold to see before\" to compare.", side: "left" },
  { target: '[data-tour="final-effects"]', title: "Effects on the dancers", body: "Glow, trails and sparkles that follow the dancers' bodies. Groovy finds the dancers once, on this computer, then you can try any effect.", side: "left" },
  { target: '[data-tour="final-export"]', title: "Export and share", body: "Make an MP4 in the browser, then download it or save it to Drive for the troupe.", side: "left" },
];
