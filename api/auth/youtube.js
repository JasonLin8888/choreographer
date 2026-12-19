// The Music page's "paste a YouTube link" (see ../_lib/youtube.js). It sits under /api/auth so the sign-in cookie
// reaches it: only signed-in people can use it, so it can't be used by anyone on the internet to download videos.
//   GET ?url=<link>                 the song's details: { id, title, author, duration, mime, size }
//   GET ?id=<id>&from=<byte>&to=<byte>  a piece of its audio (at most 3 MB, under Vercel's 4.5 MB response limit)
import { json, readSession } from "../_lib/google.js";
import { YouTubeError, audioStream, videoId } from "../_lib/youtube.js";

const PIECE = 3 * 1024 * 1024;

export async function GET(request) {
  // On the dev server there's no sign-in when testing with the fake Drive, so it isn't checked there.
  if (process.env.VERCEL && !(await readSession(request))) return json({ error: "Sign in with Google to download from YouTube." }, 401);
  const params = new URL(request.url).searchParams;
  try {
    if (params.has("url")) {
      const id = videoId(params.get("url"));
      if (!id) return json({ error: "That doesn't look like a YouTube link." }, 400);
      const { url: _u, ...details } = await audioStream(id);
      return json({ id, ...details, piece: PIECE });
    }
    const id = videoId(params.get("id"));
    const from = Number(params.get("from"));
    const to = Math.min(Number(params.get("to")), from + PIECE - 1);
    if (!id || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from) return json({ error: "Bad request." }, 400);
    const stream = await audioStream(id);
    const res = await fetch(stream.url, { headers: { Range: `bytes=${from}-${to}` } });
    if (!res.ok) return json({ error: `YouTube answered ${res.status} for the sound.` }, 502);
    return new Response(await res.arrayBuffer(), { status: 200, headers: { "Content-Type": stream.mime, "Cache-Control": "no-store" } });
  } catch (e) {
    return json({ error: e instanceof YouTubeError ? e.message : `Couldn't download it: ${e instanceof Error ? e.message : e}` }, 502);
  }
}
