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
export async function detectTempo(buffer: AudioBuffer): Promise<{ bpm: number; firstBeat: number } | null> {
  try {
    const length = Math.min(60, buffer.duration);
    const offset = Math.max(0, (buffer.duration - length) / 3);
    const { bpm, offset: beat } = await guess(buffer, offset, length, { minTempo: 70, maxTempo: 170 });
    if (!Number.isFinite(bpm) || bpm <= 0) return null;
    // Walk the beat back to the start of the song, so count 1 starts out near the beginning.
    const period = 60 / bpm;
    let firstBeat = beat;
    while (firstBeat - period >= 0) firstBeat -= period;
    return { bpm, firstBeat };
  } catch {
    return null;
  }
}

// Normalizing: bring a song to a common loudness, without pushing its peaks past -1 dB.
export const TARGET_RMS_DB = -16;
export function normalizeGainDb(rmsDb: number, peakDb: number) {
  return Math.min(TARGET_RMS_DB - rmsDb, -1 - peakDb);
}
