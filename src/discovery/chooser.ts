/**
 * "Help me choose": a plain-English request read on this device.
 *
 * Nothing here calls a model or the network. A request is matched against a fixed vocabulary of
 * the controls that already exist above (price limit, home type, the "What matters nearby" chips
 * and the area search), and whatever is applied is exactly what those controls then show.
 *
 * Honesty rules this file keeps:
 *   - The threshold named for a lifestyle filter is the one in lifestyle.ts, never the number the
 *     reader typed. "Within 30 mins of DTLA" keeps the city-access filter (35 minutes or less) and
 *     says so, instead of pretending the data was narrowed to 30.
 *   - A price limit is only set to an option the select actually offers. If the reader asks for
 *     something between two options, the nearest option at or below the request is used and the
 *     difference is stated; below the lowest option no limit is set.
 *   - What no filter can answer ("value", "safe", "good schools") is listed back to the reader.
 *   - When nothing at all can be read, the filters are left exactly as they were.
 */

import type { DiscoveryEntry } from "./types";
import type { Filters, HomeTypeFilter, LifestyleId } from "../interaction/types";
import type { Match } from "./rank";
import { LIFESTYLES } from "./lifestyle";
import { money } from "../lib/format";

/** Budget ceilings offered in the filter. They are thresholds, not figures from the data. */
export const BUDGETS = [800_000, 1_000_000, 1_250_000, 1_500_000, 2_000_000, 2_500_000, 3_000_000, 4_000_000, 5_000_000, 6_000_000, 7_500_000, 10_000_000];

/** The three requests offered as one-click starters in the prompt popover. */
export const CHOOSER_STARTERS = ["Best value near the beach", "Fastest commute under $1.3M", "Walkable Westside"] as const;

export type ParsedRequest = {
  /** A neighborhood, region or ZIP named in the request, in the index's own spelling. */
  query: string | null;
  budgetMax: number | null;
  homeType: HomeTypeFilter | null;
  lifestyle: LifestyleId[];
  /** Things asked for that no filter can answer, worded for the reader. */
  unsupported: string[];
  /** Where the nearest available filter differs from what was asked. */
  caveats: string[];
  /** True when at least one control can be set from the request. */
  matched: boolean;
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalize(text: string): string {
  return text
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** A word-bounded search, so "house" does not fire inside "townhouse" or "parkside". */
function wordPattern(source: string): RegExp {
  return new RegExp(`(?<![a-z0-9])${source}(?![a-z0-9])`);
}

function lowerFirst(text: string): string {
  return text ? text[0].toLowerCase() + text.slice(1) : text;
}

/** The hint without the source note in brackets, ending as a clause rather than a sentence. */
function hintClause(hint: string): string {
  return lowerFirst(
    hint
      .replace(/\s*\([^)]*\)/g, "")
      .replace(/\.$/, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function lifestyleById(id: LifestyleId) {
  return LIFESTYLES.find((item) => item.id === id);
}

/* ------------------------------------------------------------------ place names */

type PlaceMatch = { query: string; start: number; end: number };

/**
 * The longest neighborhood, region or ZIP named in the text wins: "Beverly Hills and West
 * Hollywood" is the region, "West Hollywood" alone is the neighborhood of that name.
 */
function findPlace(lower: string, entries: DiscoveryEntry[]): PlaceMatch | null {
  const candidates = new Map<string, string>();
  for (const entry of entries) {
    candidates.set(entry.name.toLowerCase(), entry.name);
    if (entry.region) candidates.set(entry.region.toLowerCase(), entry.region);
    for (const zip of entry.zips) candidates.set(zip, zip);
  }
  const phrases = [...candidates.keys()].sort((a, b) => b.length - a.length);
  for (const phrase of phrases) {
    if (!phrase) continue;
    const match = wordPattern(escapeRegExp(phrase)).exec(lower);
    if (match) return { query: candidates.get(phrase)!, start: match.index, end: match.index + phrase.length };
  }
  return null;
}

/* ------------------------------------------------------------------ budget */

const AMOUNT = String.raw`(\d[\d,]*(?:\.\d+)?)`;
const UNIT = String.raw`\s*(m|mn|mil|million|k|thousand)?\b`;
// A price cue ("under", "up to", "budget of"…) followed by an amount, or a bare amount written
// with a dollar sign or a magnitude suffix ("$1.6M", "1.3 million", "800k").
const CUED_AMOUNT = new RegExp(String.raw`(?<![a-z0-9])(?:under|below|less than|up to|upto|at most|no more than|max(?:imum)?(?: of)?|budget(?: of| is| around| about)?|<=?)\s*\$?\s*` + AMOUNT + UNIT);
const BARE_AMOUNT = new RegExp(String.raw`\$\s*` + AMOUNT + UNIT + String.raw`|` + String.raw`(?<![a-z0-9.])(\d[\d,]*(?:\.\d+)?)\s*(m|mn|mil|million|k|thousand)\b`, "g");

function parseAmount(numberText: string, unit: string | undefined, hasDollar: boolean): number | null {
  const base = Number(numberText.replace(/,/g, ""));
  if (!Number.isFinite(base) || base <= 0) return null;
  const suffix = unit?.toLowerCase();
  if (suffix === "m" || suffix === "mn" || suffix === "mil" || suffix === "million") return base * 1_000_000;
  if (suffix === "k" || suffix === "thousand") return base * 1_000;
  // A bare number is only a price when it is written as dollars or is clearly in dollars already.
  if (!hasDollar && base < 1_000) return null;
  return base;
}

/** The price-limit option the select actually offers for a requested ceiling. */
function nearestBudget(requested: number): { value: number | null; caveat: string | null } {
  const atOrBelow = [...BUDGETS].reverse().find((option) => option <= requested);
  if (atOrBelow != null) {
    if (atOrBelow === requested) return { value: atOrBelow, caveat: null };
    return {
      value: atOrBelow,
      caveat: `No price limit is offered at ${money(requested)}; the nearest option at or below it is Up to ${money(atOrBelow)}.`,
    };
  }
  return {
    value: null,
    caveat: `The lowest price limit offered is Up to ${money(BUDGETS[0])}, so no limit was set for ${money(requested)}.`,
  };
}

function readBudget(text: string): { requested: number | null; caveat: string | null; rest: string; matchedText: string | null } {
  const cued = CUED_AMOUNT.exec(text);
  if (cued) {
    const hasDollar = /\$/.test(cued[0]);
    const value = parseAmount(cued[1], cued[2], hasDollar);
    if (value != null) {
      return { requested: value, caveat: null, rest: text.replace(cued[0], " "), matchedText: cued[0] };
    }
  }
  BARE_AMOUNT.lastIndex = 0;
  const bare = BARE_AMOUNT.exec(text);
  if (bare) {
    const numberText = bare[1] ?? bare[3];
    const unit = bare[2] ?? bare[4];
    const value = numberText ? parseAmount(numberText, unit, Boolean(bare[1])) : null;
    if (value != null) return { requested: value, caveat: null, rest: text.replace(bare[0], " "), matchedText: bare[0] };
  }
  return { requested: null, caveat: null, rest: text, matchedText: null };
}

/* ------------------------------------------------------------------ home type & lifestyle */

const CONDO_RE = wordPattern("(condos?|condominiums?|townhomes?|townhouses?|apartments?|lofts?)");
const HOUSE_RE = wordPattern("(houses?|single[- ]family(?: homes?| houses?)?|detached(?: homes?| houses?)?)");

/** In LIFESTYLES order, so a request always selects chips in the order the chip row shows them. */
const LIFESTYLE_PATTERNS: Array<{ id: LifestyleId; pattern: RegExp }> = [
  { id: "walkable", pattern: wordPattern("(walkable|walkability|pedestrian|walkscore|walk(?:ing)? distance|can walk)") },
  { id: "parks", pattern: wordPattern("(parks?|green spaces?|trails?)") },
  { id: "grocery", pattern: wordPattern("(grocer(?:y|ies)|supermarkets?)") },
  { id: "coastal", pattern: wordPattern("(beach(?:es)?|coastal?|coast|oceanfront|ocean front|ocean views?|by the ocean|near the ocean|waterfront)") },
  { id: "transit", pattern: wordPattern("(public transit|transit|metro|rail(?: stations?)?|subway|trains?(?: stations?)?|light rail)") },
  { id: "quiet", pattern: wordPattern("(quiet(?:er|ness)?|peaceful|low noise|less noise|quiet streets?)") },
  { id: "city-access", pattern: wordPattern("(downtown(?:\\s+(?:la|los angeles))?|dtla|city access|commutes?|commuting)") },
  { id: "jobs", pattern: wordPattern("(jobs?|employment|employers?|work hubs?|job cent(?:er|re)s?)") },
  { id: "shopping", pattern: wordPattern("(shopping|retail|malls?)") },
  { id: "dining", pattern: wordPattern("(dining|restaurants?|caf[eé]s?|coffee shops?)") },
  { id: "services", pattern: wordPattern("(essential services|services|hospitals?|pharmac(?:y|ies)|healthcare|medical)") },
];

/* ------------------------------------------------------------------ leftovers */

const FILLER = new Set([
  "near", "nearby", "close", "to", "the", "a", "an", "and", "or", "but", "with", "without", "within", "around", "by", "in", "into", "on", "at",
  "for", "of", "from", "that", "this", "which", "where", "it", "its", "is", "are", "be", "some", "any", "very", "really", "more", "most", "less",
  "than", "under", "below", "above", "over", "up", "upto", "top", "max", "maximum", "minimum", "min", "budget", "price", "prices", "priced", "cost",
  "costs", "limit", "plus", "also", "want", "wanted", "wants", "would", "like", "love", "looking", "look", "need", "needs", "prefer", "prefers",
  "i", "im", "i'm", "i'd", "id", "we", "our", "my", "me", "us", "good", "great", "nice", "best", "better", "lot", "lots", "plenty", "access",
  "easy", "quick", "fast", "fastest", "quickest", "short", "shortest", "minute", "minutes", "mins", "drive", "driving", "travel", "time",
  "times", "area", "areas", "neighborhood", "neighborhoods", "neighbourhood", "place", "places", "spot", "spots", "home", "homes", "property",
  "properties", "live", "living", "move", "moving", "somewhere", "anywhere", "walk", "walking", "bike", "biking", "option", "options", "choice",
  "choices", "recommend", "show", "find", "give", "see", "list", "please", "about", "roughly", "approx", "approximately", "nearby",
]);

/** Requests that name something this data simply does not carry. Said plainly, never guessed. */
const CONCEPTS: Array<{ pattern: RegExp; note: string }> = [
  {
    pattern: wordPattern("(value|cheap|cheapest|affordable|affordability|bargain)"),
    note: "No filter ranks by value, so that part was not applied — use a price limit or sort the results by lowest median price.",
  },
  {
    pattern: wordPattern("(safe|safety|crime|crimes|low crime)"),
    note: "Safety and crime are not in this data, so that part of the request was not applied.",
  },
  {
    pattern: wordPattern("(schools?|school district|school quality)"),
    note: "School quality is not in this data (it carries only a count of public schools), so that part was not applied.",
  },
  {
    pattern: wordPattern("(family|families|kids|children|child-friendly)"),
    note: "Nothing in this data filters by household or children, so that part was not applied.",
  },
];

const MINUTES_RE = /(?<![a-z0-9])(\d{1,3})\s*(?:min|mins|minutes)\b/g;
const MINUTES_PHRASE = /(?:within\s+|under\s+|in\s+|about\s+|around\s+)?\d{1,3}\s*(?:minutes|mins|min)\b(?:\s+of)?\s*/g;

/* ------------------------------------------------------------------ parse */

/**
 * Read a request into the controls it names. Pure: the same text and index always give the same
 * result, and no filter is set from a guess.
 */
export function parseRequest(text: string, entries: DiscoveryEntry[]): ParsedRequest {
  const lower = normalize(text);
  const unsupported: string[] = [];
  const caveats: string[] = [];
  let rest = lower;

  // 1. A place first, on the untouched text, so "Hermosa Beach" is the area and not the "beach" chip.
  const place = findPlace(rest, entries);
  if (place) rest = `${rest.slice(0, place.start)} ${rest.slice(place.end)}`;

  // 2. Price limit.
  const budget = readBudget(rest);
  let budgetMax: number | null = null;
  if (budget.requested != null) {
    rest = budget.rest;
    const near = nearestBudget(budget.requested);
    budgetMax = near.value;
    if (near.caveat) caveats.push(near.caveat);
  }

  // 3. Home type. Both named at once is a contradiction, not a guess: neither is set.
  let homeType: HomeTypeFilter | null = null;
  const wantsCondo = CONDO_RE.test(rest);
  const wantsHouse = HOUSE_RE.test(rest);
  if (wantsCondo && wantsHouse) {
    rest = rest.replace(new RegExp(CONDO_RE.source, "g"), " ").replace(new RegExp(HOUSE_RE.source, "g"), " ");
    unsupported.push("The request names both a house and a condo; pick one home type.");
  } else if (wantsCondo) {
    rest = rest.replace(new RegExp(CONDO_RE.source, "g"), " ");
    homeType = "condo";
  } else if (wantsHouse) {
    rest = rest.replace(new RegExp(HOUSE_RE.source, "g"), " ");
    homeType = "house";
  }

  // 4. Lifestyle chips, in the chip row's own order.
  const lifestyle: LifestyleId[] = [];
  for (const { id, pattern } of LIFESTYLE_PATTERNS) {
    if (pattern.test(rest)) {
      rest = rest.replace(new RegExp(pattern.source, "g"), " ");
      lifestyle.push(id);
    }
  }

  // 5. Travel times. Only city access takes one, and its threshold is the one lifestyle.ts states.
  const minutes = [...lower.matchAll(MINUTES_RE)].map((match) => Number(match[1])).filter((value) => Number.isFinite(value));
  const cityHint = lifestyleById("city-access")?.hint ?? "";
  const threshold = Number(/of (\d+) minutes/.exec(cityHint)?.[1] ?? NaN);
  if (minutes.length > 0) {
    rest = rest.replace(MINUTES_PHRASE, " ");
    if (lifestyle.includes("city-access")) {
      const asked = Math.min(...minutes);
      if (Number.isFinite(threshold) && asked !== threshold) {
        caveats.push(`The closest filter to ${asked} minutes is city access: ${hintClause(cityHint)}.`);
      }
    } else {
      unsupported.push(`No filter takes a travel time of ${Math.min(...minutes)} minutes — the only commute filter is city access: ${hintClause(cityHint)}.`);
    }
  }
  if (lifestyle.includes("city-access") && wordPattern("(fastest|quickest|shortest)").test(lower)) {
    caveats.push("The list is not sorted by drive time; city access filters to areas within the commute threshold.");
  }

  // 6. What no filter can answer.
  for (const { pattern, note } of CONCEPTS) {
    if (pattern.test(rest)) {
      rest = rest.replace(new RegExp(pattern.source, "g"), " ");
      unsupported.push(note);
    }
  }

  // 7. Whatever is left over is reported, not silently dropped.
  const leftover = rest
    .split(/[^a-zà-ÿ0-9']+/i)
    .map((word) => word.replace(/^'+|'+$/g, ""))
    .filter((word) => word.length > 0 && !FILLER.has(word));
  if (leftover.length > 0) {
    unsupported.push(`Not understood: “${[...new Set(leftover)].join(" ")}”.`);
  }

  const matched = place != null || budgetMax != null || homeType != null || lifestyle.length > 0;
  return {
    query: place?.query ?? null,
    budgetMax,
    homeType,
    lifestyle,
    unsupported,
    caveats,
    matched,
  };
}

/**
 * The filters a request produces: price limit, home type and chips are replaced by what the
 * request named; the area search is replaced only when the request names a place, so a request
 * about priorities keeps the neighborhood already typed in the search box. When nothing at all
 * could be read, the filters come back untouched.
 */
export function applyRequest(current: Filters, parsed: ParsedRequest): Filters {
  if (!parsed.matched) return current;
  return {
    query: parsed.query ?? current.query,
    budgetMax: parsed.budgetMax,
    homeType: parsed.homeType ?? "any",
    lifestyle: parsed.lifestyle,
  };
}

/** One readable phrase per active filter, using the same thresholds the chips state. */
export function describeFilters(filters: Filters): string[] {
  const out: string[] = [];
  if (filters.budgetMax != null) {
    const type = filters.homeType === "house" ? "house " : filters.homeType === "condo" ? "condo " : "";
    out.push(`${type}median sale price up to ${money(filters.budgetMax)}`);
  } else if (filters.homeType === "house" || filters.homeType === "condo") {
    out.push(filters.homeType === "house" ? "houses only" : "condos only");
  }
  for (const id of filters.lifestyle) {
    const item = lifestyleById(id);
    if (item) out.push(`${item.label.toLowerCase()} (${hintClause(item.hint)})`);
  }
  const query = filters.query.trim();
  if (query) out.push(`in ${query}`);
  return out;
}

function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  // A name can itself contain "and" ("Playa Vista and Playa del Rey"); a second "and" would blur
  // where one name ends and the next begins, so those lists use commas only.
  if (items.some((item) => /\band\b|,/.test(item))) return items.join(", ");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * One sentence saying why the top results were selected: the filters that were applied (with the
 * real thresholds) and the first match's own evidence. Never claims a ranking the list lacks.
 */
export function choiceSummary(filters: Filters, matches: Match[]): string {
  const applied = describeFilters(filters);
  if (applied.length === 0) return "";
  const query = filters.query.trim();
  const hasHard = filters.budgetMax != null || filters.homeType !== "any" || filters.lifestyle.length > 0;

  // Only an area search is on: rank() orders those by recent sales volume.
  if (!hasHard && query) {
    if (matches.length === 0) return `Nothing in the data matches “${query}”.`;
    const names = joinAnd(matches.slice(0, 3).map((match) => match.entry.name));
    return `${matches.length} area${matches.length === 1 ? "" : "s"} match “${query}”; ${names} lead by closed-sales volume.`;
  }

  if (matches.length === 0) {
    return `No area in the data meets every filter just applied (${joinAnd(applied)}), so nothing is listed.`;
  }

  const confident = matches.filter((match) => match.confident);
  const partial = matches.filter((match) => !match.confident);
  if (confident.length === 0) {
    const missing = [...new Set(partial.flatMap((match) => match.criteria.filter((c) => c.state === "unknown").map((c) => c.label)))];
    const names = joinAnd(partial.slice(0, 2).map((match) => match.entry.name));
    return `No area can be confirmed against every filter with the data we have; ${names} come closest, missing ${joinAnd(missing)}.`;
  }

  const top = confident.slice(0, 3).map((match) => match.entry.name);
  const lead =
    confident.length === 1
      ? `${top[0]} ${partial.length > 0 ? "is the only area that" : ""} meets every filter`
      : `${joinAnd(top)} ${confident.length > top.length ? `are the top ${top.length} of ${confident.length} areas that match` : "match"} every filter`;
  const leadMatch = confident[0];
  // Prefer the nearby-feature evidence over the budget line, which the sentence already states.
  const evidence =
    (leadMatch.criteria.find((c) => c.state === "met" && c.evidence && c.id.startsWith("lifestyle-")) ??
      leadMatch.criteria.find((c) => c.state === "met" && c.evidence))?.evidence ?? null;
  const shown = evidence ? ` — ${leadMatch.entry.name} shows ${evidence}` : "";
  return `${lead}: ${joinAnd(applied)}${shown}.`;
}
