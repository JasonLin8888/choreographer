import { useEffect, useState } from "react";
import { go } from "../App";
import { timelineDuration } from "../lib/counts";
import { newProject } from "../lib/project";
import { deleteProject, listProjects, saveProject } from "../lib/storage";
import { stages, type Project } from "../lib/types";
import { formatTime, relativeDate } from "../lib/util";
import { Icon } from "../components/Icon";

export default function Home() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    listProjects().then(setProjects);
  }, []);

  async function create() {
    const project = newProject(name);
    await saveProject(project);
    go({ name: "project", id: project.id, stage: "music" });
  }

  async function remove(project: Project) {
    if (!window.confirm(`Delete “${project.name}” and its music from this browser? This can't be undone.`)) return;
    await deleteProject(project);
    setProjects((list) => list?.filter((p) => p.id !== project.id) ?? null);
  }

  return (
    <main className="home">
      <header className="home-header">
        <div className="brand"><img src="/icon.svg" alt="" /> Groovy</div>
      </header>

      <section className="home-hero">
        <p className="home-tagline">Get groovy.</p>
        <h1>From the music cut<br />to the final recording.</h1>
        <p>Cut your music on the counts, build the choreography on top of it, then teach, block, and clean it, all in one place.</p>
        {naming ? (
          <form className="new-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <input autoFocus placeholder="Name your dance" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setNaming(false)} />
            <button className="btn btn-primary" type="submit">Create</button>
            <button className="btn btn-ghost" type="button" onClick={() => setNaming(false)}>Cancel</button>
          </form>
        ) : (
          <button className="btn btn-primary btn-lg" onClick={() => setNaming(true)}><Icon name="plus" /> New dance</button>
        )}
      </section>

      <section className="home-projects" aria-labelledby="recent">
        <h2 id="recent">Your dances</h2>
        {projects === null ? null : projects.length === 0 ? (
          <p className="muted">No dances yet. Start one above; it's saved in this browser.</p>
        ) : (
          <ul className="project-grid">
            {projects.map((project) => (
              <li key={project.id} className="project-card">
                <button className="project-open" onClick={() => go({ name: "project", id: project.id, stage: project.stage })}>
                  <span className="project-stage">{stages.find((s) => s.id === project.stage)?.label}</span>
                  <strong>{project.name}</strong>
                  <span className="muted">
                    {project.sources.length} song{project.sources.length === 1 ? "" : "s"}
                    {project.clips.length > 0 && ` · ${formatTime(timelineDuration(project))} cut`}
                    {` · ${relativeDate(project.updatedAt)}`}
                  </span>
                </button>
                <button className="icon-btn project-delete" title="Delete" aria-label={`Delete ${project.name}`} onClick={() => void remove(project)}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
