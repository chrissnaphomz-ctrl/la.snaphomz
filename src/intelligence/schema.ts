/**
 * The only vocabulary the language layer may speak.
 *
 * A model returns one of these actions with validated parameters, and the dispatcher runs the
 * same app actions the manual controls run. Nothing here executes generated code, fetches a URL
 * the model chose, or lets the model state a price. A parameter the utterance did not pin down
 * stays null.
 */

export const ACTIONS = [
  "discover_neighborhoods",
  "fly_to_neighborhood",
  "show_properties",
  "focus_property",
  "show_nearby",
  "calculate_route",
  "toggle_layer",
  "compare_neighborhoods",
  "start_tour",
  "resume_tour",
  "show_market_trends",
  "clarify",
] as const;

export type ActionName = (typeof ACTIONS)[number];

export type TravelMode = "walking" | "driving" | "transit" | "bicycling";

export type NearbyCategory = "grocery" | "cafe" | "restaurant" | "park" | "beach" | "rail" | "school" | "pharmacy" | "gym" | "library";

export type CommandParameters = {
  slug?: string | null;
  listingId?: string | null;
  origin?: "selected_property" | "neighborhood_center" | null;
  category?: NearbyCategory | null;
  travelMode?: TravelMode | null;
  maxMinutes?: number | null;
  budgetMax?: number | null;
  budgetMin?: number | null;
  homeType?: "house" | "condo" | "any" | null;
  lifestyle?: string[] | null;
  layer?: string | null;
  slugs?: string[] | null;
  chapter?: string | null;
  question?: string | null;
};

export type Command = {
  action: ActionName;
  parameters: CommandParameters;
  /** One short sentence shown above the result, phrased as the app understood the request. */
  say?: string;
};

export type InterpretRequest = {
  utterance: string;
  slug: string | null;
  selectedListingId: string | null;
  /** Only the permitted, non-sensitive fields; never a private destination. */
  filters: { budgetMax: number | null; homeType: string | null; lifestyle: string[] };
  knownSlugs: string[];
};

export type InterpretResponse = { ok: true; command: Command } | { ok: false; error: string };

/** The layer ids a command may switch, matching the story's layer names. */
export const TOGGLEABLE_LAYERS = ["sales", "active", "sales-heat", "routes", "parks", "walk", "pois-grocery", "pois-rail", "pois-cafe", "schools", "zones", "flood", "fire", "liquefaction", "landslide", "fault", "noise", "permits"] as const;
