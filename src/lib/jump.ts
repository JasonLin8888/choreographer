import { create } from "zustand";

// Going from one page to a moment in a video on another (a pinned note's "from Take 3" in Notes opens Record at the
// moment it was written). The page that opens takes the jump and clears it.
interface Jump {
  takeId: string;
  time: number; // seconds into the video
}

export const useJump = create<{ jump: Jump | null; set: (jump: Jump | null) => void }>((set) => ({
  jump: null,
  set: (jump) => set({ jump }),
}));
