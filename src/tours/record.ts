import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="record-countdown"]', title: "A countdown first", body: "Pick how long you need to get to your spot. It beeps each second, then the music and recording start together.", side: "top" },
  { target: '[data-tour="record-btn"]', title: "Record with clean music", body: "Press Record or Space. The music goes straight into the video, so takes sound clean and match the counts. Your counts, lyrics and notes show on screen.", side: "top" },
  { target: '[data-tour="record-mic"]', title: "Count out loud", body: "Turn on Microphone to mix your voice in with the music, for counting or talking through the moves.", side: "top" },
  { target: '[data-tour="record-new"]', title: "Record a new take", body: "Opens the camera. Pick a countdown, press Record or Space, and the music goes straight into the video so it matches the counts.", side: "left" },
  { target: '[data-tour="record-upload"]', title: "Or upload a video", body: "Filmed on your phone? Upload it and Groovy lines it up with the music by its sound. If it's off, nudge it a count at a time.", side: "left" },
  { target: '[data-tour="record-takes"]', title: "Watch your takes", body: "Pick a take to watch it mirrored (M), at 0.25× to 2×, with your notes on screen. Press N or L while watching to add a note.", side: "left" },
  { target: '[data-tour="record-note"]', title: "Notes while watching", body: "Press N for a note on the count or L for the lyric. They also show up in Notes, marked with the take's name.", side: "top" },
  { target: '[data-tour="record-ask"]', title: "Ask Groovy (AI)", body: "After watching yourself, ask for ideas on the 8-count you're on. Groovy looks at a few still frames and your body tracking (if the final edit found the poses), with the music and your notes.", side: "top" },
];
