import {
  EMPTY_FILTERS,
  MAX_COMPARISON,
  type Action,
  type BackEntry,
  type CameraPose,
  type InteractionState,
  type Mode,
  type Snapshot,
} from "./types";

/** How deep the back stack may get before the oldest entries drop. */
const BACK_LIMIT = 24;

export const INITIAL_STATE: InteractionState = {
  snapshot: {
    slug: "",
    mode: "city",
    renderer: "maplibre",
    camera: null,
    chapterId: null,
    chapterProgress: 0,
    scrollY: 0,
    selectedListing: null,
    selectedPoiIds: [],
    filters: EMPTY_FILTERS,
    layers: [],
    comparisonIds: [],
    sheet: "collapsed",
  },
  tour: null,
  back: [],
  generation: 0,
  orbiting: false,
};

function entryFor(snapshot: Snapshot, camera: CameraPose | null): BackEntry {
  return {
    mode: snapshot.mode,
    camera: camera ?? snapshot.camera,
    selectedListing: snapshot.selectedListing,
    layers: snapshot.layers,
    chapterId: snapshot.chapterId,
    chapterProgress: snapshot.chapterProgress,
    scrollY: snapshot.scrollY,
    renderer: snapshot.renderer,
  };
}

function push(back: BackEntry[], entry: BackEntry): BackEntry[] {
  const next = [...back, entry];
  return next.length > BACK_LIMIT ? next.slice(next.length - BACK_LIMIT) : next;
}

/** Modes that hold the camera for a transient view and return to where they came from. */
const TRANSIENT: Mode[] = ["focus", "orbit", "street", "route", "compare"];

function withSnapshot(state: InteractionState, patch: Partial<Snapshot>, extra: Partial<InteractionState> = {}): InteractionState {
  return { ...state, ...extra, snapshot: { ...state.snapshot, ...patch } };
}

export function interactionReducer(state: InteractionState, action: Action): InteractionState {
  const { snapshot } = state;

  switch (action.type) {
    case "enter-neighborhood": {
      // From the city, or from a comparison tray: the neighborhood becomes the guided story.
      const fromCity = snapshot.mode === "city" || snapshot.mode === "compare";
      return withSnapshot(
        state,
        {
          slug: action.slug,
          mode: "guided",
          camera: action.camera ?? null,
          selectedListing: null,
          chapterId: null,
          chapterProgress: 0,
          scrollY: 0,
          layers: [],
          comparisonIds: snapshot.mode === "compare" ? snapshot.comparisonIds : [],
        },
        {
          back: fromCity ? push(state.back, entryFor(snapshot, action.camera ?? null)) : state.back,
          tour: null,
          generation: state.generation + 1,
          orbiting: false,
        },
      );
    }

    case "city": {
      return withSnapshot(
        state,
        { slug: "", mode: "city", selectedListing: null, chapterId: null, chapterProgress: 0, scrollY: 0, layers: [] },
        { back: push(state.back, entryFor(snapshot, action.camera ?? null)), tour: null, generation: state.generation + 1, orbiting: false },
      );
    }

    case "story-progress": {
      if (snapshot.mode !== "guided") return state;
      return withSnapshot(state, {
        chapterId: action.chapterId,
        chapterProgress: action.progress,
        camera: action.camera ?? snapshot.camera,
      });
    }

    case "grab": {
      // A hand on the map freezes the story and keeps a checkpoint of where the tour was.
      if (snapshot.mode !== "guided") {
        return action.camera ? withSnapshot(state, { camera: action.camera }) : state;
      }
      const tour = state.tour ?? {
        slug: snapshot.slug,
        chapterId: snapshot.chapterId,
        chapterProgress: snapshot.chapterProgress,
        scrollY: snapshot.scrollY,
        camera: action.camera ?? snapshot.camera,
        renderer: snapshot.renderer,
      };
      return withSnapshot(state, { mode: "free", camera: action.camera ?? snapshot.camera }, { tour, generation: state.generation + 1 });
    }

    case "resume-tour": {
      if (snapshot.mode !== "free" && snapshot.mode !== "focus") return state;
      const tour = state.tour;
      return withSnapshot(
        state,
        {
          mode: "guided",
          chapterId: tour?.chapterId ?? snapshot.chapterId,
          chapterProgress: tour?.chapterProgress ?? snapshot.chapterProgress,
          scrollY: tour?.scrollY ?? snapshot.scrollY,
          camera: action.camera ?? snapshot.camera,
          selectedListing: null,
        },
        { tour: null, generation: state.generation + 1, orbiting: false },
      );
    }

    case "focus-home": {
      if (snapshot.selectedListing === action.listingId && snapshot.mode === "focus") {
        return withSnapshot(state, { camera: action.camera ?? snapshot.camera });
      }
      // Selecting another home from focus updates the selection without stacking another entry.
      const stack = snapshot.mode === "focus" ? state.back : push(state.back, entryFor(snapshot, action.camera ?? null));
      return withSnapshot(
        state,
        { mode: "focus", selectedListing: action.listingId, camera: action.camera ?? snapshot.camera },
        { back: stack, generation: state.generation + 1, orbiting: false },
      );
    }

    case "orbit-start": {
      if (snapshot.mode !== "focus") return state;
      return withSnapshot(state, { mode: "orbit" }, { orbiting: true, generation: state.generation + 1 });
    }

    case "orbit-stop": {
      if (snapshot.mode !== "orbit") return withSnapshot(state, {}, { orbiting: false });
      return withSnapshot(state, { mode: "focus", camera: action.camera ?? snapshot.camera }, { orbiting: false, generation: state.generation + 1 });
    }

    case "street-open": {
      if (snapshot.mode !== "focus" && snapshot.mode !== "orbit") return state;
      return withSnapshot(state, { mode: "street" }, { back: push(state.back, entryFor(snapshot, action.camera ?? null)), orbiting: false, generation: state.generation + 1 });
    }

    case "street-close": {
      if (snapshot.mode !== "street") return state;
      const prior = [...state.back].reverse().find((entry) => entry.mode === "focus" || entry.mode === "orbit");
      return withSnapshot(
        state,
        { mode: "focus", selectedListing: prior?.selectedListing ?? snapshot.selectedListing, camera: action.camera ?? prior?.camera ?? snapshot.camera },
        { generation: state.generation + 1 },
      );
    }

    case "route-open": {
      if (snapshot.mode !== "focus") return state;
      return withSnapshot(state, { mode: "route", camera: action.camera ?? snapshot.camera }, { generation: state.generation + 1 });
    }

    case "route-close": {
      if (snapshot.mode !== "route") return state;
      return withSnapshot(state, { mode: "focus", camera: action.camera ?? snapshot.camera }, { generation: state.generation + 1 });
    }

    case "compare-open": {
      if (snapshot.mode === "compare") return state;
      return withSnapshot(
        state,
        { mode: "compare" },
        {
          back: push(state.back, { ...entryFor(snapshot, action.camera ?? null), compareReturn: snapshot.mode }),
          generation: state.generation + 1,
          orbiting: false,
        },
      );
    }

    case "compare-toggle": {
      const has = snapshot.comparisonIds.includes(action.slug);
      const ids = has
        ? snapshot.comparisonIds.filter((id) => id !== action.slug)
        : [...snapshot.comparisonIds, action.slug].slice(-MAX_COMPARISON);
      return withSnapshot(state, { comparisonIds: ids });
    }

    case "compare-close": {
      if (snapshot.mode !== "compare") return withSnapshot(state, { comparisonIds: [] });
      const prior = [...state.back].reverse().find((entry) => entry.compareReturn !== undefined);
      const mode = prior?.compareReturn ?? (snapshot.slug ? "guided" : "city");
      return withSnapshot(
        state,
        {
          mode,
          camera: action.camera ?? prior?.camera ?? snapshot.camera,
          selectedListing: prior?.selectedListing ?? null,
          layers: prior?.layers ?? snapshot.layers,
          chapterId: prior?.chapterId ?? snapshot.chapterId,
          chapterProgress: prior?.chapterProgress ?? snapshot.chapterProgress,
        },
        { generation: state.generation + 1 },
      );
    }

    case "close-home": {
      if (!TRANSIENT.includes(snapshot.mode)) return state;
      const prior = [...state.back].reverse().find((entry) => !TRANSIENT.includes(entry.mode));
      const mode: Mode = prior?.mode ?? (snapshot.slug ? "guided" : "city");
      return withSnapshot(
        state,
        {
          mode,
          selectedListing: null,
          camera: action.camera ?? prior?.camera ?? snapshot.camera,
          layers: prior?.layers ?? snapshot.layers,
          chapterId: prior?.chapterId ?? snapshot.chapterId,
          chapterProgress: prior?.chapterProgress ?? snapshot.chapterProgress,
        },
        { generation: state.generation + 1, orbiting: false },
      );
    }

    case "back": {
      const prior = state.back[state.back.length - 1];
      if (!prior) return state;
      const rest = state.back.slice(0, -1);
      // A comparison tray closes as a unit: Back leaves the tray before it leaves the neighborhood.
      if (snapshot.mode === "compare") {
        return withSnapshot(
          state,
          {
            mode: prior.compareReturn ?? (snapshot.slug ? "guided" : "city"),
            camera: action.camera ?? prior.camera ?? snapshot.camera,
            selectedListing: prior.selectedListing,
            layers: prior.layers,
            chapterId: prior.chapterId,
            chapterProgress: prior.chapterProgress,
          },
          { back: rest, generation: state.generation + 1, orbiting: false },
        );
      }
      if (snapshot.mode === "street" || snapshot.mode === "route" || snapshot.mode === "orbit") {
        return interactionReducer(state, { type: "street-close" });
      }
      return withSnapshot(
        state,
        {
          mode: prior.mode,
          camera: action.camera ?? prior.camera ?? snapshot.camera,
          selectedListing: prior.mode === "focus" ? prior.selectedListing : null,
          layers: prior.layers,
          chapterId: prior.chapterId,
          chapterProgress: prior.chapterProgress,
          scrollY: prior.scrollY,
        },
        { back: rest, generation: state.generation + 1, orbiting: false, tour: prior.mode === "guided" ? null : state.tour },
      );
    }

    case "set-filters":
      return withSnapshot(state, { filters: action.filters });

    case "toggle-layer": {
      const has = snapshot.layers.includes(action.id);
      return withSnapshot(state, { layers: has ? snapshot.layers.filter((id) => id !== action.id) : [...snapshot.layers, action.id] });
    }

    case "set-layers":
      return withSnapshot(state, { layers: action.layers });

    case "set-sheet":
      return withSnapshot(state, { sheet: action.sheet });

    case "set-renderer":
      return withSnapshot(state, { renderer: action.renderer });

    case "set-selected-pois":
      return withSnapshot(state, { selectedPoiIds: action.ids });

    case "set-camera":
      return withSnapshot(state, { camera: action.camera });

    case "hydrate":
      return withSnapshot(state, action.state);

    default:
      return state;
  }
}

/** Whether the story is frozen with a checkpoint waiting to be resumed. */
export function tourPaused(state: InteractionState): boolean {
  return state.tour !== null && (state.snapshot.mode === "free" || state.snapshot.mode === "focus");
}

/** The mode the reader returns to when a transient panel closes. */
export function returnMode(state: InteractionState): Mode {
  const prior = [...state.back].reverse().find((entry) => !TRANSIENT.includes(entry.mode));
  return prior?.mode ?? (state.snapshot.slug ? "guided" : "city");
}
