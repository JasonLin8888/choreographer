import type { TourStep } from "../lib/tour";

export const steps: TourStep[] = [
  { target: '[data-tour="record-countdown"]', title: "A countdown first", body: "Pick how long you need to get to your spot. It beeps each second, then the music and recording start together.", side: "top" },
  { target: '[data-tour="record-btn"]', title: "Record with clean music", body: "Press Record or Space. The music goes straight into the video, so takes sound clean and match the counts. Your counts, lyrics and notes show on screen.", side: "top" },
  { target: '[data-tour="record-stop"]', title: "Keep filming past the music", body: "Off (the default): the recording keeps going after the music ends until you press Stop, so a burst of inspiration is still on camera. Turn it on to stop with the music.", side: "top" },
  { target: '[data-tour="record-mic"]', title: "Count out loud", body: "Turn on Microphone to mix your voice in with the music, for counting or talking through the moves.", side: "top" },
  { target: '[data-tour="record-new"]', title: "Record a new take", body: "Opens the camera. Pick a countdown, press Record or Space, and the music goes straight into the video so it matches the counts.", side: "left" },
  { target: '[data-tour="record-upload"]', title: "Or upload a video", body: "Filmed on your phone? Upload it and Groovy lines it up with the music by its sound. If it's off, nudge it a count at a time.", side: "left" },
  { target: '[data-tour="record-drive"]', title: "Takes from Drive", body: "Pick videos already in your Google Drive (filmed on a phone and synced, say). They're added as takes and lined up with the music.", side: "left" },
  { target: '[data-tour="layers"]', title: "Layers", body: "Several choreographies at once on the same music (a group in front, floor work behind)? Add a layer for each. Takes, clips and notes go in the layer you pick, and All shows everything.", side: "left" },
  { target: '[data-tour="record-takes"]', title: "Watch your takes", body: "Pick a take to watch it mirrored (M), at 0.25× to 2×, with your notes on screen. Press N or L while watching to add a note.", side: "left" },
  { target: '[data-tour="record-note"]', title: "Notes while watching", body: "Press N for a note on the count or L for the lyric. They also show up in Notes, marked with the take's name.", side: "top" },
  { target: '[data-tour="record-clip"]', title: "Clip the best parts", body: "Press I at the start of a good part and O at its end, then Save clip. Clips are listed under the take and go on the demo where they were danced.", side: "top" },
  { target: '[data-tour="take-notes"]', title: "Take notes stay on the take", body: "Notes you write while watching stay with this take. Pin one to put it in the plan: it shows in Notes and on screen while recording. Ends here makes it cover a stretch.", side: "left" },
  { target: '[data-tour="record-ask"]', title: "Ask Groovy (AI)", body: "After watching yourself, ask for ideas on the 8-count you're on. Groovy looks at a few still frames and your body tracking (if the final edit found the poses), with the music and your notes.", side: "top" },
];
