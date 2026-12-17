import { download } from "./google/drive";
import { deleteFile, loadFile, saveFile } from "./storage";

// A song's or video's file: the copy saved in this browser, or, for one that lives in Drive, downloaded and then kept
// here as a cache. Two asks for the same file share one download.

interface Media {
  fileKey: string;
  driveId?: string;
}

const pending = new Map<string, Promise<Blob | undefined>>();
const listeners = new Map<string, Set<(fraction: number) => void>>();

export function getMedia(item: Media, onProgress?: (fraction: number) => void): Promise<Blob | undefined> {
  if (onProgress) {
    const set = listeners.get(item.fileKey) ?? new Set();
    set.add(onProgress);
    listeners.set(item.fileKey, set);
  }
  let job = pending.get(item.fileKey);
  if (!job) {
    job = (async () => {
      const local = await loadFile(item.fileKey);
      if (local || !item.driveId) return local;
      const blob = await download(item.driveId, (f) => listeners.get(item.fileKey)?.forEach((fn) => fn(f)));
      await saveFile(item.fileKey, blob);
      return blob;
    })().finally(() => {
      pending.delete(item.fileKey);
      listeners.delete(item.fileKey);
    });
    pending.set(item.fileKey, job);
  }
  return job;
}

export const hasLocalCopy = async (fileKey: string) => Boolean(await loadFile(fileKey));

// Free the space a Drive file takes in this browser; it downloads again when it's next opened.
export const dropLocalCopy = (fileKey: string) => deleteFile(fileKey);
