// Getting a song's sound from a YouTube link, for the Music page. A web page can't do this itself (YouTube doesn't
// let other sites read its files), so the server finds the audio-only stream with youtubei.js and passes it on.
//
// YouTube's iOS app interface hands out plain stream addresses; the others need YouTube's own player code run to
// unscramble them, which is done in a sandbox (node:vm) as a fallback. Stream addresses only work from the machine
// that asked for them, so each piece the page downloads is looked up again here and passed through.
import vm from "node:vm";
import { Innertube, Log, Platform } from "youtubei.js";

Log.setLevel(Log.Level.ERROR); // not its warnings about parts of YouTube's answers it doesn't know yet

Platform.shim.eval = async (data, env) => {
  const props = [];
  if (env.n) props.push(`n: exportedVars.nFunction(${JSON.stringify(env.n)})`);
  if (env.sig) props.push(`sig: exportedVars.sigFunction(${JSON.stringify(env.sig)})`);
  return vm.runInNewContext(`(function(){${data.output}\nreturn { ${props.join(", ")} }})()`, {}, { timeout: 5000 });
};

const CLIENTS = ["IOS", "WEB", "MWEB"];
let session = null; // kept while the server stays warm

async function innertube() {
  session ??= Innertube.create({ generate_session_locally: true, retrieve_player: true }).catch((e) => {
    session = null;
    throw e;
  });
  return session;
}

// The video's id from any kind of YouTube link (watch, youtu.be, shorts, music.youtube.com), or a bare id.
export function videoId(text) {
  const t = String(text ?? "").trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  try {
    const url = new URL(t.startsWith("http") ? t : `https://${t}`);
    const host = url.hostname.replace(/^(www|m|music)\./, "");
    if (host === "youtu.be") return url.pathname.slice(1, 12) || null;
    if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
    const v = url.searchParams.get("v");
    if (v) return v.slice(0, 11);
    const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export class YouTubeError extends Error {}

// The best audio-only stream: its address (good for a few hours, from this machine only) and details.
export async function audioStream(id) {
  const yt = await innertube();
  let reason = "";
  for (const client of CLIENTS) {
    try {
      const info = await yt.getBasicInfo(id, { client });
      const status = info.playability_status;
      if (status?.status && status.status !== "OK") {
        reason = status.reason || status.status;
        if (status.status === "ERROR" || status.status === "UNPLAYABLE") break; // private, removed, or blocked everywhere
        continue;
      }
      // Prefer AAC (M4A): every browser can read it.
      const formats = (info.streaming_data?.adaptive_formats ?? []).filter((f) => f.has_audio && !f.has_video);
      const best = formats.filter((f) => f.mime_type.startsWith("audio/mp4")).sort((a, b) => b.bitrate - a.bitrate)[0] ?? formats.sort((a, b) => b.bitrate - a.bitrate)[0];
      if (!best) continue;
      const url = await best.decipher(yt.session.player);
      return {
        url,
        mime: best.mime_type.split(";")[0],
        size: Number(best.content_length) || 0,
        title: info.basic_info.title ?? "YouTube audio",
        author: info.basic_info.author ?? "",
        duration: info.basic_info.duration ?? 0,
      };
    } catch (e) {
      reason ||= e instanceof Error ? e.message : String(e);
    }
  }
  throw new YouTubeError(/sign in|bot/i.test(reason) ? "YouTube is refusing to send this song to Groovy's server right now. Try again later, or upload the file." : reason ? `YouTube said: ${reason}` : "Couldn't find the sound of that video.");
}
