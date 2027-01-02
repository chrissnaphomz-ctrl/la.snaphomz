/**
 * The seams between features. App coordinates; features never reach into each other. Each
 * component below is owned by one feature folder and takes exactly these props, so features can
 * be built and reviewed independently.
 */

import type { CameraPose, Filters, LifestyleId, SheetState } from "../interaction/types";
import type { DiscoveryEntry, DiscoveryIndex } from "../discovery/types";
import type { PropertyRecord } from "../property/types";

/* ------------------------------------------------------------------ discovery */

export type DiscoveryProps = {
  index: DiscoveryIndex | null;
  error: string | null;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  /** Which area is highlighted by hover or keyboard focus. Never moves the camera. */
  focused: string | null;
  onFocus: (slug: string | null) => void;
  /** The area on the map the reader selected (dots + list stay in sync). */
  selected: string | null;
  onSelect: (slug: string | null) => void;
  /** Fly into the area. The only action that moves the camera from this surface. */
  onOpen: (slug: string) => void;
  compareIds: string[];
  onCompareToggle: (slug: string) => void;
  onCompareOpen: () => void;
  onResetFilters: () => void;
  /**
   * A home found by MLS address on the front page. The panel only renders the search box when this
   * is given, so a caller without an MLS connection never shows a box that cannot answer.
   */
  onAddressPick?: (candidate: import("../search/client").MlsCandidate) => void;
};

/* ------------------------------------------------------------------ comparison */

export type ComparisonProps = {
  index: DiscoveryIndex;
  ids: string[];
  onRemove: (slug: string) => void;
  onAdd: () => void;
  onClose: () => void;
  /** Fly to an area without leaving the comparison. */
  onInspect: (slug: string) => void;
  /**
   * The reader's current filters, so the table can show each selected lifestyle filter per area
   * through the same criteria the results list uses. Absent means no filters are shown.
   */
  filters?: Filters;
};

/* ------------------------------------------------------------------ property */

export type PropertyPanelProps = {
  routeState?: "idle"|"loading"|"failed";
  fitRoute?:()=>void;
  home: PropertyRecord;
  /** The neighborhood the home sits in, for context lines and the nearby list. */
  neighborhood: { slug: string; name: string; active: PropertyRecord[]; sales: PropertyRecord[] };
  detail: import("../property/types").DetailState;
  sheet: SheetState;
  onSheet: (sheet: SheetState) => void;
  onClose: () => void;
  previousLabel: string | null;
  onPrevious: () => void;
  /** Absent when the home came from an address search, so the panel offers no "Next home". */
  onNext?: () => void;
  orbiting: boolean;
  onOrbit: () => void;
  onStreetView: () => void;
  onNearby: (category: NearbyCategoryId) => void;
  onNearbySearch: (query: string) => void;
  onRoute: (place: RouteTarget | null) => void;
  route: RouteSummary | null;
  onSelectHome: (home: PropertyRecord) => void;
  saved: boolean;
  onSave: () => void;
  onShare: () => void;
  /** Only ever the verified resolver in links.ts. */
  fullListingUrl: string | null;
};

export type NearbyCategoryId = "grocery" | "cafe" | "restaurant" | "park" | "beach" | "rail" | "school";

export type RouteTarget = { id: string; name: string; address: string; lon: number; lat: number };

export type RouteSummary = {
  provider?: "OSRM" | "Google";
  mode: "driving" | "walking" | "transit" | "bicycling";
  minutes: number | null;
  km: number | null;
  /** "estimate" when the figure is a straight-line or profile estimate, "provider" when routed. */
  basis: "provider" | "estimate";
  label: string;
  updatedAt: string | null;
  /** Straight or routed line, lon/lat pairs. */
  line: Array<[number, number]>;
};

/* ------------------------------------------------------------------ navigation */

export type NavigationProps = {
  routeState?: "idle"|"loading"|"failed";
  fitRoute?:()=>void;
  initialCategory?: NearbyCategoryId;
  initialQuery?: string;
  origin: { lon: number; lat: number; label: string };
  /** POIs already in the dataset, offered before any provider call. */
  localPlaces: Array<{ name: string; lon: number; lat: number; category: string }>;
  route: RouteSummary | null;
  onRoute: (target: RouteTarget | null, mode: RouteSummary["mode"]) => void;
  onClose: () => void;
  nearbyUnavailable: string | null;
};

/* ------------------------------------------------------------------ intelligence */

export type AskSnappyProps = {
  /** Undefined when no property API is configured: the button is then absent, not broken. */
  enabled: boolean;
  slug: string | null;
  selectedListingId: string | null;
  knownSlugs: string[];
  onCommand: (command: import("../intelligence/schema").Command) => void;
  /** Where the answer should appear: the sheet is dismissed after a command runs. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/* ------------------------------------------------------------------ map chrome */

export type MapControlsProps = {
  mode: import("../interaction/types").Mode;
  onZoom: (direction: 1 | -1) => void;
  onResumeTour: (() => void) | null;
  resumeLabel: string | null;
  onFreeExplore: (() => void) | null;
  freeExploreLabel: string | null;
  onBack: (() => void) | null;
  backLabel: string | null;
};

export type LocatorProps = {
  center: [number, number];
  zoom: number;
  /** The county-wide bounds, drawn as the inset frame. */
  bounds: [[number, number], [number, number]];
  /** Where the reader is, so the inset can show the neighborhood within the county. */
  areas: Array<{ slug: string; name: string; center: [number, number] }>;
  currentSlug: string;
  /** Shown only when the camera is inside an area at a reading zoom. */
  visible: boolean;
  camera: CameraPose | null;
  onPick: (slug: string) => void;
};

export type Lifestyle = { id: LifestyleId; label: string; hint: string };
export type EntryDigest = DiscoveryEntry;
