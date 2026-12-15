import { encodeWav, engine } from "./lib/audio/engine";
import { importSongs, totalSourceSeconds } from "./lib/project";
import { useProject } from "./lib/store";

// Development only: make a test song (a kick on every beat, a high click on every count 1) and add it to the open
// project, so the cut can be tried without real music. In the console: __choreo.addTestSong(100, 40, "Test A")
// With accents, some beats also get a snare-like hit in a fixed pseudo-random pattern, so the song isn't perfectly
// regular (needed to test lining videos up by sound, which can't tell identical beats apart).
async function makeSong(bpm: number, seconds: number, firstBeat = 0.5, accents = false) {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const period = 60 / bpm;
  for (let i = 0, t = firstBeat; t < seconds - 0.2; i++, t += period) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const one = i % 8 === 0;
    osc.frequency.setValueAtTime(one ? 1200 : 140, t);
    osc.frequency.exponentialRampToValueAtTime(one ? 900 : 50, t + 0.12);
    gain.gain.setValueAtTime(one ? 0.6 : 0.8, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
    if (accents && (Math.sin(i * 12.9898) * 43758.5453) % 1 > 0.55) {
      const at = t + period / 2;
      const hit = ctx.createOscillator();
      const g = ctx.createGain();
      hit.type = "square";
      hit.frequency.setValueAtTime(400 + ((i * 37) % 5) * 120, at);
      g.gain.setValueAtTime(0.5, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
      hit.connect(g).connect(ctx.destination);
      hit.start(at);
      hit.stop(at + 0.12);
    }
  }
  return encodeWav(await ctx.startRendering());
}

async function addTestSong(bpm = 100, seconds = 40, name = `Test ${bpm} BPM`, accents = false) {
  const blob = await makeSong(bpm, seconds, 0.5, accents);
  const file = new File([blob], `${name}.wav`, { type: "audio/wav" });
  const { project, commit } = useProject.getState();
  if (!project) throw new Error("Open a project first");
  const result = await importSongs([file], totalSourceSeconds(project));
  commit((p) => ({ ...p, sources: [...p.sources, ...result.sources] }));
  return result.sources.map((s) => ({ name: s.name, bpm: s.bpm, count1: s.count1 }));
}

(window as unknown as { __choreo: unknown }).__choreo = { addTestSong, store: useProject, engine };
