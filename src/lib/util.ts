export function uid(prefix = "") {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// 0:00 (minutes:seconds), up to 99:59.
export function formatTime(seconds: number) {
  const s = Math.max(0, Math.floor(seconds + 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// 0:00.00, for precise positions in the inspector.
export function formatPrecise(seconds: number) {
  const sign = seconds < 0 ? "-" : "";
  const t = Math.abs(seconds);
  const m = Math.floor(t / 60);
  const rest = t - m * 60;
  return `${sign}${m}:${rest.toFixed(2).padStart(5, "0")}`;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);
export const gainToDb = (gain: number) => (gain > 0 ? 20 * Math.log10(gain) : -Infinity);

export function relativeDate(time: number) {
  const diff = Date.now() - time;
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Playback speeds offered wherever music or video can be slowed down or sped up.
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
export const speedLabel = (s: number) => `${s}×`;
