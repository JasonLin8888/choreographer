import { json } from "./_lib/google.js";
import { bearer, verifyIdToken } from "./_lib/idtoken.js";

// Groovy's assistant choreographer: Claude through Harvard HUIT's Bedrock endpoint (the Converse API). The page sends
// a question and a compact description of the moment in the dance (music, lyrics, notes, formation, and a few library
// entries it may cite); this asks Claude and hands back ideas as JSON. The key stays here: it's read from the server's
// environment and never sent to the page.
//
// Server settings (in .env.local for development, Vercel's Environment Variables when hosted):
// HUIT_BEDROCK_BASE_URL  the HUIT Bedrock endpoint
// HUIT_BEDROCK_MODEL     the model id (a Claude model)
// HUIT_BEDROCK_API_KEY   the key (or HUIT_API_KEY)
// VITE_GOOGLE_CLIENT_ID  to check the asker's Google ID token
//
// Only signed-in Groovy users may ask (so this isn't an open door to the class key), a few times a minute.

const TASKS = new Set(["ideas", "record", "blocking", "reply"]);
const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 400_000; // base64 characters per image (a 512px JPEG is ~40-80 KB)
const MAX_CONTEXT = 16_000;
const MAX_LIBRARY = 12;

// ---- a light per-person limit (in this server instance's memory) ----
const PER_MINUTE = 10;
const PER_DAY = 200;
const asked = new Map(); // email -> times (ms)
function allowed(email) {
  const now = Date.now();
  const times = (asked.get(email) ?? []).filter((t) => now - t < 24 * 3600_000);
  if (times.filter((t) => now - t < 60_000).length >= PER_MINUTE || times.length >= PER_DAY) {
    asked.set(email, times);
    return false;
  }
  times.push(now);
  asked.set(email, times);
  return true;
}

async function whoIsAsking(request) {
  const user = await verifyIdToken(bearer(request));
  if (user) return user;
  // DEVELOPMENT ONLY: the fake sign-in (__choreo.fakeDrive()) has no Google ID token. On this computer's own dev
  // server (never on Vercel, where NODE_ENV is "production"), let requests from localhost through as a test user.
  const host = new URL(request.url).hostname;
  if (process.env.NODE_ENV !== "production" && !process.env.VERCEL && (host === "localhost" || host === "127.0.0.1")) return { email: "dev@localhost", name: "Developer" };
  return null;
}

export const SYSTEM = `You are Groovy's assistant choreographer, working alongside the choreographer of a piece for a college Asian American dance troupe (AADT). The dancers range from trained to people who have never danced before.

How to help:
- Be concrete: name counts ("on 5-6"), body parts, levels (high, middle, floor), facings, directions, and who does what (everyone, a group, a soloist, a ripple order). Ideas should be learnable by the troupe in a rehearsal or two.
- Short, warm and encouraging; never preachy, never lecture. No filler.
- Think like a choreographer: moves, formations, dynamics (sharp vs soft, fast vs slow, stillness, accents), textures, contrast between parts. Suggest small groups, solos, canons and ripples when they fit, since this troupe usually has everyone doing the same thing.
- Use the music given (energy, builds, drops, quiet stretches, stretches with no singing) and the lyrics. Lyric images (water, a flower, a heart, spinning) can inspire an accent or two, but don't turn the whole dance into acting out the words.
- Build on the choreographer's notes rather than replacing them.

Credit and history (important: AADT puts understanding history and culture at the center of dance):
- You may state history, origins, creators or cultural facts ONLY when they come from the library entries provided in the request. Cite them by putting their ids in libraryIds, and set sourced: true.
- If an entry has a "respect" note, pass its point along in your suggestion (for example, learn it from someone who knows the tradition, or credit the style when performing).
- Anything not from the library is your own idea: set sourced: false, leave libraryIds empty, and do NOT attach any history, origin, creator or culture to it. Never invent sources, people, dates or URLs.

Safety: don't suggest flips, drops, lifts, inversions or knee-heavy floorwork without a short safety note (warm up, mats, spotters, learn it from someone trained) in howTo.

Always answer by calling submit_suggestions. "text" is a one- or two-sentence answer; suggestions are 2-4 distinct ideas (for a reply to a comment: "text" is the reply, written to the person, 1-3 sentences, and 0-2 suggestions).`;

const TOOL = {
  tools: [
    {
      toolSpec: {
        name: "submit_suggestions",
        description: "Give the answer and the choreography ideas.",
        inputSchema: {
          json: {
            type: "object",
            properties: {
              text: { type: "string", description: "A short answer, or the reply to a comment." },
              suggestions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string", description: "A few words." },
                    what: { type: "string", description: "The idea, concretely (counts, body parts, levels, who)." },
                    why: { type: "string", description: "Why it fits this music, lyric or moment." },
                    howTo: { type: "string", description: "How to do or teach it, with any safety note." },
                    part: { type: "string", description: "Who does it, if not everyone: a group's or dancer's name, or a ripple order." },
                    libraryIds: { type: "array", items: { type: "string" }, description: "Ids of the library entries this draws on (empty for your own idea)." },
                    sourced: { type: "boolean", description: "true only when it draws on library entries." },
                  },
                  required: ["title", "what", "why", "howTo", "libraryIds", "sourced"],
                },
              },
            },
            required: ["text", "suggestions"],
          },
        },
      },
    },
  ],
  toolChoice: { tool: { name: "submit_suggestions" } },
};

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

function cleanLibrary(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_LIBRARY).map((e) => ({
    id: str(e?.id, 80),
    text: str(e?.text, 1500),
    sources: Array.isArray(e?.sources) ? e.sources.slice(0, 6).map((s) => ({ title: str(s?.title, 200), url: str(s?.url, 500) })).filter((s) => /^https?:\/\//.test(s.url)) : [],
  })).filter((e) => e.id);
}

function cleanImages(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_IMAGES).filter((img) => typeof img?.data === "string" && img.data.length <= MAX_IMAGE_BYTES && /^[A-Za-z0-9+/=]+$/.test(img.data)).map((img) => ({ data: img.data, label: str(img.label, 120) }));
}

export async function POST(request) {
  const base = (process.env.HUIT_BEDROCK_BASE_URL ?? "").replace(/\/+$/, "");
  const model = process.env.HUIT_BEDROCK_MODEL ?? "";
  const key = process.env.HUIT_BEDROCK_API_KEY || process.env.HUIT_API_KEY || "";
  if (!base || !model || !key) return json({ error: "Groovy's assistant isn't set up on this server yet (it needs the HUIT Bedrock settings)." }, 503);

  const user = await whoIsAsking(request);
  if (!user) return json({ error: "Sign in with Google (the Drive button at the top) to ask Groovy." }, 401);
  if (!allowed(user.email)) return json({ error: "That's a lot of questions at once. Wait a minute and ask again." }, 429);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "The question didn't arrive whole." }, 400);
  }
  const task = TASKS.has(body?.task) ? body.task : "ideas";
  const context = str(body?.context, MAX_CONTEXT);
  const question = str(body?.question, 1500);
  const library = cleanLibrary(body?.library);
  const images = cleanImages(body?.images);

  const prompt = [
    `Task: ${task === "reply" ? "reply to this comment from the choreography team" : task === "blocking" ? "formation and staging ideas" : task === "record" ? "ideas from watching this take of the dance" : "choreography ideas"}.`,
    question && `${task === "reply" ? "The comment" : "The choreographer asks"}: ${question}`,
    `The moment in the dance:\n${context || "(no details)"}`,
    library.length ? `Library entries you may cite (id: entry):\n${library.map((e) => `[${e.id}] ${e.text}`).join("\n")}` : "No library entries for this; any idea is your own (sourced: false).",
    images.length ? `Attached: ${images.length} still frame${images.length > 1 ? "s" : ""} from the video (${images.map((i) => i.label).filter(Boolean).join("; ")}). The video may be mirrored.` : "",
  ].filter(Boolean).join("\n\n");

  const content = [
    ...images.map((img) => ({ image: { format: "jpeg", source: { bytes: img.data } } })),
    { text: prompt },
  ];

  let res;
  try {
    res = await fetch(`${base}/v2/model/${encodeURIComponent(model)}/converse`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key },
      body: JSON.stringify({
        system: [{ text: SYSTEM }],
        messages: [{ role: "user", content }],
        inferenceConfig: { maxTokens: 1800, temperature: 0.8 },
        toolConfig: TOOL,
      }),
      signal: AbortSignal.timeout(55_000),
    });
  } catch (e) {
    return json({ error: e?.name === "TimeoutError" ? "Claude took too long to answer. Try again." : "Couldn't reach Claude." }, 502);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200).replace(key, "…");
    return json({ error: `Claude (through HUIT) said ${res.status}.${detail ? ` ${detail}` : ""}` }, 502);
  }
  const out = await res.json().catch(() => null);
  const parts = out?.output?.message?.content ?? [];
  let input = parts.find((p) => p.toolUse)?.toolUse?.input;
  if (!input) {
    const text = parts.map((p) => p.text ?? "").join("");
    try {
      input = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? "");
    } catch {
      input = { text, suggestions: [] };
    }
  }

  // Sources come only from the library entries the page sent, never from the model.
  const byId = new Map(library.map((e) => [e.id, e]));
  const suggestions = (Array.isArray(input?.suggestions) ? input.suggestions : []).slice(0, 5).map((s) => {
    const libraryIds = (Array.isArray(s?.libraryIds) ? s.libraryIds : []).map(String).filter((id) => byId.has(id));
    const sources = [];
    for (const id of libraryIds) for (const src of byId.get(id).sources) if (!sources.some((x) => x.url === src.url)) sources.push(src);
    return {
      title: str(s?.title, 200),
      what: str(s?.what, 1500),
      why: str(s?.why, 1000),
      howTo: str(s?.howTo, 1500),
      part: str(s?.part, 200) || undefined,
      libraryIds,
      sourced: libraryIds.length > 0,
      sources,
    };
  }).filter((s) => s.title || s.what);

  return json({ text: str(input?.text, 2000), suggestions, usage: out?.usage ? { input: out.usage.inputTokens, output: out.usage.outputTokens } : undefined });
}
