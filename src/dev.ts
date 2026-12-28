import { encodeWav, engine } from "./lib/audio/engine";
import { fakeSignIn } from "./lib/google/auth";
import { fake } from "./lib/google/drive";
import { importSongs, newProject, totalSourceSeconds } from "./lib/project";
import { saveProject } from "./lib/storage";
import { useProject } from "./lib/store";

// Development only: make a test song (a kick on every beat, a high click on every count 1) and add it to the open
// project, so the cut can be tried without real music. In the console: __choreo.addTestSong(100, 40, "Test A")
// With accents, some beats also get a snare-like hit in a fixed pseudo-random pattern, so the song isn't perfectly
// regular (needed to test lining videos up by sound, which can't tell identical beats apart).
// __choreo.makeTestVideo(12, 3) makes a video with the cut's sound from 3 s in, for Record's and Rehearsal's uploads.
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

// A test "rehearsal video": a moving dot and a clock, with the music cut's sound from `from` seconds in, recorded in
// real time (so it takes `seconds` to make). Upload it with the stage's file input to test lining up and comments.
async function makeTestVideo(seconds = 12, from = 3) {
  const { project } = useProject.getState();
  if (!project?.clips.length) throw new Error("Put music on the timeline first");
  const cut = await engine.render(project);
  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const src = ctx.createBufferSource();
  src.buffer = cut;
  src.connect(dest);
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const g = canvas.getContext("2d")!;
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const mime = MediaRecorder.isTypeSupported("video/mp4") ? "video/mp4" : "video/webm";
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const t0 = performance.now();
  const timer = window.setInterval(() => {
    const t = (performance.now() - t0) / 1000;
    g.fillStyle = "#223";
    g.fillRect(0, 0, 640, 360);
    g.fillStyle = "#f2b84b";
    g.beginPath();
    g.arc(320 + 200 * Math.sin(t * 2), 180, 30, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff";
    g.font = "28px sans-serif";
    g.fillText(t.toFixed(2), 20, 40);
  }, 1000 / 30);
  rec.start();
  src.start(0, from);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const stopped = new Promise((r) => (rec.onstop = r));
  rec.stop();
  await stopped;
  clearInterval(timer);
  src.stop();
  void ctx.close();
  return new File(chunks, `Test rehearsal.${mime.endsWith("mp4") ? "mp4" : "webm"}`, { type: mime });
}

// A fake Google Drive, for trying the Drive features without a Google project: __choreo.fakeDrive() signs in a made-up
// user; link the folder "fake-rehearsal-folder-1" (its link can be pasted as is). __choreo.addDriveVideo(12, 3) puts a
// test video in it, as if someone had uploaded one from their phone; readOnly makes saving there fail (like a folder
// the user can only view), to try the app's fallback folder.
function fakeDrive({ readOnly = false } = {}) {
  fakeSignIn({ name: "Test Choreographer", email: "test@example.com" });
  if (readOnly) fake.readOnly.add("fake-rehearsal-folder-1");
  else fake.readOnly.delete("fake-rehearsal-folder-1");
  return "fake-rehearsal-folder-1";
}
async function addDriveVideo(seconds = 12, from = 3, name = `Rehearsal ${fake.files.length + 1}`) {
  const file = await makeTestVideo(seconds, from);
  return fake.add(new File([file], `${name}.${file.name.split(".").pop()}`, { type: file.type }), `${name}.${file.name.split(".").pop()}`, "fake-rehearsal-folder-1", undefined, seconds);
}

// A fresh test dance in one go: signed in to the fake Drive, a test song on the timeline, opened on `stage`.
// __choreo.testDance("record") → the dance's id.
async function testDance(stage = "record", name = "Test dance") {
  fakeDrive();
  const project = { ...newProject(name), ownerEmail: "test@example.com" };
  await saveProject(project);
  location.hash = `#/p/${project.id}/music`;
  for (let i = 0; i < 50 && useProject.getState().project?.id !== project.id; i++) await new Promise((r) => setTimeout(r, 100));
  await addTestSong(100, 40, "Test song", true);
  const source = useProject.getState().project!.sources[0];
  useProject.getState().commit((p) => ({ ...p, clips: [{ id: "c_test", sourceId: source.id, track: 0, start: 0, in: 0, out: source.duration, gainDb: 0, normalize: false, muffle: false, fadeIn: 0, fadeOut: 0 }] }));
  location.hash = `#/p/${project.id}/${stage}`;
  return project.id;
}

(window as unknown as { __choreo: unknown }).__choreo = { testDance, addTestSong, makeTestVideo, fakeDrive, addDriveVideo, fakeFiles: fake, store: useProject, engine };
