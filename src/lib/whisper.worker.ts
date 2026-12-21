/// <reference lib="webworker" />
// Speech recognition for word timing, off the main thread: Whisper (OpenAI's speech recognizer) run in the browser by
// transformers.js. The model downloads from Hugging Face the first time and the browser keeps it (Cache Storage), so
// songs never leave this computer. Messages in: { type: "load" } and { type: "hear", id, audio (16 kHz mono), language }.
// Messages out: { type: "progress", loaded, total } while downloading, { type: "ready", device }, { type: "heard", id,
// words }, { type: "error", id?, message }.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";

// The "_timestamped" exports keep Whisper's cross-attention, which word timestamps are worked out from.
const MODEL = "onnx-community/whisper-small_timestamped";
env.allowLocalModels = false;

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
// WebAssembly on the processor, not WebGPU: with these 8-bit weights it was faster here (13.6 s against 17.5 s for
// 12 s of audio), it works in every browser, and WebGPU's faster float weights would be another 400 MB download.
const device = "wasm";

// Per-file download progress, added up.
const files = new Map<string, { loaded: number; total: number }>();

function load() {
  if (asr) return asr;
  asr = pipeline("automatic-speech-recognition", MODEL, {
    device,
    dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== "progress" || !p.file) return;
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
      let loaded = 0;
      let total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      postMessage({ type: "progress", loaded, total });
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>;
  asr.catch(() => { asr = null; });
  return asr;
}

// Japanese and Chinese aren't written with spaces, so their words are found character by character; transformers.js
// only does that when it sees the language in the output, which a forced language leaves out.
const LANGUAGE_NAMES: Record<string, string> = { ja: "japanese", zh: "chinese" };

interface Chunk {
  text: string;
  timestamp: [number, number | null];
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data as { type: "load" } | { type: "hear"; id: number; audio: Float32Array; language: string | null };
  try {
    const recognizer = await load();
    if (msg.type === "load") {
      postMessage({ type: "ready", device });
      return;
    }
    const tokenizer = recognizer.tokenizer as unknown as { combineTokensIntoWords: (t: number[], l: string | null, ...rest: unknown[]) => unknown; __plain?: (t: number[], l: string | null, ...rest: unknown[]) => unknown };
    tokenizer.__plain ??= tokenizer.combineTokensIntoWords.bind(tokenizer);
    const name = msg.language ? LANGUAGE_NAMES[msg.language] ?? null : null;
    tokenizer.combineTokensIntoWords = (t, l, ...rest) => tokenizer.__plain!(t, l ?? name, ...rest);
    const out = (await recognizer(msg.audio, {
      return_timestamps: "word",
      task: "transcribe",
      ...(msg.language ? { language: msg.language } : {}),
    })) as { text: string; chunks?: Chunk[] };
    const words = (out.chunks ?? []).map((c) => ({ text: c.text, start: c.timestamp[0], end: c.timestamp[1] ?? c.timestamp[0] }));
    postMessage({ type: "heard", id: msg.id, words, text: out.text });
  } catch (err) {
    postMessage({ type: "error", id: msg.type === "hear" ? msg.id : undefined, message: err instanceof Error ? err.message : String(err) });
  }
};
