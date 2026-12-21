import type { TourStep } from "../lib/tour";

// Open the Lyrics panel (its toggle is in the toolbar) so a step can point inside it.
const openLyrics = () => {
  const toggle = document.querySelector<HTMLButtonElement>('[data-tour="notes-lyrics"]');
  if (toggle?.getAttribute("aria-pressed") === "false") toggle.click();
};

export const steps: TourStep[] = [
  { target: '[data-tour="notes-columns"]', title: "Two kinds of notes", body: "Your music runs down the middle, one 8-count per row. Notes on a count go on the left; notes on a lyric go on the right." },
  { target: '[data-tour="notes-add"]', title: "Add notes as it plays", body: "Press N for a note on the count you hear, or L for the lyric being sung. You can also double-click any count or lyric. Keys lists every shortcut." },
  { target: '[data-tour="notes-pencil"]', title: "Fix or split a line", body: "Hover a lyric and click the pencil (or press E while it's sung). Change the words, move the line, or split it so the rest starts on the next 8-count." },
  { target: '[data-tour="notes-view"]', title: "Choose what lyrics show", body: "Show the original words, romanized (Korean, Japanese, Chinese in English letters), a translation you pasted, or any mix." },
  { target: '[data-tour="notes-count-in"]', title: "Count in 8s, 6s or 4s", body: "Changes how many counts go in each row, here and on every other page." },
  { target: '[data-tour="notes-follow"]', title: "Follow the music", body: "While playing, the page scrolls to keep the count you hear in view. Click any count or lyric to jump there." },
  { target: '[data-tour="notes-strip"]', title: "What's coming up", body: "This strip shows the next few counts, with dots where notes are. Play slower with Speed below; the pitch stays the same.", side: "top" },
  { target: '[data-tour="notes-lyrics"]', title: "The Lyrics panel", body: "Find lyrics, paste your own, time them by tapping, or add a translation. Lyrics are looked up for you when you first open Notes." },
  { target: '[data-tour="notes-offset"]', title: "Karaoke a bit late?", body: "If the words light up after you hear them, move the lyrics earlier. The karaoke moves with them.", side: "left", before: openLyrics },
  { target: '[data-tour="notes-words"]', title: "Time each word", body: "“Time the words” listens to the song so held words and pauses light up on time. “Tap the words” lets you time a line by hand.", side: "left", before: openLyrics },
];
