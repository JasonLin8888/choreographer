// The master equalizer: six bands, like Spotify's, with presets for dance styles and rooms.

export const EQ_BANDS = [60, 150, 400, 1000, 2400, 15000];
export const EQ_LABELS = ["60", "150", "400", "1K", "2.4K", "15K"];
export const EQ_RANGE = 12; // ± dB

export const EQ_PRESETS: { id: string; label: string; gains: number[]; hint: string }[] = [
  { id: "flat", label: "Flat", gains: [0, 0, 0, 0, 0, 0], hint: "No change" },
  { id: "bass", label: "Bass boost", gains: [7, 5, 1, 0, 0, 0], hint: "Feel the hits" },
  { id: "vocal", label: "Vocal boost", gains: [-2, -1, 1, 4, 4, 1], hint: "Hear the lyrics" },
  { id: "hiphop", label: "Hip hop", gains: [6, 4, 0, -1, 1, 2], hint: "Punchy low end, crisp hats" },
  { id: "chinese", label: "Chinese traditional", gains: [-1, 0, 1, 3, 4, 3], hint: "Bright strings and flutes (guzheng, erhu, dizi)" },
  { id: "jazz", label: "Jazz", gains: [3, 2, -1, 1, 2, 3], hint: "Warm and open" },
  { id: "studio", label: "Small speaker", gains: [4, 3, 1, 0, 1, 2], hint: "Fill out a phone or portable speaker in rehearsal" },
];

export function presetGains(id: string) {
  return EQ_PRESETS.find((p) => p.id === id)?.gains.slice() ?? EQ_PRESETS[0].gains.slice();
}

// Low and high bands are shelves; the middle ones are peaks.
export function createEqChain(ctx: BaseAudioContext, gains: number[]) {
  const filters = EQ_BANDS.map((frequency, index) => {
    const filter = ctx.createBiquadFilter();
    filter.type = index === 0 ? "lowshelf" : index === EQ_BANDS.length - 1 ? "highshelf" : "peaking";
    filter.frequency.value = frequency;
    filter.Q.value = 1.1;
    filter.gain.value = gains[index] ?? 0;
    return filter;
  });
  for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);
  return { input: filters[0], output: filters[filters.length - 1], filters };
}
