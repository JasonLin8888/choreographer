import { DriveError, findFolder, getFolder, listFolder, makeFolder, recentVideos, upload, type DriveFile } from "./google/drive";
import { getMedia } from "./media";
import { saveFile } from "./storage";
import { extensionFor, videoDuration } from "./video";
import { useProject } from "./store";
import type { DriveLink, Take } from "./types";
import { uid } from "./util";

// Keeping a dance and its Drive folder in step: linking the folder, adding the folder's new videos to Rehearsal, and
// saving the app's own files (songs, uploaded videos, exports) to Drive.

const project = () => useProject.getState().project!;
const commit = useProject.getState().commit;

export async function linkFolder(folderId: string): Promise<DriveLink> {
  const folder = await getFolder(folderId);
  const link: DriveLink = { folderId: folder.id, folderName: folder.name, url: folder.webViewLink, hidden: [] };
  commit((p) => ({ ...p, drive: link }));
  return link;
}

export function unlinkFolder() {
  commit((p) => ({ ...p, drive: null }));
}

// Final exports ("final"), final recordings uploaded in the final edit ("recording") and takes from Record ("take")
// aren't rehearsal videos.
export const isVideoFromRehearsal = (f: DriveFile) => f.appKind !== "final" && f.appKind !== "recording" && f.appKind !== "take" && f.appKind !== "demo";

// The linked folder's videos (and its subfolders') that aren't in the dance yet, newest first, to pick from. Videos
// taken out of the app ("Remove") aren't offered, nor final exports; Rehearsal also leaves out final recordings.
export async function newVideos(forFinal = false): Promise<DriveFile[]> {
  const link = project().drive;
  if (!link) return [];
  const files = await listFolder(link.folderId, "video");
  const p = project();
  const known = new Set([...p.takes.map((t) => t.driveId), ...(p.drive?.hidden ?? [])]);
  return files.filter((f) => !known.has(f.id) && (forFinal ? f.appKind !== "final" && f.appKind !== "demo" : isVideoFromRehearsal(f))).sort((a, b) => Date.parse(b.modifiedTime ?? "0") - Date.parse(a.modifiedTime ?? "0"));
}

// Videos to pick the final recording from: the linked folder's, or with no folder linked, the newest videos anywhere in
// the person's Drive.
export async function videosForFinal(): Promise<DriveFile[]> {
  if (project().drive) return newVideos(true);
  const p = project();
  const known = new Set(p.takes.map((t) => t.driveId));
  return (await recentVideos()).filter((f) => !known.has(f.id) && f.appKind !== "final" && f.appKind !== "demo");
}

// Add picked Drive videos to Record's takes, Rehearsal or the final edit (each downloads when it's first opened).
// Returns the new takes.
export function addVideos(files: DriveFile[], kind: "take" | "rehearsal" | "final" = "rehearsal"): Take[] {
  const added: Take[] = files.map((f) => {
    const id = uid("t_");
    return { id, name: f.name.replace(/\.[^.]+$/, ""), folder: f.folder, fileKey: `take_${id}`, mime: f.mimeType, duration: f.duration ?? 0, start: 0, origin: "uploaded", kind: kind === "take" ? undefined : kind, synced: "unsynced", createdAt: f.modifiedTime ? Date.parse(f.modifiedTime) : Date.now(), driveId: f.id };
  });
  if (added.length) commit((p) => ({ ...p, takes: [...p.takes, ...added] }));
  return added;
}

// The app's own files (songs, uploads, exports) go in a "Groovy" folder inside the linked folder, so they don't mix
// with the troupe's videos. If Drive won't let this account add to the linked folder (it may only be allowed to view
// it), the app makes a folder of its own in the person's Drive and saves there instead.
export const APP_FOLDER = "Groovy";

// Without a linked folder, the app's files go into "Groovy/<dance name>" in the person's own Drive, so the dance has
// its music and videos on any computer they sign in on.
async function ownFolder(): Promise<string> {
  const known = project().ownFolder;
  if (known) return known.id;
  const root = (await findFolder(APP_FOLDER, "root")) ?? (await makeFolder(APP_FOLDER));
  const folder = await makeFolder(project().name, root.id);
  commit((p) => ({ ...p, ownFolder: { id: folder.id, name: `${APP_FOLDER}/${folder.name}` } }));
  return folder.id;
}

// Where the app's own files for this dance are saved, for messages ("Saved to …").
export const saveFolderName = (kind?: SaveKind) => {
  const p = project();
  const base = p.drive ? p.drive.saveFolderName ?? p.drive.folderName : p.ownFolder?.name ?? `${APP_FOLDER}/${p.name}`;
  return kind ? `${base}/${SUBFOLDER[kind]}` : base;
};

// What the app saves, and the subfolder of the Groovy folder each goes in: one per page.
export type SaveKind = "song" | "cut" | "take" | "rehearsal" | "recording" | "final" | "demo";
const SUBFOLDER: Record<SaveKind, string> = { song: "Music", cut: "Music cut", take: "Record", rehearsal: "Rehearsal", recording: "Final edit", final: "Final edit", demo: "Demo" };

// Subfolders found or made this visit, so two uploads at once don't make the same folder twice.
const subfolders = new Map<string, Promise<string>>();
function subfolder(base: string, name: string): Promise<string> {
  const key = `${base}/${name}`;
  let folder = subfolders.get(key);
  if (!folder) {
    folder = (async () => ((await findFolder(name, base)) ?? (await makeFolder(name, base))).id)();
    folder.catch(() => subfolders.delete(key));
    subfolders.set(key, folder);
  }
  return folder;
}

async function saveFolder(): Promise<string> {
  const link = project().drive;
  if (!link) return ownFolder();
  if (link.saveFolderId) return link.saveFolderId;
  let saveFolderId: string, saveFolderName: string, saveInside: boolean;
  try {
    const folder = (await findFolder(APP_FOLDER, link.folderId)) ?? (await makeFolder(APP_FOLDER, link.folderId));
    [saveFolderId, saveFolderName, saveInside] = [folder.id, folder.name, true];
  } catch (e) {
    if (!(e instanceof DriveError) || e.status !== 403) throw e;
    const own = await makeFolder(`Groovy – ${project().name}`);
    [saveFolderId, saveFolderName, saveInside] = [own.id, own.name, false];
  }
  commit((p) => ({ ...p, drive: p.drive && { ...p.drive, saveFolderId, saveFolderName, saveInside } }));
  return saveFolderId;
}

const forgetSaveFolder = () => commit((p) => ({ ...p, drive: p.drive && { ...p.drive, saveFolderId: undefined, saveFolderName: undefined, saveInside: undefined } }));

export async function saveToDrive(blob: Blob, name: string, kind: SaveKind, onProgress?: (f: number) => void): Promise<DriveFile> {
  const into = async (base: string) => upload(blob, name, await subfolder(base, SUBFOLDER[kind]), kind, onProgress);
  const target = await saveFolder();
  try {
    return await into(target);
  } catch (first) {
    subfolders.clear();
    let e = first;
    // Only the page's subfolder was deleted: make it again.
    if (e instanceof DriveError && e.status === 404) {
      try {
        return await into(target);
      } catch (again) {
        e = again;
      }
    }
    // The dance's own folder was deleted: make it again.
    if (!project().drive && e instanceof DriveError && e.status === 404) {
      commit((p) => ({ ...p, ownFolder: undefined }));
      return into(await ownFolder());
    }
    // The save folder was deleted (404), or it's a Groovy folder someone else made that this account can't add to
    // (403): pick the save folder again.
    if (!(e instanceof DriveError) || (e.status !== 404 && !(e.status === 403 && project().drive?.saveInside))) throw e;
    forgetSaveFolder();
    if (e.status === 403) {
      const own = await makeFolder(`Groovy – ${project().name}`);
      commit((p) => ({ ...p, drive: p.drive && { ...p.drive, saveFolderId: own.id, saveFolderName: own.name, saveInside: false } }));
      return into(own.id);
    }
    return into(await saveFolder());
  }
}

// Save every song that's only in this browser to Drive, so anyone opening the dance can play the music.
export async function saveSongs(onEach?: (name: string) => void): Promise<number> {
  let saved = 0;
  for (const source of project().sources.filter((s) => !s.driveId)) {
    onEach?.(source.name);
    const blob = await getMedia(source);
    if (!blob) continue;
    const ext = blob.type.split("/")[1]?.replace("mpeg", "mp3").replace("x-wav", "wav") ?? "audio";
    const file = await saveToDrive(blob, `${source.name}.${ext}`, "song");
    commit((p) => ({ ...p, sources: p.sources.map((s) => (s.id === source.id ? { ...s, driveId: file.id } : s)) }));
    saved++;
  }
  return saved;
}

export function hideFromApp(driveId: string) {
  commit((p) => ({ ...p, drive: p.drive && { ...p.drive, hidden: [...new Set([...p.drive.hidden, driveId])] } }));
}

// A video uploaded from this computer: kept in the browser at once, so it can be watched and lined up while it saves.
export async function addUploadedVideo(file: File, kind: "rehearsal" | "final"): Promise<Take> {
  const id = uid("t_");
  const fileKey = `take_${id}`;
  await saveFile(fileKey, file);
  const take: Take = { id, name: file.name.replace(/\.[^.]+$/, ""), fileKey, mime: file.type, duration: await videoDuration(file), start: 0, origin: "uploaded", kind, synced: "unsynced", createdAt: Date.now() };
  commit((p) => ({ ...p, takes: [...p.takes, take] }));
  return take;
}

// Save an uploaded video to the dance's Drive folder, so everyone it's shared with can watch it.
export async function saveVideoToDrive(take: Take, blob: Blob, onProgress?: (f: number) => void): Promise<void> {
  const file = await saveToDrive(blob, `${take.name}.${extensionFor(take.mime)}`, take.kind === "final" ? "recording" : take.kind === "rehearsal" ? "rehearsal" : "take", onProgress);
  commit((p) => ({ ...p, takes: p.takes.map((t) => (t.id === take.id ? { ...t, driveId: file.id } : t)) }));
}
