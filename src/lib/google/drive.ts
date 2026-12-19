import { getToken, useGoogle } from "./auth";

// Google Drive, through its REST API (v3) with the signed-in person's token. Shared drives are included everywhere.
// In development a fake Drive in memory stands in when __choreo.fakeDrive() has signed in a made-up user.

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  modifiedTime?: string;
  duration?: number; // seconds, for videos Drive has processed
  appKind?: string; // what the app saved it as (song, rehearsal, final), for files the app made
  webViewLink?: string;
  folder?: string; // the subfolder it's in, inside the linked folder
}

export interface DriveFolder {
  id: string;
  name: string;
  webViewLink?: string;
}

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FIELDS = "id,name,mimeType,size,modifiedTime,webViewLink,videoMediaMetadata(durationMillis),appProperties";
const FOLDER = "application/vnd.google-apps.folder";

export class DriveError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

// A folder's id from a link someone pasted (drive.google.com/drive/folders/<id>, ?id=<id>, or the bare id).
export function folderIdFrom(text: string): string | null {
  const t = text.trim();
  const m = t.match(/\/folders\/([\w-]{10,})/) ?? t.match(/[?&]id=([\w-]{10,})/) ?? t.match(/^([\w-]{10,})$/);
  return m ? m[1] : null;
}

const isFake = () => Boolean(useGoogle.getState().session?.fake);

async function call(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await getToken()}` } });
  if (!res.ok) {
    let message = `Drive said ${res.status}.`;
    try {
      message = (await res.json()).error?.message ?? message;
    } catch {
      // not JSON
    }
    if (res.status === 404) message = "Drive couldn't find that folder or file, or your Google account can't see it.";
    throw new DriveError(message, res.status);
  }
  return res;
}

function toFile(f: Record<string, unknown>): DriveFile {
  const video = f.videoMediaMetadata as { durationMillis?: string } | undefined;
  const app = f.appProperties as Record<string, string> | undefined;
  return {
    id: f.id as string,
    name: f.name as string,
    mimeType: f.mimeType as string,
    size: f.size ? Number(f.size) : undefined,
    modifiedTime: f.modifiedTime as string | undefined,
    webViewLink: f.webViewLink as string | undefined,
    duration: video?.durationMillis ? Number(video.durationMillis) / 1000 : undefined,
    appKind: app?.choreographer,
  };
}

// The newest videos anywhere in the person's Drive (their own and ones shared with them), for picking a video when the
// dance has no linked folder.
export async function recentVideos(limit = 100): Promise<DriveFile[]> {
  if (isFake()) return fake.files.filter((f) => f.mimeType.startsWith("video/")).map(({ parent: _p, blob: _b, ...f }) => f);
  const q = encodeURIComponent("mimeType contains 'video/' and trashed = false");
  const body = await (await call(`${API}/files?q=${q}&fields=files(${FIELDS})&pageSize=${limit}&orderBy=modifiedTime desc&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json();
  return (body.files as Record<string, unknown>[]).map(toFile);
}

export async function getFolder(id: string): Promise<DriveFolder> {
  if (isFake()) return fake.getFolder(id);
  const f = await (await call(`${API}/files/${id}?fields=id,name,mimeType,webViewLink&supportsAllDrives=true`)).json();
  if (f.mimeType !== FOLDER) throw new DriveError("That link is to a file, not a folder. Open the folder in Drive and copy its link.");
  return { id: f.id, name: f.name, webViewLink: f.webViewLink };
}

// Everything (not trashed) of one kind ("video" or "audio") in a folder and the folders inside it, so videos sorted
// into folders by week or by date are found too. `folder` says which subfolder each one is in ("Week 3 / Tuesday").
const MAX_DEPTH = 6;
const MAX_FOLDERS = 300;

export async function listFolder(id: string, kind: "video" | "audio"): Promise<DriveFile[]> {
  if (isFake()) return fake.list(id, kind);
  const files: DriveFile[] = [];
  const queue: { id: string; path: string; depth: number }[] = [{ id, path: "", depth: 0 }];
  const seen = new Set<string>([id]);
  while (queue.length) {
    const folder = queue.shift()!;
    let page = "";
    do {
      const q = encodeURIComponent(`'${folder.id}' in parents and trashed = false and (mimeType contains '${kind}/' or mimeType = '${FOLDER}')`);
      const url = `${API}/files?q=${q}&fields=nextPageToken,files(${FIELDS})&pageSize=200&orderBy=createdTime&supportsAllDrives=true&includeItemsFromAllDrives=true${page ? `&pageToken=${page}` : ""}`;
      const body = await (await call(url)).json();
      for (const raw of body.files as Record<string, unknown>[]) {
        const f = toFile(raw);
        if (f.mimeType === FOLDER) {
          if (folder.depth + 1 <= MAX_DEPTH && seen.size < MAX_FOLDERS && !seen.has(f.id)) {
            seen.add(f.id);
            queue.push({ id: f.id, path: folder.path ? `${folder.path} / ${f.name}` : f.name, depth: folder.depth + 1 });
          }
        } else if (!files.some((x) => x.id === f.id)) files.push({ ...f, folder: folder.path || undefined }); // a file can sit in two folders
      }
      page = body.nextPageToken ?? "";
    } while (page);
  }
  return files;
}

// Download a file, reporting progress (0 to 1) when Drive says how big it is.
export async function download(id: string, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<Blob> {
  if (isFake()) return fake.download(id, onProgress);
  const res = await call(`${API}/files/${id}?alt=media&supportsAllDrives=true`, { signal });
  const total = Number(res.headers.get("Content-Length") ?? 0);
  const type = res.headers.get("Content-Type") ?? "";
  if (!res.body || !total || !onProgress) return res.blob();
  const reader = res.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array<ArrayBuffer>);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  return new Blob(chunks, { type });
}

// Upload a file into a folder (resumable upload, so big videos report progress). `kind` is remembered on the file so
// the app knows what it saved there (and doesn't take its own exports for rehearsal videos).
export async function upload(blob: Blob, name: string, folderId: string, kind: string, onProgress?: (fraction: number) => void): Promise<DriveFile> {
  if (isFake()) return fake.upload(blob, name, folderId, kind, onProgress);
  const start = await call(`${UPLOAD}/files?uploadType=resumable&supportsAllDrives=true&fields=${encodeURIComponent(FIELDS)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": blob.type || "application/octet-stream" },
    body: JSON.stringify({ name, parents: [folderId], appProperties: { choreographer: kind } }),
  });
  const session = start.headers.get("Location");
  if (!session) throw new DriveError("Drive didn't start the upload.");
  const body = await new Promise<Record<string, unknown>>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", session);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText)) : reject(new DriveError(`The upload to Drive failed (${xhr.status}).`, xhr.status)));
    xhr.onerror = () => reject(new DriveError("The upload to Drive failed. Check the internet connection."));
    xhr.send(blob);
  });
  return toFile(body);
}

// A folder the app makes in the person's own Drive, for when it isn't allowed to save into the linked folder.
// A folder with this name directly inside another one, if there is one.
export async function findFolder(name: string, parentId: string): Promise<DriveFolder | null> {
  if (isFake()) return fake.findFolder(name, parentId);
  const q = encodeURIComponent(`'${parentId}' in parents and trashed = false and mimeType = '${FOLDER}' and name = '${name.replace(/['\\]/g, "\\$&")}'`);
  const body = await (await call(`${API}/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=10&orderBy=createdTime&supportsAllDrives=true&includeItemsFromAllDrives=true`)).json();
  const f = (body.files as { id: string; name: string; webViewLink?: string }[])[0];
  return f ? { id: f.id, name: f.name, webViewLink: f.webViewLink } : null;
}

export async function makeFolder(name: string, parentId?: string): Promise<DriveFolder> {
  if (isFake()) return fake.makeFolder(name, parentId);
  const f = await (await call(`${API}/files?supportsAllDrives=true&fields=id,name,webViewLink`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ name, mimeType: FOLDER, ...(parentId ? { parents: [parentId] } : {}) }),
  })).json();
  return { id: f.id, name: f.name, webViewLink: f.webViewLink };
}

// ---- the fake Drive (development) ----

interface FakeFile extends DriveFile {
  parent: string;
  blob: Blob;
}

export const fake = {
  folders: new Map<string, DriveFolder>([["fake-rehearsal-folder-1", { id: "fake-rehearsal-folder-1", name: "Rehearsal videos (fake Drive)" }]]),
  files: [] as FakeFile[],
  readOnly: new Set<string>(), // folders the fake user can't save into
  async getFolder(id: string) {
    await pause();
    const folder = this.folders.get(id);
    if (!folder) throw new DriveError("Drive couldn't find that folder or file, or your Google account can't see it.", 404);
    return folder;
  },
  parents: new Map<string, string>(), // folder id → the folder it's in
  async list(id: string, kind: string) {
    await pause();
    const out: DriveFile[] = [];
    const walk = (folderId: string, path: string) => {
      for (const { parent, blob: _b, ...f } of this.files) if (parent === folderId && f.mimeType.startsWith(`${kind}/`)) out.push({ ...f, folder: path || undefined });
      for (const [child, parent] of this.parents) if (parent === folderId) walk(child, path ? `${path} / ${this.folders.get(child)!.name}` : this.folders.get(child)!.name);
    };
    walk(id, "");
    return out;
  },
  async findFolder(name: string, parentId: string) {
    await pause();
    for (const [child, parent] of this.parents) if (parent === parentId && this.folders.get(child)?.name === name) return this.folders.get(child)!;
    return null;
  },
  async download(id: string, onProgress?: (f: number) => void) {
    const file = this.files.find((f) => f.id === id);
    if (!file) throw new DriveError("Drive couldn't find that folder or file, or your Google account can't see it.", 404);
    for (let i = 1; i <= 5; i++) {
      await pause(120);
      onProgress?.(i / 5);
    }
    return file.blob;
  },
  async upload(blob: Blob, name: string, folderId: string, kind: string, onProgress?: (f: number) => void) {
    if (this.readOnly.has(folderId)) throw new DriveError("The user does not have sufficient permissions for this file.", 403);
    for (let i = 1; i <= 4; i++) {
      await pause(100);
      onProgress?.(i / 4);
    }
    return this.add(blob, name, folderId, kind);
  },
  async makeFolder(name: string, parentId?: string) {
    await pause();
    if (parentId && this.readOnly.has(parentId)) throw new DriveError("The user does not have sufficient permissions for this file.", 403);
    const folder = { id: `fake-folder-${this.folders.size + 1}-xxxxxxxx`, name };
    this.folders.set(folder.id, folder);
    if (parentId) this.parents.set(folder.id, parentId);
    return folder;
  },
  add(blob: Blob, name: string, parent: string, kind?: string, duration?: number): DriveFile {
    const file: FakeFile = { id: `fake-file-${this.files.length + 1}-xxxxxxxx`, name, mimeType: blob.type, size: blob.size, modifiedTime: new Date().toISOString(), duration, appKind: kind, parent, blob };
    this.files.push(file);
    const { parent: _p, blob: _b, ...out } = file;
    return out;
  },
};

const pause = (ms = 150) => new Promise((r) => setTimeout(r, ms));
