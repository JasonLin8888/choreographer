import type { TourId, TourStep } from "../lib/tour";
import { steps as home } from "./home";
import { steps as music } from "./music";
import { steps as cut } from "./cut";
import { steps as notes } from "./notes";
import { steps as record } from "./record";
import { steps as demo } from "./demo";
import { steps as blocking } from "./blocking";
import { steps as rehearsal } from "./rehearsal";
import { steps as final } from "./final";

// Each page's tour, in its own file. Targets are [data-tour="…"] attributes on the page's elements.
export const tours: Record<TourId, TourStep[]> = { home, music, cut, notes, record, demo, blocking, rehearsal, final };
