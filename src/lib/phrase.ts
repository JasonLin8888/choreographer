// Finding count 1 from the lyrics. Tempo detection finds the beat, but not where a phrase starts: the song's first beat
// becomes count 1, which is as likely to be the 3 or the 5 of the real phrase. Sung lines nearly always start a phrase
// (or come in a beat early, as a pickup), so the beat that the most lines start on is the likeliest count 1.
// Pure functions, so they can be tested without the app.

export interface PhraseGuess {
  bpm: number;
  count1: number; // song seconds
  score: number; // how well the lines fit, 0..1 (1: every line starts right on a count 1)
  current: number; // the same score for the song's counts as they are now
  tempoChanged: boolean;
  count1Moved: boolean;
}

// How well line starts fit a beat grid: full credit for a line right on count 1, less for a pickup (up to a beat
// early), and partial credit for count 5, since lines are often 4 counts long. Returns 0..1, the average per line.
export function phraseScore(lineTimes: number[], bpm: number, count1: number, n: number) {
  if (!lineTimes.length) return 0;
  const beat = 60 / bpm;
  // Lyric timestamps are typed in by people and are often a little off, so allow about 0.15 s, within limits in beats.
  const tol = Math.min(0.4, Math.max(0.2, 0.15 / beat));
  const half = n % 2 === 0 ? n / 2 : null;
  let total = 0;
  for (const t of lineTimes) {
    const pos = ((((t - count1) / beat) % n) + n) % n; // where in the phrase, in beats: 0 is count 1
    const toOne = Math.min(pos, n - pos);
    if (toOne <= tol) total += 1;
    else if (pos >= n - 1 - tol) total += 0.6; // a pickup into count 1
    else if (half !== null && Math.abs(pos - half) <= tol) total += 0.4;
    else if (half !== null && pos >= half - 1 - tol && pos < half) total += 0.2; // a pickup into count 5
  }
  return total / lineTimes.length;
}

// The median time between line starts, in beats: tells a song whose lines come every 4 counts from one whose lines
// come every 8.
function medianGap(lineTimes: number[], beat: number) {
  const gaps = lineTimes.slice(1).map((t, i) => (t - lineTimes[i]) / beat).filter((g) => g > 0.5).sort((a, b) => a - b);
  return gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
}

// The best count 1 (and tempo) for a song's lyric lines. Tries every beat as count 1 at the song's tempo, and at double
// or half the tempo where that's believable: a song detected at half its real tempo has its lines every 4 counts,
// landing on 1 and 5 alike; at the real tempo they land on every count 1. Returns null when there's too little to go on.
export function guessPhrase(lineTimes: number[], bpm: number, count1: number, n: number, duration = Infinity): PhraseGuess | null {
  const times = [...lineTimes].filter((t) => t >= 0).sort((a, b) => a - b);
  if (times.length < 4 || !(bpm > 0)) return null;
  const beat = 60 / bpm;
  const current = phraseScore(times, bpm, count1, n);

  const tempos = [bpm];
  const gap = medianGap(times, beat);
  const best = (tempo: number) => {
    // Every beat of the faster of the two grids is a possible count 1, so the new grid keeps the detected beats.
    const step = Math.min(beat, 60 / tempo);
    const span = Math.round((n * 60) / tempo / step);
    let top = { count1, score: -1 };
    for (let i = 0; i < span; i++) {
      const c = count1 + i * step;
      const score = phraseScore(times, tempo, c, n);
      if (score > top.score + 1e-9) top = { count1: c, score };
    }
    return top;
  };

  const here = best(bpm);
  const onOne = here.score;
  // Lines every 4 counts, split between count 1 and count 5: the real tempo is likely twice as fast.
  if (bpm * 2 <= 210 && gap > 0 && gap <= n / 2 + 1) {
    const ones = times.filter((t) => phraseScore([t], bpm, here.count1, n) >= 0.6).length;
    const fives = times.filter((t) => { const s = phraseScore([t], bpm, here.count1, n); return s > 0 && s < 0.6; }).length;
    if (fives >= ones * 0.6 && ones + fives >= times.length * 0.5) tempos.push(bpm * 2);
  }
  // Lines every 16 counts at a fast tempo: the real tempo is likely half as fast.
  if (bpm / 2 >= 60 && bpm > 150 && gap >= n * 2 - 1) tempos.push(bpm / 2);

  let pick = { bpm, ...here };
  for (const tempo of tempos.slice(1)) {
    const other = best(tempo);
    // A different tempo has to fit clearly better, not just as well.
    if (other.score >= Math.max(pick.score, onOne) + 0.1) pick = { bpm: tempo, ...other };
  }

  // Keep count 1 near the start of the song: walk it back by whole phrases (so it stays on the same count).
  const phrase = (n * 60) / pick.bpm;
  let c = pick.count1;
  while (c - phrase >= 0) c -= phrase;
  while (c < 0 && c + phrase < duration) c += phrase;

  const tempoChanged = Math.abs(pick.bpm - bpm) > 0.01;
  const shift = (((c - count1) / phrase) % 1 + 1) % 1;
  const count1Moved = Math.min(shift, 1 - shift) * phrase > 0.02;
  return { bpm: Math.round(pick.bpm * 10) / 10, count1: Math.round(c * 1000) / 1000, score: pick.score, current, tempoChanged, count1Moved };
}

// Worth suggesting: the counts would change, and the lines would fit clearly better.
export function worthSuggesting(guess: PhraseGuess | null) {
  return Boolean(guess && (guess.tempoChanged || guess.count1Moved) && guess.score >= guess.current + 0.15 && guess.score >= 0.4);
}
