/**
 * Interaction model: who owns the camera right now, what was on screen before, and how to
 * get back. Kept free of React and of MapLibre so it can be reduced and tested on its own.
 */

export type Mode = "city" | "guided" | "free" | "focus" | "orbit" | "street" | "route" | "compare";
export type Renderer = "maplibre" | "google3d";
export type SheetState = "collapsed" | "half" | "expanded";

/** A camera pose that both renderers can express. `elevation` is the map's own centre height in metres. */
export type CameraPose = {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  elevation?: number;
};

export type HomeTypeFilter = "any" | "house" | "condo";

export type LifestyleId =
  | "walkable"
  | "coastal"
  | "transit"
  | "quiet"
  | "parks"
  | "grocery"
  /** Reach of the city core: the commute to Downtown LA. */
  | "city-access"
  /** Proximity to employment districts, judged on the nearest commute the data carries. */
  | "jobs"
  | "shopping"
  | "dining"
  | "services";

export type Filters = {
  query: string;
  budgetMax: number | null;
  homeType: HomeTypeFilter;
  lifestyle: LifestyleId[];
};

export const EMPTY_FILTERS: Filters = { query: "", budgetMax: null, homeType: "any", lifestyle: [] };

/** Where the tour was when the reader took the camera; restoring means the same chapter, progress and scroll. */
export type TourCheckpoint = {
  slug: string;
  chapterId: string | null;
  chapterProgress: number;
  scrollY: number;
  /** The pose actually visible when the camera changed hands, so the glide back starts from it. */
  camera: CameraPose | null;
  renderer: Renderer;
};

/** One level of the back stack: the meaningful view a transient state should return to. */
export type BackEntry = {
  mode: Mode;
  camera: CameraPose | null;
  selectedListing: string | null;
  layers: string[];
  chapterId: string | null;
  chapterProgress: number;
  scrollY: number;
  renderer: Renderer;
  /** For compare: the mode to return to when the tray closes (city or guided or free). */
  compareReturn?: Mode;
};

export type Snapshot = {
  slug: string;
  mode: Mode;
  renderer: Renderer;
  camera: CameraPose | null;
  chapterId: string | null;
  chapterProgress: number;
  scrollY: number;
  selectedListing: string | null;
  selectedPoiIds: string[];
  filters: Filters;
  layers: string[];
  comparisonIds: string[];
  sheet: SheetState;
};

export type InteractionState = {
  snapshot: Snapshot;
  tour: TourCheckpoint | null;
  back: BackEntry[];
  /** Increments whenever camera ownership or the target view changes; stale async completions compare against it. */
  generation: number;
  /** Set while the orbit camera is circling a selected home. */
  orbiting: boolean;
};

export type Action =
  | { type: "enter-neighborhood"; slug: string; camera?: CameraPose | null }
  | { type: "city"; camera?: CameraPose | null }
  | { type: "story-progress"; chapterId: string | null; progress: number; camera?: CameraPose | null }
  | { type: "grab"; camera: CameraPose | null }
  | { type: "resume-tour"; camera?: CameraPose | null }
  | { type: "focus-home"; listingId: string; camera?: CameraPose | null }
  | { type: "orbit-start" }
  | { type: "orbit-stop"; reason: "manual" | "escape" | "done"; camera?: CameraPose | null }
  | { type: "street-open"; camera?: CameraPose | null }
  | { type: "street-close"; camera?: CameraPose | null }
  | { type: "route-open"; camera?: CameraPose | null }
  | { type: "route-close"; camera?: CameraPose | null }
  | { type: "compare-open"; camera?: CameraPose | null }
  | { type: "compare-toggle"; slug: string }
  | { type: "compare-close"; camera?: CameraPose | null }
  | { type: "close-home"; camera?: CameraPose | null }
  | { type: "back"; camera?: CameraPose | null }
  | { type: "set-filters"; filters: Filters }
  | { type: "toggle-layer"; id: string }
  | { type: "set-layers"; layers: string[] }
  | { type: "set-sheet"; sheet: SheetState }
  | { type: "set-renderer"; renderer: Renderer }
  | { type: "set-selected-pois"; ids: string[] }
  | { type: "set-camera"; camera: CameraPose | null }
  | { type: "hydrate"; state: Partial<Snapshot> };

export const MAX_COMPARISON = 3;
