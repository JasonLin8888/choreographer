import { guess } from "web-audio-beat-detector";

// What the app learns from a song when it's uploaded: a waveform to draw, how loud it is, and its tempo.

export const PEAKS_PER_SECOND = 100;

// Min/max pairs per bucket, for drawing the waveform: peaks[2i] = min, peaks[2i + 1] = max.
export function computePeaks(buffer: AudioBuffer): Float32Array {
  const buckets = Math.ceil(buffer.duration * PEAKS_PER_SECOND);
  const peaks = new Float32Array(buckets * 2);
  const size = buffer.length / buckets;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * size);
    const to = Math.min(buffer.length, Math.floor((b + 1) * size));
    let min = 0;
    let max = 0;
    for (const data of channels) {
      for (let i = from; i < to; i += 4) {
        const v = data[i];
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    peaks[b * 2] = min;
    peaks[b * 2 + 1] = max;
  }
  return peaks;
}

export function computeLoudness(buffer: AudioBuffer) {
  let sum = 0;
  let count = 0;
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i += 8) {
      const v = data[i];
      sum += v * v;
      count++;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
  }
  const rms = Math.sqrt(sum / Math.max(1, count));
  return { rmsDb: rms > 0 ? 20 * Math.log10(rms) : -90, peakDb: peak > 0 ? 20 * Math.log10(peak) : -90 };
}

// Tempo and the first beat. Analyzes up to a minute from the middle of the song, where the beat is usually steadiest.
//
// Why a tempo range at all: a song with a beat every 0.33 s (180 BPM) also has a strong pulse every 0.66 s (90 BPM),
// and usually a weaker one every 0.165 s (its eighth notes). Tempo has "octaves", and audio alone can't fully say which
// one a person dances to, so a detector given a wide range is as likely to pick half or double the real tempo. So the
// tempo is first found within one octave (80–160, exactly one, so every tempo lands there once), and then we decide
// whether the real beat is twice as fast or half as slow, anywhere from 60 to 200 BPM. That decision looks at how
// strong the beats in between are: in a song really at 184, the halfway points of a 92 BPM grid are beats too and hit
// about as hard; in a song really at 92 they're lighter (hi-hats, not kicks and snares). Close calls stay in the usual
// 80–160 range.
export async function detectTempo(buffer: AudioBuffer): Promise<{ bpm: number; firstBeat: number } | null> {
  try {
    const length = Math.min(60, buffer.duration);
    const offset = Math.max(0, (buffer.duration - length) / 3);
    const flux = onsetEnvelope(buffer, offset, length);
    // Two opinions on the tempo within the octave: web-audio-beat-detector's (it counts the gaps between the loudest
    // peaks) and our own (how regularly the onsets repeat, see combScore). The library's has worked well on real songs,
    // but it can land on an unrelated tempo when the loudest peaks skip beats, so it's kept only if the onsets agree.
    const own = bestInOctave(flux);
    let bpm = own.bpm;
    try {
      const found = await guess(buffer, offset, length, { minTempo: 80, maxTempo: 160 });
      if (Number.isFinite(found.bpm) && found.bpm > 0 && combScore(flux, found.bpm) >= own.score * 0.9) bpm = found.bpm;
    } catch {
      // No clear peaks for the library; our own estimate stands.
    }
    if (!(own.score > 0)) return null;
    // Most songs are made at a whole-number tempo: take it when it fits about as well.
    const whole = Math.round(bpm);
    if (Math.abs(whole - bpm) <= 0.2 && combScore(flux, whole) >= combScore(flux, bpm) * 0.98) bpm = whole;
    bpm *= chooseOctave(flux, bpm);
    // Where the beats fall: the grid that lines up with the most onsets over the analyzed stretch.
    const period = 60 / bpm;
    let beat = offset + bestPhase(flux, period);
    // Walk the beat back to the start of the song, so count 1 starts out near the beginning.
    while (beat - period >= 0) beat -= period;
    return { bpm, firstBeat: beat };
  } catch {
    return null;
  }
}

const FLUX_RATE = 200; // frames a second

// How much the sound jumps up in loudness at each moment (an "onset envelope"): high where a drum or a note starts.
function onsetEnvelope(buffer: AudioBuffer, from: number, length: number) {
  const rate = buffer.sampleRate;
  const start = Math.floor(from * rate);
  const frames = Math.floor(length * FLUX_RATE);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const energy = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    // Frame edges are rounded one by one, so frames stay exactly 1/FLUX_RATE apart on average at any sample rate.
    const a = start + Math.round((f * rate) / FLUX_RATE);
    const b = Math.min(buffer.length, start + Math.round(((f + 1) * rate) / FLUX_RATE));
    for (const data of channels) for (let i = a; i < b; i += 2) sum += data[i] * data[i];
    // Amplitude, not decibels: on a decibel scale a soft hi-hat after a quiet moment jumps as much as a kick drum.
    energy[f] = Math.sqrt(sum);
  }
  const flux = new Float32Array(frames);
  for (let f = 1; f < frames; f++) flux[f] = Math.max(0, energy[f] - energy[f - 1]);
  // Blur each onset over a few frames, so comparing the envelope with itself at a fractional lag works.
  const smooth = new Float32Array(frames);
  for (let f = 0; f < frames; f++) smooth[f] = 0.4 * flux[f] + 0.2 * ((flux[f - 1] ?? 0) + (flux[f + 1] ?? 0)) + 0.1 * ((flux[f - 2] ?? 0) + (flux[f + 2] ?? 0));
  return smooth;
}

// How alike the envelope is to itself a lag (in seconds) later, compared with itself: near 1 when there's a strong pulse
// at that spacing. The lag is fractional, so the nearer frames are blended.
function selfSimilarity(flux: Float32Array, lag: number) {
  const l = lag * FLUX_RATE;
  const lo = Math.floor(l);
  const w = l - lo;
  let sum = 0;
  let zero = 0;
  for (let i = 0; i + lo + 1 < flux.length; i++) {
    sum += flux[i] * ((1 - w) * flux[i + lo] + w * flux[i + lo + 1]);
    zero += flux[i] * flux[i];
  }
  return zero > 0 ? sum / zero : 0;
}

// How hard the onsets hit on a grid of beats (period and first beat in seconds from the start of the envelope): the
// average of the strongest frame near each beat.
function gridStrength(flux: Float32Array, period: number, phase: number) {
  let sum = 0;
  let count = 0;
  for (let t = phase; (t * FLUX_RATE) < flux.length - 1; t += period) {
    const f = Math.round(t * FLUX_RATE);
    sum += Math.max(flux[f - 1] ?? 0, flux[f], flux[f + 1]);
    count++;
  }
  return count ? sum / count : 0;
}

// 2: the real beat is twice as fast as the one found; 0.5: half as fast; 1: as found. Compares the beats with the
// moments halfway between them. Only offered where an octave mistake is likely: a fast song (160–200) found at 80–100,
// or a slow one (60–80) found at 120–160.
export function chooseOctave(flux: Float32Array, bpm: number): 0.5 | 1 | 2 {
  const beat = 60 / bpm;
  const phase = bestPhase(flux, beat);
  const on = gridStrength(flux, beat, phase);
  if (on <= 0) return 1;
  // The halfway points hit about as hard as the beats (kicks and snares, not hi-hats): the beat is twice as fast.
  if (bpm < 100 && bpm * 2 <= 200 && gridStrength(flux, beat, phase + beat / 2) >= on * 0.5) return 2;
  // Every other beat is much weaker (a hi-hat between the drums): the beat is half as fast.
  if (bpm >= 120 && bpm / 2 >= 60) {
    const slow = 2 * beat;
    const a = gridStrength(flux, slow, phase);
    const b = gridStrength(flux, slow, phase + beat);
    if (Math.min(a, b) < Math.max(a, b) * 0.35) return 0.5;
  }
  return 1;
}

// How regularly the onsets repeat at a tempo: the envelope's likeness to itself one to eight beats later. Looking
// many beats ahead makes the tempo more exact than one beat's spacing could.
const COMB = [1, 2, 3, 4, 6, 8];
export function combScore(flux: Float32Array, bpm: number) {
  const beat = 60 / bpm;
  return COMB.reduce((sum, k) => sum + selfSimilarity(flux, k * beat), 0) / COMB.length;
}

// The tempo from 80 to 160 whose onsets repeat most regularly: a coarse pass, then a finer one around the best.
function bestInOctave(flux: Float32Array) {
  let best = { bpm: 120, score: -Infinity };
  for (let bpm = 80; bpm < 160; bpm += 0.5) {
    const score = combScore(flux, bpm);
    if (score > best.score) best = { bpm, score };
  }
  for (let bpm = best.bpm - 0.5; bpm <= best.bpm + 0.5; bpm += 0.05) {
    const score = combScore(flux, bpm);
    if (score > best.score) best = { bpm, score };
  }
  return { bpm: Math.round(best.bpm * 100) / 100, score: best.score };
}

// Seconds from the start of the analyzed stretch to the first beat of the grid (at this period) that the most onsets
// fall on.
function bestPhase(flux: Float32Array, period: number) {
  const frames = period * FLUX_RATE;
  let best = { phase: 0, sum: -1 };
  for (let p = 0; p < frames; p++) {
    let sum = 0;
    for (let f = p; f < flux.length - 1; f += frames) {
      const i = Math.round(f);
      sum += flux[i] + 0.5 * ((flux[i - 1] ?? 0) + flux[i + 1]);
    }
    if (sum > best.sum) best = { phase: p / FLUX_RATE, sum };
  }
  return best.phase;
}

// Normalizing: bring a song to a common loudness, without pushing its peaks past -1 dB.
export const TARGET_RMS_DB = -16;
export function normalizeGainDb(rmsDb: number, peakDb: number) {
  return Math.min(TARGET_RMS_DB - rmsDb, -1 - peakDb);
}
