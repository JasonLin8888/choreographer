import { getMedia } from "../media";
import type { Clip, Project, Source } from "../types";
import { clipDuration, clipEnd, timelineDuration } from "../counts";
import { dbToGain } from "../util";
import { computePeaks } from "./analysis";
import { normalizeGainDb } from "./analysis";
import { createEqChain } from "./eq";
import { fadeInLevel, fadeOutLevel } from "./fades";

// Plays the music cut: every clip on the timeline, with its gain, fades, and muffle, through the master EQ. The same
// graph renders offline to make the exported file, so what you hear is what you export.

type Listener = () => void;

function clipGain(clip: Clip, source: Source) {
  return dbToGain(clip.gainDb + (clip.normalize ? normalizeGainDb(source.rmsDb, source.peakDb) : 0));
}

// Schedule every clip that's still to come after `from` (timeline seconds), starting at context time `when`.
function scheduleClips(ctx: BaseAudioContext, project: Project, buffers: Map<string, AudioBuffer>, destination: AudioNode, from: number, when: number) {
  const nodes: AudioBufferSourceNode[] = [];
  for (const clip of project.clips) {
    const source = project.sources.find((s) => s.id === clip.sourceId);
    const buffer = source && buffers.get(source.id);
    if (!source || !buffer || clipEnd(clip) <= from) continue;
    const duration = clipDuration(clip);
    const into = Math.max(0, from - clip.start); // how far into the clip playback starts
    const at = when + Math.max(0, clip.start - from);
    const remaining = duration - into;
    if (remaining <= 0.001) continue;

    const node = ctx.createBufferSource();
    node.buffer = buffer;
    const gain = ctx.createGain();
    const base = clipGain(clip, source);
    const fadeIn = Math.min(clip.fadeIn, duration);
    const fadeOut = Math.min(clip.fadeOut, duration - fadeIn);
    const level = (t: number) => {
      let g = base;
      if (fadeIn > 0 && t < fadeIn) g *= fadeInLevel(clip.fadeInShape, t / fadeIn, clip.fadeInFrom ?? 0);
      if (fadeOut > 0 && t > duration - fadeOut) g *= fadeOutLevel(clip.fadeOutShape, (t - (duration - fadeOut)) / fadeOut, clip.fadeOutTo ?? 0);
      return g;
    };
    gain.gain.value = level(into);
    // Each fade is drawn as a curve of volumes, so it can take any shape.
    const curve = (from: number, to: number, startAt: number) => {
      const length = to - from;
      if (length <= 0.005) return;
      const steps = Math.max(2, Math.ceil(length * 60));
      const values = new Float32Array(steps);
      for (let i = 0; i < steps; i++) values[i] = level(from + (length * i) / (steps - 1));
      gain.gain.setValueCurveAtTime(values, startAt, length);
    };
    if (fadeIn > 0 && into < fadeIn) curve(into, fadeIn - 0.001, at);
    if (fadeOut > 0) {
      const from = Math.max(into, duration - fadeOut);
      curve(from, duration, at + (from - into));
    }

    let last: AudioNode = gain;
    node.connect(gain);
    if (clip.muffle) {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 650;
      lowpass.Q.value = 0.7;
      gain.connect(lowpass);
      last = lowpass;
    }
    last.connect(destination);
    node.start(at, clip.in + into, remaining);
    nodes.push(node);
  }
  return nodes;
}

class Engine {
  private ctx: AudioContext | null = null;
  readonly buffers = new Map<string, AudioBuffer>();
  readonly peaks = new Map<string, Float32Array>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private nodes: AudioBufferSourceNode[] = [];
  private eq: ReturnType<typeof createEqChain> | null = null;
  private master: GainNode | null = null;
  private startedAt = 0; // context time when playback (re)started
  private startPos = 0; // timeline position at that moment
  private endsAt = 0;
  private paused = 0; // position while stopped
  playing = false;
  // Slowed playback (0.5×–0.9×) keeps the pitch: the cut is mixed down once and played through an <audio> element,
  // which can slow down without making the music lower. At 1× the live graph above is used.
  rate = 1;
  preparing = false;
  private media: HTMLAudioElement | null = null;
  private mediaKey = "";
  private mediaUrl = "";
  private listeners = new Set<Listener>();
  // A copy of what's playing, for recording a video with the music in it (see record()).
  private tap: MediaStreamAudioDestinationNode | null = null;

  context() {
    this.ctx ||= new AudioContext();
    return this.ctx;
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private emit() {
    for (const listener of this.listeners) listener();
  }

  async decode(blob: Blob) {
    return this.context().decodeAudioData(await blob.arrayBuffer());
  }

  remember(sourceId: string, buffer: AudioBuffer) {
    this.buffers.set(sourceId, buffer);
    this.peaks.set(sourceId, computePeaks(buffer));
  }

  // Decode a saved song (once).
  load(source: Source): Promise<AudioBuffer | null> {
    const have = this.buffers.get(source.id);
    if (have) return Promise.resolve(have);
    let pending = this.loading.get(source.id);
    if (!pending) {
      pending = (async () => {
        const blob = await getMedia(source);
        if (!blob) throw new Error("missing");
        const buffer = await this.decode(blob);
        this.remember(source.id, buffer);
        return buffer;
      })().catch(() => {
        this.loading.delete(source.id); // try again next time (e.g. after signing in to Google)
        return null;
      });
      this.loading.set(source.id, pending);
    }
    return pending;
  }

  // How long after the app plays a sound it comes out of the speakers, in seconds (for tapping along).
  latency() {
    const ctx = this.ctx;
    return ctx ? (ctx.baseLatency || 0) + (ctx.outputLatency || 0) : 0;
  }

  position() {
    if (this.playing && this.rate !== 1 && this.media) return this.media.currentTime;
    if (!this.playing || !this.ctx) return this.paused;
    return this.startPos + (this.ctx.currentTime - this.startedAt);
  }

  seek(project: Project, time: number) {
    const t = Math.max(0, Math.min(time, timelineDuration(project)));
    if (this.playing) this.play(project, t);
    else {
      this.paused = t;
      this.emit();
    }
  }

  // Play the cut from a time, stopping at `until` (the end of the cut when left out).
  play(project: Project, from = this.position(), until?: number) {
    this.stopSolo();
    if (this.rate !== 1) {
      void this.playSlowed(project, from, until);
      return;
    }
    const ctx = this.context();
    void ctx.resume();
    this.stopNodes();
    const duration = timelineDuration(project);
    if (from >= duration - 0.01) from = 0;
    this.eq = createEqChain(ctx, project.eq.gains);
    this.master = ctx.createGain();
    this.master.gain.value = dbToGain(project.masterGainDb);
    this.eq.output.connect(this.master).connect(ctx.destination);
    if (this.tap) this.master.connect(this.tap);
    const when = ctx.currentTime + 0.03;
    this.nodes = scheduleClips(ctx, project, this.buffers, this.eq.input, from, when);
    this.startedAt = when;
    this.startPos = from;
    this.endsAt = Math.min(duration, until ?? duration);
    this.playing = true;
    this.emit();
    this.watchEnd();
  }

  // Rebuild the graph after an edit, keeping the position.
  refresh(project: Project) {
    if (this.playing) this.play(project, this.position());
  }

  pause() {
    this.paused = this.position();
    this.stopNodes();
    this.media?.pause();
    this.playing = false;
    this.emit();
  }

  toggle(project: Project) {
    if (this.preparing) return;
    if (this.playing) this.pause();
    else this.play(project, this.paused);
  }

  setEq(gains: number[]) {
    this.eq?.filters.forEach((filter, i) => filter.gain.setTargetAtTime(gains[i] ?? 0, filter.context.currentTime, 0.02));
  }

  setMaster(db: number) {
    this.master?.gain.setTargetAtTime(dbToGain(db), this.master.context.currentTime, 0.02);
  }

  // An audio stream of the music as it plays (clean, straight from the app rather than through a microphone), with an
  // optional microphone mixed in, for recording a dance video. Call the returned function to stop mixing the mic.
  recordStream(mic?: MediaStream) {
    const ctx = this.context();
    void ctx.resume();
    if (!this.tap) {
      this.tap = ctx.createMediaStreamDestination();
      if (this.master && this.playing) this.master.connect(this.tap);
    }
    const micNode = mic ? ctx.createMediaStreamSource(mic) : null;
    micNode?.connect(this.tap);
    return { stream: this.tap.stream, stop: () => micNode?.disconnect() };
  }

  // Change the playback speed, keeping the position (and playing on if it was playing).
  setRate(project: Project, rate: number) {
    if (rate === this.rate) return;
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.rate = rate;
    this.emit();
    if (wasPlaying) this.play(project, this.paused);
    else if (rate !== 1) void this.prepareSlowed(project);
  }

  private slowedKey(project: Project) {
    return JSON.stringify([project.clips, project.sources.map((s) => s.id), project.eq.gains, project.masterGainDb]);
  }

  // Mix the cut down for slowed playback, once per version of the cut.
  private async prepareSlowed(project: Project) {
    const key = this.slowedKey(project);
    if (this.media && this.mediaKey === key) return this.media;
    this.preparing = true;
    this.emit();
    try {
      const url = URL.createObjectURL(encodeWav(await this.render(project)));
      if (this.mediaUrl) URL.revokeObjectURL(this.mediaUrl);
      this.mediaUrl = url;
      this.mediaKey = key;
      this.media ||= new Audio();
      this.media.preservesPitch = true;
      this.media.src = url;
      await new Promise<void>((resolve) => {
        if (this.media!.readyState >= 1) resolve();
        else this.media!.addEventListener("loadedmetadata", () => resolve(), { once: true });
      });
      return this.media;
    } finally {
      this.preparing = false;
      this.emit();
    }
  }

  private async playSlowed(project: Project, from: number, until?: number) {
    this.stopNodes();
    const duration = timelineDuration(project);
    if (from >= duration - 0.01) from = 0;
    const media = await this.prepareSlowed(project);
    if (this.rate === 1) return; // switched back while preparing
    media.playbackRate = this.rate;
    media.currentTime = from;
    this.endsAt = Math.min(duration, until ?? duration);
    try {
      await media.play();
    } catch {
      return;
    }
    this.playing = true;
    this.emit();
    this.watchEnd();
  }

  private watchEnd() {
    const tick = () => {
      if (!this.playing) return;
      if (this.position() >= this.endsAt) {
        this.pause();
        this.paused = this.endsAt;
        this.emit();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private stopNodes() {
    for (const node of this.nodes) {
      try {
        node.stop();
      } catch {
        // already stopped
      }
      node.disconnect();
    }
    this.nodes = [];
    this.eq?.output.disconnect();
    this.master?.disconnect();
  }

  // One song on its own (for the trimmer on the Music page), from one song time to another. Stops the cut.
  private solo: { node: AudioBufferSourceNode; startedAt: number; from: number; to: number } | null = null;

  async playSource(source: Source, from: number, to: number) {
    if (this.playing) this.pause();
    this.stopSolo();
    const buffer = await this.load(source);
    if (!buffer || to - from < 0.05) return;
    const ctx = this.context();
    void ctx.resume();
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    const when = ctx.currentTime + 0.03;
    node.start(when, from, to - from);
    const solo = { node, startedAt: when, from, to };
    node.onended = () => {
      if (this.solo === solo) this.stopSolo();
    };
    this.solo = solo;
    this.emit();
  }

  // Where the song playing on its own is, in song seconds, or null.
  soloPosition() {
    if (!this.solo || !this.ctx) return null;
    return Math.min(this.solo.to, this.solo.from + Math.max(0, this.ctx.currentTime - this.solo.startedAt));
  }

  stopSolo() {
    if (!this.solo) return;
    const { node } = this.solo;
    this.solo = null;
    try {
      node.stop();
    } catch {
      // already stopped
    }
    node.disconnect();
    this.emit();
  }

  // The whole cut, mixed down, at 44.1 kHz stereo.
  async render(project: Project) {
    await Promise.all(project.sources.map((source) => this.load(source)));
    const sampleRate = 44100;
    const duration = timelineDuration(project);
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * sampleRate)), sampleRate);
    const eq = createEqChain(ctx, project.eq.gains);
    const master = ctx.createGain();
    master.gain.value = dbToGain(project.masterGainDb);
    eq.output.connect(master).connect(ctx.destination);
    scheduleClips(ctx, project, this.buffers, eq.input, 0, 0);
    return ctx.startRendering();
  }
}

export const engine = new Engine();

// 16-bit PCM WAV.
export function encodeWav(buffer: AudioBuffer) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const length = buffer.length * channels * 2;
  const view = new DataView(new ArrayBuffer(44 + length));
  const write = (offset: number, text: string) => [...text].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, 36 + length, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, length, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let c = 0; c < channels; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([view], { type: "audio/wav" });
}
