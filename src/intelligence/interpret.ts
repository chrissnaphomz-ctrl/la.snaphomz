/**
 * The client half of the language layer.
 *
 * Three things live here, in order of how often they run:
 *
 *   1. `resolveWithoutModel` — a deterministic pre-pass. A bare neighborhood name, a reference to
 *      the selected home, or an obvious "homes under $X" is turned into a Command with no network
 *      call at all. Most people who type something type one of those.
 *   2. `interpret` — one POST to the optional server for everything else. One request per
 *      submitted utterance, with a timeout and an abort signal.
 *   3. `submitOnce` — the guard that makes a double click or a repeated Enter a single request.
 *
 * Nothing here runs on a button press, a filter change, a map movement or a route calculation.
 * The manual controls never touch this file.
 */

import {
  ACTIONS,
  TOGGLEABLE_LAYERS,
  type ActionName,
  type Command,
  type CommandParameters,
  type InterpretRequest,
  type InterpretResponse,
  type NearbyCategory,
  type TravelMode,
} from "./schema";

/* ---------------------------------------------------------------- index helpers */

/** The display name for a slug, from the index the app already holds. */
export type KnownArea = { slug: string; name: string };

/** Words that carry no area meaning, so "homes in Venice" matches Venice. */
const FILLER = new Set([
  "the",
  "a",
  "an",
  "in",
  "at",
  "to",
  "of",
  "for",
  "near",
  "around",
  "show",
  "me",
  "go",
  "take",
  "fly",
  "zoom",
  "open",
  "visit",
  "explore",
  "homes",
  "home",
  "houses",
  "house",
  "condos",
  "condo",
  "properties",
  "property",
  "listings",
  "listing",
  "area",
  "areas",
  "neighborhood",
  "neighborhoods",
  "please",
  "lets",
  "let",
  "us",
  "i",
  "want",
  "see",
  "view",
  "map",
  "la",
  "los",
  "angeles",
  "and",
  "with",
]);

/**
 * Match the utterance against the known areas. A slug or a name that appears as a whole phrase
 * wins; otherwise a single distinctive word ("venice", "culver") does. Longest match first so
 * "Marina del Rey" beats "Marina".
 */
export function matchArea(utterance: string, knownSlugs: string[], names: KnownArea[] = []): string | null {
  const text = ` ${utterance.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")} `;
  const candidates: Array<{ slug: string; needle: string }> = [];

  for (const slug of knownSlugs) {
    candidates.push({ slug, needle: slug.replace(/-/g, " ") });
  }
  for (const area of names) {
    if (!knownSlugs.includes(area.slug)) continue;
    candidates.push({ slug: area.slug, needle: area.name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "") });
  }

  let best: { slug: string; length: number } | null = null;
  for (const candidate of candidates) {
    const needle = candidate.needle.trim();
    if (!needle) continue;
    if (!text.includes(` ${needle} `) && !text.includes(` ${needle},`) && !text.includes(` ${needle}.`)) continue;
    if (!best || needle.length > best.length) best = { slug: candidate.slug, length: needle.length };
  }
  if (best) return best.slug;

  // A single distinctive word, when the whole utterance is short enough to be just that.
  const words = text.split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !FILLER.has(word));
  if (words.length === 0 || words.length > 3) return null;
  for (const word of words) {
    const hit = knownSlugs.find((slug) => slug === word || slug.split("-").includes(word));
    if (hit) return hit;
  }
  return null;
}

/* ---------------------------------------------------------------- money and time */

/** "$1.5m", "1,500,000", "under 900k" -> a number of dollars, or null. Never invents one. */
export function parseMoney(text: string): number | null {
  const pattern = /(?:\$\s*)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(million|m|thousand|k)?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const raw = Number.parseFloat(match[1].replace(/,/g, ""));
    if (!Number.isFinite(raw)) continue;
    const unit = (match[2] ?? "").toLowerCase();
    const value = unit === "m" || unit === "million" ? raw * 1_000_000 : unit === "k" || unit === "thousand" ? raw * 1_000 : raw;
    // A bare small number next to "minutes" or "walk" is a time, not a budget.
    if (value < 10_000 && !unit) continue;
    if (value <= 0 || value > 100_000_000) continue;
    return Math.round(value);
  }
  return null;
}

/** "ten-minute walk", "within 10 min", "20 minutes" -> whole minutes, or null. */
export function parseMinutes(text: string): number | null {
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60 };
  const numeric = /(\d{1,3})\s*(?:-|\s)?\s*(?:min|mins|minute|minutes)\b/i.exec(text);
  if (numeric) {
    const value = Number.parseInt(numeric[1], 10);
    return value >= 0 && value <= 120 ? value : null;
  }
  const worded = /\b(one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|sixty)[\s-]*(?:min|mins|minute|minutes)\b/i.exec(text);
  if (worded) return words[worded[1].toLowerCase()] ?? null;
  return null;
}

const CATEGORY_WORDS: Array<{ category: NearbyCategory; pattern: RegExp }> = [
  { category: "grocery", pattern: /\b(grocer|groceries|supermarket|market|food shop)\b/i },
  { category: "cafe", pattern: /\b(caf[eé]s?|coffee|espresso)\b/i },
  { category: "restaurant", pattern: /\b(restaurants?|dining|eat|food)\b/i },
  { category: "park", pattern: /\b(parks?|green space|trail)\b/i },
  { category: "beach", pattern: /\b(beach|ocean|shore|surf)\b/i },
  { category: "rail", pattern: /\b(rail|metro|train|subway|transit station|light rail)\b/i },
  { category: "school", pattern: /\b(schools?|elementary|middle school|high school)\b/i },
  { category: "pharmacy", pattern: /\b(pharmac(y|ies)|drugstore|chemist)\b/i },
  { category: "gym", pattern: /\b(gym|fitness|workout)\b/i },
  { category: "library", pattern: /\b(librar(y|ies))\b/i },
];

function parseCategory(text: string): NearbyCategory | null {
  for (const entry of CATEGORY_WORDS) if (entry.pattern.test(text)) return entry.category;
  return null;
}

function parseTravelMode(text: string): TravelMode | null {
  if (/\b(walk|walking|on foot|stroll)\b/i.test(text)) return "walking";
  if (/\b(driv|driving|car|drive)\b/i.test(text)) return "driving";
  if (/\b(transit|metro|bus|train)\b/i.test(text)) return "transit";
  if (/\b(bike|biking|bicycl|cycle)\b/i.test(text)) return "bicycling";
  return null;
}

/**
 * Only an unambiguous word picks a home type. "Homes", "properties" and "listings" are generic
 * in this app — they mean the whole set — so they leave the type alone rather than narrowing a
 * budget search to houses.
 */
function parseHomeType(text: string): "house" | "condo" | null {
  if (/\b(condos?|townhomes?|townhouses?)\b/i.test(text)) return "condo";
  if (/\b(houses?|single[- ]family)\b/i.test(text)) return "house";
  return null;
}

const LAYER_WORDS: Array<{ layer: string; pattern: RegExp }> = [
  { layer: "flood", pattern: /\bflood\b/i },
  { layer: "fire", pattern: /\b(fire|wildfire)\b/i },
  { layer: "liquefaction", pattern: /\bliquefaction\b/i },
  { layer: "landslide", pattern: /\blandslide\b/i },
  { layer: "fault", pattern: /\b(fault|earthquake)\b/i },
  { layer: "noise", pattern: /\b(noise|traffic sound)\b/i },
  { layer: "schools", pattern: /\bschools\b/i },
  { layer: "parks", pattern: /\bparks\b/i },
  { layer: "permits", pattern: /\b(permits?|building activity|construction)\b/i },
  { layer: "sales", pattern: /\b(recent sales|sales)\b/i },
  { layer: "active", pattern: /\b(for sale now|active listings?)\b/i },
  { layer: "walk", pattern: /\bwalkab(le|ility)\b/i },
  { layer: "pois-grocery", pattern: /\bgrocer(y|ies) layer\b/i },
  { layer: "pois-rail", pattern: /\brail layer\b/i },
];

function parseLayer(text: string): string | null {
  for (const entry of LAYER_WORDS) if (entry.pattern.test(text)) return entry.layer;
  return null;
}

const CHAPTER_WORDS: Array<{ chapter: string; pattern: RegExp }> = [
  { chapter: "hero", pattern: /\b(start|beginning|opening)\b/i },
  { chapter: "homes", pattern: /\bhomes\b/i },
  { chapter: "trend", pattern: /\b(prices?|trend|market)\b/i },
  { chapter: "places", pattern: /\b(places|nearby)\b/i },
  { chapter: "commute", pattern: /\bcommute\b/i },
  { chapter: "schools", pattern: /\bschools\b/i },
  { chapter: "risks", pattern: /\b(risks?|hazards?)\b/i },
  { chapter: "permits", pattern: /\b(permits?|building)\b/i },
  { chapter: "closing", pattern: /\b(closing|next steps?)\b/i },
];

/* ---------------------------------------------------------------- the pre-pass */

export type ResolveContext = {
  /** The area on screen, or null at the county view. */
  slug: string | null;
  selectedListingId: string | null;
  /** Display names, so "Marina del Rey" and "La Cañada" match their slugs. */
  names?: KnownArea[];
};

/**
 * Resolve an utterance with no model call, or return null when a model is genuinely needed.
 *
 * Deliberately narrow. It answers only what it can answer exactly: a bare area name, a reference
 * to the selected home, an obvious budget, a place category with a time, a layer, a chapter, a
 * comparison of two named areas, and the fixed "show me everything" phrases. Anything with a
 * qualifier it cannot verify ("cheap but quiet and near a good school") goes to the model.
 */
export function resolveWithoutModel(utterance: string, knownSlugs: string[], context: ResolveContext): Command | null {
  const text = utterance.trim();
  if (text.length < 2) return null;
  const lower = text.toLowerCase();

  // A question mark is a question: let the model decide whether it is a clarify.
  if (/\?\s*$/.test(text)) return null;

  const money = parseMoney(text);
  const minutes = parseMinutes(text);
  const category = parseCategory(text);
  const mode = parseTravelMode(text);
  const area = matchArea(text, knownSlugs, context.names ?? []);

  const wantsNearby = /\b(near|nearby|close to|within|walk to|around)\b/i.test(lower) && category !== null;
  const wantsRoute = /\b(route|directions?|how (do i|to) get|drive to|get to)\b/i.test(lower);
  const wantsHome = /\b(this home|this house|the selected home|selected home|this property|this listing)\b/i.test(lower);
  const wantsCompare = /\b(compare|versus|vs\.?|side by side)\b/i.test(lower);
  const wantsTrends = /\b(market trends?|price trends?|how (are|is) (the )?prices?|price history)\b/i.test(lower);
  const wantsTour = /\b(tour|guided|walk me through|story)\b/i.test(lower);
  const wantsResume = /\b(resume|continue|pick up where)\b/i.test(lower);
  const wantsDiscover = /\b(all (of )?la|all los angeles|everything|county|overview|every neighborhood|show me la)\b/i.test(lower);

  // "show homes under $X" / "condos under 1.5m" — the budget is the whole request.
  const wantsProperties = /\b(homes?|houses?|condos?|properties|listings?|for sale)\b/i.test(lower);
  const homeType = parseHomeType(text);

  if (wantsCompare) {
    const slugs = [...new Set([...knownSlugs.filter((slug) => lower.includes(slug.replace(/-/g, " "))), ...(area ? [area] : [])])];
    if (slugs.length >= 2) return { action: "compare_neighborhoods", parameters: { slugs: slugs.slice(0, 3) }, say: `Comparing ${slugs.slice(0, 3).join(" and ")}.` };
    return null;
  }

  if (wantsResume) return { action: "resume_tour", parameters: {}, say: "Resuming the tour." };
  if (wantsTrends) return { action: "show_market_trends", parameters: {}, say: "Opening market trends." };
  if (wantsDiscover) return { action: "discover_neighborhoods", parameters: {}, say: "Back to all of Los Angeles." };

  if (wantsNearby && category) {
    const origin = wantsHome && context.selectedListingId ? "selected_property" : context.slug ? "neighborhood_center" : null;
    if (!origin) return null;
    return {
      action: "show_nearby",
      parameters: { origin, category, travelMode: mode ?? "walking", maxMinutes: minutes ?? 10 },
      say: `Finding ${category} near ${origin === "selected_property" ? "this home" : "here"}.`,
    };
  }

  if (wantsRoute && category) {
    const origin = wantsHome && context.selectedListingId ? "selected_property" : context.slug ? "neighborhood_center" : null;
    if (!origin) return null;
    return {
      action: "calculate_route",
      parameters: { origin, category, slug: area, travelMode: mode ?? "driving" },
      say: `Routing to the nearest ${category}.`,
    };
  }

  if (wantsHome && !area) {
    if (!context.selectedListingId) {
      // A reference to a home that is not open. Ask locally rather than spending a model call.
      return { action: "clarify", parameters: { question: "Open a home on the map first, then ask about it." } };
    }
    return { action: "focus_property", parameters: { listingId: context.selectedListingId }, say: "Opening the selected home." };
  }

  if (wantsTour) {
    const chapter = CHAPTER_WORDS.find((entry) => entry.pattern.test(lower))?.chapter ?? null;
    return { action: "start_tour", parameters: { chapter }, say: chapter ? `Starting the tour at ${chapter}.` : "Starting the tour." };
  }

  const layer = parseLayer(text);
  if (layer && /\b(show|display|turn on|add|enable|hide|turn off|toggle|layer)\b/i.test(lower)) {
    return { action: "toggle_layer", parameters: { layer }, say: `Toggling the ${layer} layer.` };
  }

  if (wantsProperties && (money !== null || homeType)) {
    const parameters: CommandParameters = {
      slug: area ?? context.slug,
      budgetMax: money,
      budgetMin: null,
      homeType: homeType ?? "any",
      lifestyle: null,
    };
    const type = homeType === "condo" ? "condos" : homeType === "house" ? "houses" : "homes";
    return {
      action: "show_properties",
      parameters,
      say: money !== null ? `Showing ${type} up to ${Math.round(money / 1000)}K.` : `Showing ${type}.`,
    };
  }

  // A bare area name: "Venice", "show me Venice", "go to Culver City".
  if (area) {
    const leftover = lower
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word && !FILLER.has(word));
    const areaWords = new Set(area.split("-"));
    const names = (context.names ?? []).find((item) => item.slug === area)?.name.toLowerCase().split(/\s+/) ?? [];
    const remaining = leftover.filter((word) => !areaWords.has(word) && !names.includes(word));
    if (remaining.length === 0) {
      return { action: "fly_to_neighborhood", parameters: { slug: area }, say: `Flying to ${area.replace(/-/g, " ")}.` };
    }
  }

  return null;
}

/* ---------------------------------------------------------------- the network call */

export type InterpretOptions = {
  signal?: AbortSignal;
  /** Milliseconds before the request is abandoned. */
  timeoutMs?: number;
  /** Where the optional server lives; "" means the feature is off. */
  baseUrl: string;
};

const DEFAULT_TIMEOUT = 14_000;

/** The server's own error text is never shown verbatim; these are the honest client messages. */
const UNAVAILABLE = "Language layer unavailable — the filters still work.";

export async function interpret(request: InterpretRequest, options: InterpretOptions): Promise<InterpretResponse> {
  if (!options.baseUrl) return { ok: false, error: UNAVAILABLE };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT);
  const onAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const response = await fetch(`${options.baseUrl}/api/interpret`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    if (response.status === 503) return { ok: false, error: UNAVAILABLE };
    if (response.status === 429) return { ok: false, error: "Too many requests — give it a moment, or use the filters." };
    if (!response.ok) return { ok: false, error: UNAVAILABLE };

    const payload: unknown = await response.json();
    return validateResponse(payload, request);
  } catch {
    return { ok: false, error: UNAVAILABLE };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * The client trusts nothing the server says either. The same vocabulary is checked again here, so
 * a misconfigured or compromised server still cannot make the app fly to a slug it does not have.
 */
export function validateResponse(payload: unknown, request: InterpretRequest): InterpretResponse {
  if (typeof payload !== "object" || payload === null) return { ok: false, error: UNAVAILABLE };
  const body = payload as Record<string, unknown>;
  if (body.ok !== true) {
    return { ok: false, error: typeof body.error === "string" && body.error.length <= 160 ? body.error : UNAVAILABLE };
  }
  const raw = body.command;
  if (typeof raw !== "object" || raw === null) return { ok: false, error: UNAVAILABLE };
  const command = raw as Record<string, unknown>;

  const action = command.action;
  if (typeof action !== "string" || !(ACTIONS as readonly string[]).includes(action)) return { ok: false, error: UNAVAILABLE };
  if (typeof command.parameters !== "object" || command.parameters === null) return { ok: false, error: UNAVAILABLE };
  const parameters = command.parameters as Record<string, unknown>;

  const slug = parameters.slug;
  if (typeof slug === "string" && !request.knownSlugs.includes(slug)) return { ok: false, error: UNAVAILABLE };
  if (Array.isArray(parameters.slugs)) {
    if (parameters.slugs.length > 3) return { ok: false, error: UNAVAILABLE };
    for (const item of parameters.slugs) if (typeof item !== "string" || !request.knownSlugs.includes(item)) return { ok: false, error: UNAVAILABLE };
  }
  if (typeof parameters.layer === "string" && !(TOGGLEABLE_LAYERS as readonly string[]).includes(parameters.layer)) {
    return { ok: false, error: UNAVAILABLE };
  }
  if (typeof parameters.listingId === "string" && parameters.listingId !== request.selectedListingId) {
    return { ok: false, error: UNAVAILABLE };
  }
  if (typeof parameters.maxMinutes === "number" && (parameters.maxMinutes < 0 || parameters.maxMinutes > 120)) {
    return { ok: false, error: UNAVAILABLE };
  }
  if (typeof parameters.budgetMax === "number" && (parameters.budgetMax < 0 || parameters.budgetMax > 100_000_000)) {
    return { ok: false, error: UNAVAILABLE };
  }

  const say = typeof command.say === "string" ? command.say.slice(0, 100) : undefined;
  return { ok: true, command: { action: action as ActionName, parameters, ...(say ? { say } : {}) } };
}

/* ---------------------------------------------------------------- submit guard */

export type SubmitGuard = {
  /** True when this submission should go ahead; false for a duplicate within the window. */
  accept: (utterance: string) => boolean;
  reset: () => void;
};

/**
 * One interpretation per submitted request. A double click, a repeated Enter, or a resubmitted
 * identical sentence inside the window is dropped before it reaches the network.
 */
export function submitOnce(windowMs = 4000): SubmitGuard {
  let last = "";
  let at = 0;
  let inFlight = false;
  return {
    accept(utterance: string): boolean {
      const key = utterance.trim().toLowerCase();
      if (!key || inFlight) return false;
      const now = Date.now();
      if (key === last && now - at < windowMs) return false;
      last = key;
      at = now;
      inFlight = true;
      return true;
    },
    reset(): void {
      inFlight = false;
    },
  };
}

/** A debounce for a caller that wants to coalesce keystrokes before it submits. */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): (...args: A) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: A) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
