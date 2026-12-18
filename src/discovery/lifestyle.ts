/**
 * The buyer-focused filters the discovery chips offer.
 *
 * Labels are the same strings `rank()` puts on its criteria, so a chip and the evidence line it
 * produces always read the same. Each hint states the threshold the data is actually judged
 * against, taken from rank.ts, so the chip never promises more than the dataset can answer.
 * Where an area has no value for a chip, rank() keeps the area and marks the criterion unknown;
 * the hint says so rather than implying a silent miss.
 */

import type { LifestyleId } from "../interaction/types";

export type Lifestyle = {
  id: LifestyleId;
  label: string;
  hint: string;
};

export const LIFESTYLES: Lifestyle[] = [
  {
    id: "walkable",
    label: "Walkable",
    hint: "Walkability at homes of 12 out of 20 or more (EPA National Walkability Index).",
  },
  {
    id: "parks",
    label: "Parks nearby",
    hint: "At least half of homes within a 5-minute walk of a park.",
  },
  {
    id: "grocery",
    label: "Groceries nearby",
    hint: "Most homes within a 10-minute walk of a grocery store.",
  },
  {
    id: "coastal",
    label: "Coastal access",
    hint: "A quarter of homes within a mile of the beach.",
  },
  {
    id: "transit",
    label: "Public transportation",
    hint: "A tenth of homes within a 10-minute walk of a rail station.",
  },
  {
    id: "quiet",
    label: "Neighbourhood quietness",
    hint: "Most homes under 65 dB from the national noise map.",
  },
  {
    id: "city-access",
    label: "City access",
    hint: "A commute to Downtown LA of 35 minutes or less.",
  },
  {
    id: "jobs",
    label: "Employment hubs",
    hint: "Somewhere in the area within 20 minutes of an employment centre (Downtown, LAX or a beach district).",
  },
  {
    id: "shopping",
    label: "Shopping access",
    hint: "Most homes within a 10-minute walk of a grocery store.",
  },
  {
    id: "dining",
    label: "Dining & cafés",
    hint: "A third of homes within a 5-minute walk of a café.",
  },
  {
    id: "services",
    label: "Essential services",
    hint: "A pharmacy and a hospital in the area.",
  },
];

const BY_ID = new Map<LifestyleId, Lifestyle>(LIFESTYLES.map((item) => [item.id, item]));

/** The chip label for an id, falling back to the raw id so an unknown one is still legible. */
export function lifestyleLabel(id: LifestyleId): string {
  return BY_ID.get(id)?.label ?? id;
}

/** Add or remove a chip without reordering the ones already chosen. */
export function toggleLifestyle(list: LifestyleId[], id: LifestyleId): LifestyleId[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}
