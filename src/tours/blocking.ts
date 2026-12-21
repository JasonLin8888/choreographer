import type { TourStep } from "../lib/tour";

// The transition steps only show on a formation after the first: if the playhead is on the first one, go to the next.
const toSecondFormation = () => {
  if (document.querySelector('[data-tour="blocking-transition"]')) return;
  // The second ◆ on the formation bar (it jumps there on pointerdown).
  document.querySelectorAll(".fbar-formation")[1]?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
};

export const steps: TourStep[] = [
  { target: '[data-tour="blocking-dancers"]', title: "Add your dancers", body: "Type a name and press Enter, or use Paste a list for the whole cast at once. Each dancer gets a color and their initials on stage.", side: "right" },
  { target: '[data-tour="blocking-stage"]', title: "Drag dancers on stage", body: "The audience is at the bottom. Drag dancers from the wings onto the stage; your first drag starts Formation 1. Drag them back to the wings to take them offstage.", side: "right" },
  { target: '[data-tour="blocking-add-formation"]', title: "Add a formation", body: "Move the playhead to where the next formation is set, then press this. If the music is playing, it pauses first so you can place everyone." },
  { target: '[data-tour="blocking-snap"]', title: "Count 1 or any count", body: "New formations land on the nearest count 1, or on any count for moves that hit off the 1." },
  { target: '[data-tour="blocking-transition"]', title: "How long the walk takes", body: "Pick how many counts dancers take to walk into this formation: 2, 4, 8, 16, or type your own. They arrive on the count it's set.", side: "left", before: toSecondFormation },
  { target: '[data-tour="blocking-bar"]', title: "The formation bar", body: "Each ◆ is a formation, and the bar before it is the walk into it. Red means trouble. Click a ◆ to jump there, or drag to scrub.", side: "top" },
  { target: '[data-tour="blocking-moments"]', title: "Where a formation change fits", body: "Small dashed marks under the formation bar show where the music suits a new formation: a new song, the music hitting full energy, or a quiet stretch with no singing. Hover one to read why." },
  { target: '[data-tour="blocking-ask"]', title: "Ask Groovy (AI)", body: "Ask where a formation change fits the music, or for formation ideas for this part: Groovy sees the music, lyrics and where everyone stands at the playhead." },
  { target: '[data-tour="blocking-paths"]', title: "Paths that don't collide", body: "Planned paths curve or wait a count so no one runs into anyone. Straight shows plain lines. Dashed lines on stage show where each dancer goes." },
  { target: '[data-tour="blocking-check"]', title: "Check the transition", body: "Lists who bumps into whom and who has to run. Least walking swaps spots so everyone walks as little as possible.", side: "left", before: toSecondFormation },
  { target: '[data-tour="blocking-size"]', title: "Stage size and grid", body: "Set the stage to your real floor in grid squares. The grid helps spacing come out even; dancers snap to it." },
  { target: '[data-tour="blocking-shortcuts"]', title: "Keys that save time", body: "Arrows nudge picked dancers, Delete takes them offstage, [ and ] jump between formations, Space plays. Shift-click picks several; pick some to recolor them in one formation.", side: "left" },
];
