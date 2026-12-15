import { createStore, del, get, keys, set } from "idb-keyval";
import type { Project } from "./types";

// Everything is saved in this browser (IndexedDB): no accounts, no server. Projects and audio files are kept in two
// stores so the project list loads without reading any audio.
const projects = createStore("choreographer-projects", "projects");
const files = createStore("choreographer-files", "files");

export async function listProjects(): Promise<Project[]> {
  const ids = await keys(projects);
  const all = await Promise.all(ids.map((id) => get<Project>(id, projects)));
  return all.filter((p): p is Project => Boolean(p)).sort((a, b) => b.updatedAt - a.updatedAt);
}

export const loadProject = (id: string) => get<Project>(id, projects);
export const saveProject = (project: Project) => set(project.id, project, projects);

export async function deleteProject(project: Project) {
  await Promise.all([...project.sources, ...(project.takes ?? [])].map((item) => del(item.fileKey, files)));
  await del(project.id, projects);
}

export const saveFile = (key: string, blob: Blob) => set(key, blob, files);
export const loadFile = (key: string) => get<Blob>(key, files);
export const deleteFile = (key: string) => del(key, files);
