import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { interactionReducer, INITIAL_STATE } from "../interaction/reducer";
import { EMPTY_FILTERS, type Action, type InteractionState, type Snapshot } from "../interaction/types";
import { loadPrefs, savePrefs, type StoredPrefs } from "../lib/storage";

function slugFromHash(): string {
  return window.location.hash.replace(/^#\/?/, "").split("?")[0];
}

/** Read the shareable query parameters once at boot. */
function sharedFromLocation(): { slug: string | null; filters: Partial<Snapshot["filters"]> } {
  const params = new URLSearchParams(window.location.search);
  const budget = Number(params.get("max"));
  const type = params.get("type");
  const life = params.get("life");
  const q = params.get("q");
  return {
    slug: params.get("area"),
    filters: {
      ...(Number.isFinite(budget) && budget > 0 ? { budgetMax: budget } : {}),
      ...(type === "house" || type === "condo" ? { homeType: type } : {}),
      ...(life ? { lifestyle: life.split(",").filter(Boolean) as Snapshot["filters"]["lifestyle"] } : {}),
      ...(q ? { query: q } : {}),
    },
  };
}

/**
 * The app's single source of truth: the interaction reducer, hydrated from stored preferences
 * and the URL, and persisted back on the fields that are safe to keep.
 */
export function useAppState() {
  const prefs = useRef<StoredPrefs | null>(null);
  if (prefs.current === null) prefs.current = loadPrefs();

  const boot = useMemo(() => {
    const shared = sharedFromLocation();
    const hashSlug = slugFromHash();
    const slug = shared.slug ?? hashSlug ?? prefs.current?.lastSlug ?? "";
    // No lifestyle filter is selected implicitly. These controls are hard constraints, so silently
    // turning all of them on at boot would make the initial result set contradictory. Stored or
    // shared selections are restored exactly, including an intentionally empty list.
    const stored = prefs.current?.filters;
    const filters = {
      ...EMPTY_FILTERS,
      ...stored,
      ...shared.filters,
      lifestyle: shared.filters.lifestyle ?? stored?.lifestyle ?? EMPTY_FILTERS.lifestyle,
    };
    return { slug, filters, comparisonIds: prefs.current?.comparisonIds ?? [], sheet: prefs.current?.sheet ?? "collapsed" };
    // Boot values are read once; later changes flow through the reducer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initial: InteractionState = useMemo(
    () => ({
      ...INITIAL_STATE,
      snapshot: {
        ...INITIAL_STATE.snapshot,
        slug: boot.slug,
        // A direct #/venice visit opens the guided story immediately, as the product spec requires.
        mode: boot.slug ? "guided" : "city",
        filters: boot.filters,
        comparisonIds: boot.comparisonIds,
        sheet: boot.sheet,
      },
    }),
    [boot],
  );

  const [state, dispatch] = useReducer(interactionReducer, initial);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Persist the safe subset whenever it changes. Debounced so a scroll-driven chapter change does
  // not write to storage on every frame.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = stateRef.current;
      savePrefs({
        version: 1,
        filters: current.snapshot.filters,
        lastSlug: current.snapshot.slug || null,
        savedAreas: prefs.current?.savedAreas ?? [],
        savedHomes: prefs.current?.savedHomes ?? [],
        sheet: current.snapshot.sheet,
        renderer: current.snapshot.renderer,
        comparisonIds: current.snapshot.comparisonIds,
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state.snapshot.filters, state.snapshot.slug, state.snapshot.sheet, state.snapshot.renderer, state.snapshot.comparisonIds]);

  // The hash is the navigation truth for the area; a change from Back/Forward or a pasted link
  // enters the matching mode without pushing a duplicate entry.
  useEffect(() => {
    const onHash = () => {
      const next = slugFromHash();
      const current = stateRef.current.snapshot;
      if (next === current.slug) return;
      if (next === "") dispatch({ type: "city" });
      else dispatch({ type: "enter-neighborhood", slug: next });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((action: Action) => dispatch(action), []);
  return { state, dispatch: go, stateRef };
}
