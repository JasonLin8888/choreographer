import { encodeWav } from "./lib/audio/engine";
import { importSongs, totalSourceSeconds } from "./lib/project";
import { useProject } from "./lib/store";

// Development only: make a test song (a kick on every beat, a high click on every count 1) and add it to the open
// project, so the cut can be tried without real music. In the console: __choreo.addTestSong(100, 40, "Test A")
async function makeSong(bpm: number, seconds: number, firstBeat = 0.5) {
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
  }
  return encodeWav(await ctx.startRendering());
}

async function addTestSong(bpm = 100, seconds = 40, name = `Test ${bpm} BPM`) {
  const blob = await makeSong(bpm, seconds);
  const file = new File([blob], `${name}.wav`, { type: "audio/wav" });
  const { project, commit } = useProject.getState();
  if (!project) throw new Error("Open a project first");
  const result = await importSongs([file], totalSourceSeconds(project));
  commit((p) => ({ ...p, sources: [...p.sources, ...result.sources] }));
  return result.sources.map((s) => ({ name: s.name, bpm: s.bpm, count1: s.count1 }));
}

(window as unknown as { __choreo: unknown }).__choreo = { addTestSong, store: useProject };
