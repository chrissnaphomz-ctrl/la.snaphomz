/**
 * What a validated command does.
 *
 * Two steps, deliberately separate:
 *
 *   planCommand(command, context)  — pure. Checks the command against the live index and returns
 *                                    a sentence plus, when it can run, a `perform` closure.
 *   dispatchCommand(command, ctx)  — plan, then run `perform` against the callbacks the lead
 *                                    wires. It calls exactly the same functions the manual
 *                                    controls call.
 *
 * The UI uses `planCommand` to validate and explain before it hands the command on; the app uses
 * `dispatchCommand` to run it. Neither ever builds a URL, evaluates a string, or touches a
 * provider. A refusal leaves the view exactly as it was and asks one specific question.
 */

import { ACTIONS, TOGGLEABLE_LAYERS, type Command, type NearbyCategory, type TravelMode } from "./schema";

/** The filters the manual surface owns; a command may patch only these. */
export type FilterPatch = {
  budgetMax?: number | null;
  budgetMin?: number | null;
  homeType?: "house" | "condo" | "any";
  lifestyle?: string[];
};

/** What the dispatcher needs to know about the app right now. */
export type PlanContext = {
  /** The area on screen, or null at the county view. */
  slug: string | null;
  /** The home whose panel is open, or null. */
  selectedListingId: string | null;
  /** Every slug the app can fly to. A command naming anything else is refused. */
  knownSlugs: string[];
  /** Chapter ids the tour actually has; defaults to the story's own list. */
  chapters?: string[];
};

export type DispatchContext = PlanContext & {
  flyToNeighborhood: (slug: string) => void;
  showProperties: (patch: FilterPatch) => void;
  focusProperty: (listingId: string) => void;
  showNearby: (category: NearbyCategory, minutes: number, mode: TravelMode) => void;
  calculateRoute: (destination: { category?: NearbyCategory; slug?: string | null }, mode: TravelMode) => void;
  toggleLayer: (id: string) => void;
  compareNeighborhoods: (slugs: string[]) => void;
  startTour: (chapterId?: string) => void;
  resumeTour: () => void;
  showMarketTrends: () => void;
  clarify: (question: string) => void;
};

export type DispatchResult = {
  ok: boolean;
  /** One sentence for the aria-live region. Always present. */
  message: string;
  /** What the command was missing, so the sheet can offer the right control. */
  needs?: "destination" | "selection";
};

/** A plan is a result plus, when it can run, the one action it will take. */
export type CommandPlan = DispatchResult & { perform?: (context: DispatchContext) => void };

const CHAPTER_IDS = ["hero", "homes", "trend", "places", "commute", "schools", "risks", "permits", "closing"];
const LIFESTYLE_IDS = ["walkable", "parks", "grocery", "coastal"];
const CATEGORY_IDS: NearbyCategory[] = ["grocery", "cafe", "restaurant", "park", "beach", "rail", "school", "pharmacy", "gym", "library"];

const name = (slug: string): string =>
  slug
    .split("-")
    .map((part) => (part.length <= 2 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ");

const MODE_LABEL: Record<TravelMode, string> = { walking: "walk", driving: "drive", transit: "transit ride", bicycling: "bike ride" };

const fail = (message: string, needs?: DispatchResult["needs"]): CommandPlan => ({ ok: false, message, ...(needs ? { needs } : {}) });
const done = (message: string, perform: CommandPlan["perform"]): CommandPlan => ({ ok: true, message, perform });

/**
 * Validate one command against the live context and describe what it will do. Pure: it reads the
 * context and returns a closure, and changes nothing.
 */
export function planCommand(command: Command, context: PlanContext): CommandPlan {
  if (!command || typeof command.action !== "string" || !(ACTIONS as readonly string[]).includes(command.action)) {
    return fail("I did not understand that as a map action. Try “Venice” or “homes under $1.5M”.", "destination");
  }

  const parameters = command.parameters ?? {};
  const known = new Set(context.knownSlugs);
  const chapters = new Set(context.chapters ?? CHAPTER_IDS);
  const say = typeof command.say === "string" ? command.say.slice(0, 100) : null;

  const slugOf = (value: unknown): string | null => (typeof value === "string" && known.has(value) ? value : null);
  const minutesOf = (value: unknown, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 120 ? Math.round(value) : fallback;
  const modeOf = (value: unknown, fallback: TravelMode): TravelMode =>
    value === "walking" || value === "driving" || value === "transit" || value === "bicycling" ? value : fallback;
  const categoryOf = (value: unknown): NearbyCategory | null =>
    typeof value === "string" && (CATEGORY_IDS as readonly string[]).includes(value) ? (value as NearbyCategory) : null;

  switch (command.action) {
    case "discover_neighborhoods":
      return done(say ?? "Back to all of Los Angeles.", (ctx) => ctx.showProperties({}));

    case "fly_to_neighborhood": {
      const slug = slugOf(parameters.slug);
      if (!slug) return fail("Which neighborhood? Try “Venice” or “Culver City”.", "destination");
      return done(say ?? `Flying to ${name(slug)}.`, (ctx) => ctx.flyToNeighborhood(slug));
    }

    case "show_properties": {
      const patch: FilterPatch = {};
      if (typeof parameters.budgetMax === "number" && parameters.budgetMax > 0 && parameters.budgetMax <= 100_000_000) {
        patch.budgetMax = Math.round(parameters.budgetMax);
      }
      if (typeof parameters.budgetMin === "number" && parameters.budgetMin > 0 && parameters.budgetMin <= 100_000_000) {
        patch.budgetMin = Math.round(parameters.budgetMin);
      }
      if (parameters.homeType === "house" || parameters.homeType === "condo" || parameters.homeType === "any") {
        patch.homeType = parameters.homeType;
      }
      if (Array.isArray(parameters.lifestyle)) {
        const lifestyle = parameters.lifestyle.filter((item): item is string => typeof item === "string" && LIFESTYLE_IDS.includes(item)).slice(0, 3);
        if (lifestyle.length) patch.lifestyle = lifestyle;
      }
      if (Object.keys(patch).length === 0) {
        return fail("What should I narrow it to — a budget, a home type, or a neighborhood?", "destination");
      }
      const slug = slugOf(parameters.slug);
      return done(say ?? "Showing matching homes.", (ctx) => {
        if (slug) ctx.flyToNeighborhood(slug);
        ctx.showProperties(patch);
      });
    }

    case "focus_property": {
      const listingId = typeof parameters.listingId === "string" ? parameters.listingId : null;
      if (!listingId) return fail("Select a home on the map first, then ask again.", "selection");
      if (listingId !== context.selectedListingId) {
        return fail("That home is not the one selected. Open a home on the map first.", "selection");
      }
      return done(say ?? "Opening the selected home.", (ctx) => ctx.focusProperty(listingId));
    }

    case "show_nearby": {
      const category = categoryOf(parameters.category);
      if (!category) return fail("Nearby what — groceries, a café, a park, rail, a pharmacy?", "destination");
      const wantsHome = parameters.origin === "selected_property";
      if (wantsHome && !context.selectedListingId) {
        return fail("Open a home first, then I can search around that address.", "selection");
      }
      if (!wantsHome && !context.slug) {
        return fail("Which neighborhood should I search around?", "destination");
      }
      const minutes = minutesOf(parameters.maxMinutes, 10);
      const mode = modeOf(parameters.travelMode, "walking");
      return done(say ?? `Finding ${category} within a ${minutes}-minute ${MODE_LABEL[mode]}.`, (ctx) =>
        ctx.showNearby(category, minutes, mode),
      );
    }

    case "calculate_route": {
      const category = categoryOf(parameters.category);
      const slug = slugOf(parameters.slug);
      if (!category && !slug) return fail("Where should the route end — a place type or a neighborhood?", "destination");
      if (parameters.origin === "selected_property" && !context.selectedListingId) {
        return fail("Open a home first, then I can route from that address.", "selection");
      }
      if (parameters.origin !== "selected_property" && !context.slug && !slug) {
        return fail("Which neighborhood should the route start from?", "destination");
      }
      const mode = modeOf(parameters.travelMode, "driving");
      return done(say ?? `Routing by ${MODE_LABEL[mode]}.`, (ctx) => ctx.calculateRoute({ category: category ?? undefined, slug }, mode));
    }

    case "toggle_layer": {
      const layer = typeof parameters.layer === "string" ? parameters.layer : null;
      if (!layer || !(TOGGLEABLE_LAYERS as readonly string[]).includes(layer)) {
        return fail("Which layer — flood, fire, noise, schools, recent sales?", "destination");
      }
      return done(say ?? `Toggling the ${layer} layer.`, (ctx) => ctx.toggleLayer(layer));
    }

    case "compare_neighborhoods": {
      const raw = Array.isArray(parameters.slugs) ? parameters.slugs : [];
      const slugs = [...new Set(raw.filter((item): item is string => typeof item === "string" && known.has(item)))].slice(0, 3);
      if (slugs.length < 2) return fail("Which two neighborhoods should I compare?", "destination");
      return done(say ?? `Comparing ${slugs.map(name).join(" and ")}.`, (ctx) => ctx.compareNeighborhoods(slugs));
    }

    case "start_tour": {
      const chapter = typeof parameters.chapter === "string" ? parameters.chapter : null;
      if (chapter && !chapters.has(chapter)) return fail("That chapter is not in this tour. Start from the beginning?", "destination");
      if (!context.slug) return fail("Open a neighborhood first — the tour is per neighborhood.", "destination");
      return done(say ?? "Starting the tour.", (ctx) => ctx.startTour(chapter ?? undefined));
    }

    case "resume_tour":
      return done(say ?? "Resuming the tour.", (ctx) => ctx.resumeTour());

    case "show_market_trends": {
      if (!context.slug) return fail("Open a neighborhood first to see its market trends.", "destination");
      return done(say ?? "Opening market trends.", (ctx) => ctx.showMarketTrends());
    }

    case "clarify": {
      const question = typeof parameters.question === "string" ? parameters.question.slice(0, 160) : "";
      const text = question || "What would you like to see? Try a neighborhood name or a budget.";
      return { ok: false, message: text, needs: "destination", perform: (ctx) => ctx.clarify(text) };
    }

    default:
      return fail("I did not understand that as a map action.", "destination");
  }
}

/**
 * Plan, then run. This is what the app calls: the same callbacks the manual controls call, with
 * the ids already checked against the index the app is holding.
 */
export function dispatchCommand(command: Command, context: DispatchContext): DispatchResult {
  const plan = planCommand(command, context);
  plan.perform?.(context);
  return { ok: plan.ok, message: plan.message, ...(plan.needs ? { needs: plan.needs } : {}) };
}
