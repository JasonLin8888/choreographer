// A song from a YouTube link, through the server (api/auth/youtube.js), downloaded in pieces so each answer stays
// under the host's size limit. Returns it as a file, to add like an upload.
interface Details { id: string; title: string; author: string; duration: number; mime: string; size: number; piece: number }

async function ask(query: string): Promise<Response> {
  const res = await fetch(`/api/auth/youtube?${query}`, { credentials: "same-origin" });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `The server answered ${res.status}.`);
  }
  return res;
}

export async function songFromYouTube(link: string, onProgress: (fraction: number, title?: string) => void): Promise<File> {
  const details: Details = await (await ask(`url=${encodeURIComponent(link)}`)).json();
  onProgress(0, details.title);
  const parts: ArrayBuffer[] = [];
  let got = 0;
  while (got < details.size) {
    const to = Math.min(details.size, got + details.piece) - 1;
    const part = await (await ask(`id=${details.id}&from=${got}&to=${to}`)).arrayBuffer();
    if (!part.byteLength) throw new Error("The download stopped partway. Try again.");
    parts.push(part);
    got += part.byteLength;
    onProgress(got / details.size, details.title);
  }
  const ext = details.mime === "audio/mp4" ? "m4a" : details.mime.split("/")[1] ?? "audio";
  const name = details.title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "YouTube song";
  return new File(parts, `${name}.${ext}`, { type: details.mime });
}
