import { stages, type StageId } from "../lib/types";

const plans: Partial<Record<StageId, string>> = {
  notes: "Lyrics and counts scroll with the music, and you pin notes to a lyric or a count to build the choreography.",
  record: "Record yourself (with a countdown) or upload a video, with your notes on screen.",
  blocking: "Place dancers on the stage, one formation per count, and watch them move between formations.",
  rehearsal: "Upload rehearsal videos and leave comments and drawings at exact moments.",
  final: "Cut, title, and color the final recording, and add effects that follow the dancers.",
};

export default function ComingSoon({ stage }: { stage: StageId }) {
  const label = stages.find((s) => s.id === stage)?.label;
  return (
    <main className="stage empty-stage">
      <h1>{label}</h1>
      <p className="muted">{plans[stage]}</p>
      <p className="badge">Coming next</p>
    </main>
  );
}
