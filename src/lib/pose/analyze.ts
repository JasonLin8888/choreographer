import { emptyTrack, LANDMARKS, placePoses, SLOTS, type PoseTrack } from "./track";

// Finding the dancers' poses through a video with Google's MediaPipe Pose Landmarker, on this computer (the video
// isn't uploaded anywhere). MediaPipe's code (14 MB, about 3 MB compressed) and the pose model (9.4 MB) are downloaded from
// Google's servers the first time, then the browser keeps them. The app's own code only loads it when it's used.

const VERSION = "1.5.0"; // the @mediapipe/tasks-vision version in package.json
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task";
export const SAMPLE_FPS = 15;

type Landmarker = import("@mediapipe/tasks-vision").PoseLandmarker;
let landmarker: Promise<Landmarker> | null = null;
let stamp = 0; // MediaPipe wants times that only go up, across videos too
export let delegate: "GPU" | "CPU" | null = null; // which one MediaPipe ended up using

function load() {
  landmarker ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks(WASM);
    const options = (delegate: "GPU" | "CPU") => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: "VIDEO" as const,
      numPoses: SLOTS,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      const made = await PoseLandmarker.createFromOptions(files, options("GPU"));
      delegate = "GPU";
      return made;
    } catch {
      const made = await PoseLandmarker.createFromOptions(files, options("CPU"));
      delegate = "CPU";
      return made;
    }
  })().catch((e) => {
    landmarker = null;
    throw e;
  });
  return landmarker;
}

export interface Progress {
  stage: "loading" | "finding";
  fraction: number;
  secondsLeft: number | null; // once it's measured how fast this computer is
}

function seek(v: HTMLVideoElement, t: number) {
  return new Promise<void>((resolve, reject) => {
    const done = () => { v.removeEventListener("seeked", done); v.removeEventListener("error", fail); resolve(); };
    const fail = () => { v.removeEventListener("seeked", done); v.removeEventListener("error", fail); reject(new Error("The video couldn't be read")); };
    v.addEventListener("seeked", done);
    v.addEventListener("error", fail);
    v.currentTime = t;
  });
}

// Go through the video SAMPLE_FPS times a second. Stops (throwing an AbortError) when `signal` is aborted.
export async function analyzePoses(file: Blob, onProgress: (p: Progress) => void, signal: AbortSignal): Promise<PoseTrack> {
  onProgress({ stage: "loading", fraction: 0, secondsLeft: null });
  const detector = await load();
  signal.throwIfAborted();
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error("The video couldn't be read"));
    });
    const duration = v.duration;
    const count = Math.max(1, Math.floor(duration * SAMPLE_FPS) + 1);
    const track = emptyTrack(count, SAMPLE_FPS, duration, v.videoWidth, v.videoHeight);
    const last: Parameters<typeof placePoses>[3] = Array(SLOTS).fill(null);
    let started = performance.now();
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      await seek(v, Math.min(i / SAMPLE_FPS, duration - 0.01));
      stamp += Math.round(1000 / SAMPLE_FPS);
      const result = detector.detectForVideo(v, stamp);
      const found = result.landmarks.map((pose) => {
        const p = new Float32Array(LANDMARKS * 3);
        pose.forEach((l, j) => { p[j * 3] = l.x; p[j * 3 + 1] = l.y; p[j * 3 + 2] = l.visibility ?? 1; });
        return p;
      });
      placePoses(track, i, found, last);
      if (i === 4) started = performance.now(); // the first few are slower (warming up), so the timing starts after them
      if (i % 5 === 0 || i === count - 1) {
        const elapsed = (performance.now() - started) / 1000;
        onProgress({ stage: "finding", fraction: (i + 1) / count, secondsLeft: i >= 15 ? (elapsed / (i - 4)) * (count - i - 1) : null });
        await new Promise((r) => setTimeout(r, 0)); // let the page draw
      }
    }
    return track;
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}
