/**
 * The interaction reducer, tested as the pure state machine it is.
 *
 * Each block below maps to a row of SnapHomz_Implementation/07-qa/ACCEPTANCE.md or to a rule in
 * 02-motion/CAMERA.md. Where the reducer's actual behaviour is narrower than the prose (for
 * example, which paths pop the back stack), the test asserts what the code does and says so in a
 * comment, so a future change is a deliberate decision rather than a silent drift.
 */

import { describe, expect, it } from "vitest";

import { INITIAL_STATE, interactionReducer, returnMode, tourPaused } from "../src/interaction/reducer";
import { MAX_COMPARISON, type Action, type InteractionState } from "../src/interaction/types";
import { makeFilters, makePose } from "./fixtures";

const run = (state: InteractionState, ...actions: Action[]): InteractionState => actions.reduce(interactionReducer, state);

/** A guided Venice tour, scrolled into the Homes chapter, with a camera and the sales layer on. */
function guidedVenice(): InteractionState {
  return run(
    INITIAL_STATE,
    { type: "enter-neighborhood", slug: "venice", camera: makePose({ zoom: 12 }) },
    { type: "story-progress", chapterId: "homes", progress: 0.4, camera: makePose({ zoom: 13 }) },
    { type: "set-layers", layers: ["sales"] },
    { type: "hydrate", state: { scrollY: 2400 } },
  );
}

describe("guided → grab → free → resume-tour", () => {
  it("freezes the story on grab and keeps a checkpoint of the chapter, progress and scroll", () => {
    const guided = guidedVenice();
    const grabbed = run(guided, { type: "grab", camera: makePose({ zoom: 15, bearing: 40 }) });

    expect(grabbed.snapshot.mode).toBe("free");
    expect(grabbed.tour).not.toBeNull();
    expect(grabbed.tour).toMatchObject({
      slug: "venice",
      chapterId: "homes",
      chapterProgress: 0.4,
      scrollY: 2400,
      renderer: "maplibre",
    });
    // The checkpoint records the pose the reader took the camera at, so the glide back starts there.
    expect(grabbed.tour?.camera).toEqual(makePose({ zoom: 15, bearing: 40 }));
    expect(grabbed.snapshot.camera).toEqual(makePose({ zoom: 15, bearing: 40 }));
    expect(tourPaused(grabbed)).toBe(true);
  });

  it("restores the exact chapter, progress and scroll on resume-tour", () => {
    const grabbed = run(guidedVenice(), { type: "grab", camera: makePose({ zoom: 15 }) });
    const resumed = run(grabbed, { type: "resume-tour", camera: makePose({ zoom: 15 }) });

    expect(resumed.snapshot.mode).toBe("guided");
    expect(resumed.snapshot.chapterId).toBe("homes");
    expect(resumed.snapshot.chapterProgress).toBe(0.4);
    expect(resumed.snapshot.scrollY).toBe(2400);
    expect(resumed.tour).toBeNull();
    expect(tourPaused(resumed)).toBe(false);
  });

  it("keeps the first checkpoint when a second grab arrives while already free", () => {
    const grabbed = run(guidedVenice(), { type: "grab", camera: makePose({ zoom: 15 }) });
    const again = run(grabbed, { type: "grab", camera: makePose({ zoom: 16 }) });
    expect(again.tour).toEqual(grabbed.tour);
    expect(again.snapshot.camera).toEqual(makePose({ zoom: 16 }));
  });

  it("treats a grab outside guided as a camera update only, with no checkpoint and no generation bump", () => {
    const city = run(INITIAL_STATE, { type: "city", camera: makePose() });
    const grabbed = run(city, { type: "grab", camera: makePose({ zoom: 9 }) });
    expect(grabbed.snapshot.mode).toBe("city");
    expect(grabbed.tour).toBeNull();
    expect(grabbed.generation).toBe(city.generation);
  });

  it("ignores resume-tour outside free and focus", () => {
    const guided = guidedVenice();
    expect(run(guided, { type: "resume-tour" })).toBe(guided);
  });

  it("resumes from focus as well as free (a home opened during a paused tour)", () => {
    const grabbed = run(guidedVenice(), { type: "grab", camera: makePose({ zoom: 15 }) });
    const focused = run(grabbed, { type: "focus-home", listingId: "L1" });
    expect(focused.snapshot.mode).toBe("focus");
    const resumed = run(focused, { type: "resume-tour" });
    expect(resumed.snapshot.mode).toBe("guided");
    expect(resumed.snapshot.chapterId).toBe("homes");
    expect(resumed.snapshot.chapterProgress).toBe(0.4);
  });
});

describe("focus-home and the back stack", () => {
  it("pushes one entry when the first home is opened from guided", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16 }) });
    expect(focused.snapshot.mode).toBe("focus");
    expect(focused.snapshot.selectedListing).toBe("A");
    expect(focused.back).toHaveLength(2); // city (from enter-neighborhood) + guided
    expect(focused.back.at(-1)).toMatchObject({ mode: "guided", chapterId: "homes", layers: ["sales"] });
  });

  it("selecting A then B keeps ONE back entry and updates the selection", () => {
    const a = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16 }) });
    const b = run(a, { type: "focus-home", listingId: "B", camera: makePose({ zoom: 16.5 }) });

    expect(b.snapshot.selectedListing).toBe("B");
    expect(b.back).toHaveLength(a.back.length); // no stack growth
    expect(b.back).toEqual(a.back);
    expect(b.generation).toBe(a.generation + 1);
  });

  it("re-selecting the home already in focus only moves the camera", () => {
    const a = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16 }) });
    const again = run(a, { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16.2 }) });
    expect(again.snapshot.selectedListing).toBe("A");
    expect(again.snapshot.camera).toEqual(makePose({ zoom: 16.2 }));
    expect(again.back).toEqual(a.back);
    // Ownership did not change, so no generation bump: a late flight from the first select still lands.
    expect(again.generation).toBe(a.generation);
  });

  it("close-home from focus returns to guided with the prior layers and chapter", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16 }) });
    const closed = run(focused, { type: "close-home", camera: makePose({ zoom: 13 }) });

    expect(closed.snapshot.mode).toBe("guided");
    expect(closed.snapshot.selectedListing).toBeNull();
    expect(closed.snapshot.layers).toEqual(["sales"]);
    expect(closed.snapshot.chapterId).toBe("homes");
    expect(closed.snapshot.chapterProgress).toBe(0.4);
    // The pose handed in is the one the glide starts from.
    expect(closed.snapshot.camera).toEqual(makePose({ zoom: 13 }));
    expect(closed.generation).toBe(focused.generation + 1);
  });

  it("close-home with no camera falls back to the prior entry's pose", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16 }) });
    const closed = run(focused, { type: "close-home" });
    expect(closed.snapshot.camera).toEqual(makePose({ zoom: 16 }));
  });

  it("close-home from a city-level focus returns to city", () => {
    const city = run(INITIAL_STATE, { type: "city", camera: makePose({ zoom: 9 }) });
    const focused = run(city, { type: "focus-home", listingId: "A" });
    expect(focused.snapshot.mode).toBe("focus");
    const closed = run(focused, { type: "close-home" });
    expect(closed.snapshot.mode).toBe("city");
  });

  it("close-home is a no-op outside a transient mode", () => {
    const guided = guidedVenice();
    expect(run(guided, { type: "close-home" })).toBe(guided);
  });
});

describe("orbit", () => {
  it("starts only from focus and marks the camera as orbiting", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A" });
    const orbiting = run(focused, { type: "orbit-start" });
    expect(orbiting.snapshot.mode).toBe("orbit");
    expect(orbiting.orbiting).toBe(true);
    expect(orbiting.generation).toBe(focused.generation + 1);

    // From guided, orbit-start does nothing.
    expect(run(guidedVenice(), { type: "orbit-start" })).toEqual(guidedVenice());
  });

  it("orbit-stop with reason manual returns to focus and clears orbiting", () => {
    const orbiting = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "orbit-start" });
    const stopped = run(orbiting, { type: "orbit-stop", reason: "manual", camera: makePose({ bearing: 200 }) });

    expect(stopped.snapshot.mode).toBe("focus");
    expect(stopped.orbiting).toBe(false);
    expect(stopped.snapshot.selectedListing).toBe("A");
    expect(stopped.snapshot.camera).toEqual(makePose({ bearing: 200 }));
    expect(stopped.generation).toBe(orbiting.generation + 1);
  });

  it("orbit-stop with reason escape and done behave the same as manual", () => {
    const orbiting = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "orbit-start" });
    for (const reason of ["escape", "done"] as const) {
      const stopped = run(orbiting, { type: "orbit-stop", reason });
      expect(stopped.snapshot.mode).toBe("focus");
      expect(stopped.orbiting).toBe(false);
    }
  });

  it("orbit-stop outside orbit only clears the flag, without a generation bump", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A" });
    const stopped = run(focused, { type: "orbit-stop", reason: "done" });
    expect(stopped.snapshot.mode).toBe("focus");
    expect(stopped.orbiting).toBe(false);
    expect(stopped.generation).toBe(focused.generation);
  });
});

describe("street view", () => {
  it("street-open pushes the focus view and street-close returns to it with the prior selection and camera", () => {
    // `camera` on a transition is the pose actually visible when the camera changed hands, so the
    // focus pose is what street-open records and what street-close restores.
    const focusPose = makePose({ zoom: 16, bearing: 30 });
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: focusPose });
    const street = run(focused, { type: "street-open", camera: focusPose });

    expect(street.snapshot.mode).toBe("street");
    expect(street.snapshot.selectedListing).toBe("A");
    expect(street.generation).toBe(focused.generation + 1);
    expect(street.back.at(-1)).toMatchObject({ mode: "focus", selectedListing: "A", camera: focusPose });

    const closed = run(street, { type: "street-close" });
    expect(closed.snapshot.mode).toBe("focus");
    expect(closed.snapshot.selectedListing).toBe("A");
    expect(closed.snapshot.camera).toEqual(focusPose);
    expect(closed.generation).toBe(street.generation + 1);
    // street-close restores the view but does not pop the entry it came from: the stack does not grow,
    // and the focus entry stays available for a later close-home.
    expect(closed.back).toHaveLength(street.back.length);
  });

  it("street-close prefers the camera handed in (the pose Street View left) over the stored one", () => {
    const street = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "street-open" });
    const closed = run(street, { type: "street-close", camera: makePose({ zoom: 17.5 }) });
    expect(closed.snapshot.camera).toEqual(makePose({ zoom: 17.5 }));
  });

  it("street-open is refused outside focus and orbit", () => {
    const guided = guidedVenice();
    expect(run(guided, { type: "street-open" })).toBe(guided);
  });

  it("street-close outside street is a no-op", () => {
    const guided = guidedVenice();
    expect(run(guided, { type: "street-close" })).toBe(guided);
  });
});

describe("routes", () => {
  it("route-open and route-close return to the same focus", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16 }) });
    const route = run(focused, { type: "route-open", camera: makePose({ zoom: 12 }) });
    expect(route.snapshot.mode).toBe("route");
    expect(route.generation).toBe(focused.generation + 1);

    const closed = run(route, { type: "route-close" });
    expect(closed.snapshot.mode).toBe("focus");
    expect(closed.snapshot.selectedListing).toBe("A");
    expect(closed.generation).toBe(route.generation + 1);
  });

  it("route-open is refused outside focus", () => {
    const guided = guidedVenice();
    expect(run(guided, { type: "route-open" })).toBe(guided);
  });
});

describe("comparison", () => {
  it("compare-open remembers the mode it came from and compare-close restores mode, camera, layers and chapter", () => {
    const guided = guidedVenice();
    const opened = run(guided, { type: "compare-open", camera: makePose({ zoom: 10 }) });
    expect(opened.snapshot.mode).toBe("compare");
    expect(opened.back.at(-1)).toMatchObject({ mode: "guided", compareReturn: "guided", layers: ["sales"], chapterId: "homes" });

    const closed = run(opened, { type: "compare-close", camera: makePose({ zoom: 11 }) });
    expect(closed.snapshot.mode).toBe("guided");
    expect(closed.snapshot.layers).toEqual(["sales"]);
    expect(closed.snapshot.chapterId).toBe("homes");
    expect(closed.snapshot.chapterProgress).toBe(0.4);
    expect(closed.snapshot.camera).toEqual(makePose({ zoom: 11 }));
    expect(closed.generation).toBe(opened.generation + 1);
  });

  it("compare-close with no camera restores the stored prior pose", () => {
    // The entry records the pose visible when the tray opened (zoom 10), so that is what comes back.
    const guided = guidedVenice();
    const opened = run(guided, { type: "compare-open", camera: makePose({ zoom: 10 }) });
    const closed = run(opened, { type: "compare-close" });
    expect(closed.snapshot.camera).toEqual(makePose({ zoom: 10 }));
  });

  it("compare-toggle adds, removes and caps at MAX_COMPARISON", () => {
    const opened = run(guidedVenice(), { type: "compare-open" });
    const one = run(opened, { type: "compare-toggle", slug: "venice" });
    expect(one.snapshot.comparisonIds).toEqual(["venice"]);

    const two = run(one, { type: "compare-toggle", slug: "marina-del-rey" });
    expect(two.snapshot.comparisonIds).toEqual(["venice", "marina-del-rey"]);

    const removed = run(two, { type: "compare-toggle", slug: "venice" });
    expect(removed.snapshot.comparisonIds).toEqual(["marina-del-rey"]);

    const full = run(
      opened,
      { type: "compare-toggle", slug: "a" },
      { type: "compare-toggle", slug: "b" },
      { type: "compare-toggle", slug: "c" },
    );
    expect(full.snapshot.comparisonIds).toHaveLength(MAX_COMPARISON);

    // A fourth area pushes the oldest out rather than growing the tray.
    const over = run(full, { type: "compare-toggle", slug: "d" });
    expect(over.snapshot.comparisonIds).toEqual(["b", "c", "d"]);
    expect(over.snapshot.comparisonIds).toHaveLength(MAX_COMPARISON);
  });

  it("compare-toggle never bumps the generation (it does not move the camera)", () => {
    const opened = run(guidedVenice(), { type: "compare-open" });
    const toggled = run(opened, { type: "compare-toggle", slug: "venice" });
    expect(toggled.generation).toBe(opened.generation);
  });

  it("compare-open from city returns to city", () => {
    const city = run(INITIAL_STATE, { type: "city" });
    const opened = run(city, { type: "compare-open" });
    const closed = run(opened, { type: "compare-close" });
    expect(closed.snapshot.mode).toBe("city");
  });

  it("compare-close outside compare clears the tray ids", () => {
    const opened = run(guidedVenice(), { type: "compare-open" }, { type: "compare-toggle", slug: "venice" });
    const closed = run(opened, { type: "compare-close" });
    const stray = run(closed, { type: "compare-close" });
    expect(stray.snapshot.comparisonIds).toEqual([]);
  });
});

describe("back", () => {
  it("leaves the comparison tray as a unit, restoring the mode it came from", () => {
    const opened = run(guidedVenice(), { type: "compare-open", camera: makePose({ zoom: 10 }) });
    const back = run(opened, { type: "back" });
    expect(back.snapshot.mode).toBe("guided");
    expect(back.back).toHaveLength(opened.back.length - 1);
    expect(back.generation).toBe(opened.generation + 1);
  });

  it("from street returns to focus (via the street-close path)", () => {
    const street = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "street-open" });
    const back = run(street, { type: "back" });
    expect(back.snapshot.mode).toBe("focus");
    expect(back.snapshot.selectedListing).toBe("A");
  });

  // KNOWN DEFECT (reported to the lead, not fixed here because tests may not edit src/):
  // `back` routes street, route and orbit through `street-close`, which returns the state unchanged
  // unless mode === "street". So Back from a route or an orbit does nothing, where CAMERA.md says
  // "Any | Back or Escape | Close topmost transient view". These two use it.fails so the suite stays
  // green while the bug exists and goes red the moment it is fixed (then delete the .fails).
  it.fails("DEFECT: from route returns to focus", () => {
    const route = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "route-open" });
    const back = run(route, { type: "back" });
    expect(back.snapshot.mode).toBe("focus");
    expect(back.snapshot.selectedListing).toBe("A");
  });

  it.fails("DEFECT: from orbit returns to focus and clears orbiting", () => {
    const orbiting = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "orbit-start" });
    const back = run(orbiting, { type: "back" });
    expect(back.snapshot.mode).toBe("focus");
    expect(back.orbiting).toBe(false);
  });

  it("documents what back from route and orbit actually does today: nothing", () => {
    const route = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "route-open" });
    expect(run(route, { type: "back" })).toBe(route);
    const orbiting = run(guidedVenice(), { type: "focus-home", listingId: "A" }, { type: "orbit-start" });
    expect(run(orbiting, { type: "back" })).toBe(orbiting);
  });

  it("from focus pops to the prior view and restores its scroll", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A" });
    const back = run(focused, { type: "back" });
    expect(back.snapshot.mode).toBe("guided");
    expect(back.snapshot.selectedListing).toBeNull();
    expect(back.snapshot.chapterId).toBe("homes");
    expect(back.snapshot.scrollY).toBe(2400);
    expect(back.back).toHaveLength(focused.back.length - 1);
    expect(back.generation).toBe(focused.generation + 1);
  });

  it("from guided pops to city", () => {
    const guided = guidedVenice();
    const back = run(guided, { type: "back" });
    expect(back.snapshot.mode).toBe("city");
    // KNOWN DEFECT: the entry records the mode but not the slug, so the state ends up in city mode
    // still carrying "venice". The UI reads mode for the surface and slug for data, so this shows a
    // county view with a neighborhood still loaded. Asserted as-is below and flagged to the lead.
    expect(back.snapshot.slug).toBe("venice");
  });

  it.fails("DEFECT: back to the city entry clears the slug", () => {
    const back = run(guidedVenice(), { type: "back" });
    expect(back.snapshot.slug).toBe("");
  });

  it("with an empty stack is a no-op, so Back at the top never loops", () => {
    expect(run(INITIAL_STATE, { type: "back" })).toBe(INITIAL_STATE);
  });

  it("a full guided → focus → back → back round trip ends at the initial city view", () => {
    const guided = guidedVenice();
    const focused = run(guided, { type: "focus-home", listingId: "A" });
    const once = run(focused, { type: "back" });
    const twice = run(once, { type: "back" });
    const thrice = run(twice, { type: "back" });

    expect(once.snapshot.mode).toBe("guided");
    expect(twice.snapshot.mode).toBe("city");
    expect(thrice).toBe(twice); // nothing left to pop; no loop, no duplicate transition
  });
});

describe("generation", () => {
  /** A state in which the named action is legal, so its effect on the generation is meaningful. */
  const legalBase = (name: string): InteractionState => {
    const guided = guidedVenice();
    const free = run(guided, { type: "grab", camera: makePose() });
    const focused = run(guided, { type: "focus-home", listingId: "A" });
    const orbiting = run(focused, { type: "orbit-start" });
    switch (name) {
      case "grab":
        return guided;
      case "resume-tour":
        return free;
      case "focus-home":
        return focused; // re-selecting a different home from focus
      case "orbit-start":
      case "street-open":
      case "route-open":
        return focused;
      case "orbit-stop":
        return orbiting;
      case "street-close":
        return run(focused, { type: "street-open" });
      case "route-close":
        return run(focused, { type: "route-open" });
      case "compare-open":
        return guided;
      case "compare-close":
        return run(guided, { type: "compare-open" });
      case "close-home":
        return focused;
      case "back":
        return focused;
      default:
        return free;
    }
  };

  const ownershipChanges: Array<[string, Action]> = [
    ["enter-neighborhood", { type: "enter-neighborhood", slug: "venice" }],
    ["city", { type: "city" }],
    ["grab", { type: "grab", camera: makePose() }],
    ["resume-tour", { type: "resume-tour" }],
    ["focus-home", { type: "focus-home", listingId: "B" }],
    ["orbit-start", { type: "orbit-start" }],
    ["orbit-stop", { type: "orbit-stop", reason: "manual" }],
    ["street-open", { type: "street-open" }],
    ["street-close", { type: "street-close" }],
    ["route-open", { type: "route-open" }],
    ["route-close", { type: "route-close" }],
    ["compare-open", { type: "compare-open" }],
    ["compare-close", { type: "compare-close" }],
    ["close-home", { type: "close-home" }],
    ["back", { type: "back" }],
  ];

  it("increments on every ownership change", () => {
    for (const [name, action] of ownershipChanges) {
      const base = legalBase(name);
      const next = interactionReducer(base, action);
      expect(next, `${name} should change the state`).not.toBe(base);
      expect(next.generation, `${name} should bump the generation`).toBe(base.generation + 1);
    }
  });

  it("does not increment for state that does not move the camera", () => {
    const base = run(guidedVenice(), { type: "focus-home", listingId: "A" });
    const quiet: Array<[string, Action]> = [
      ["story-progress", { type: "story-progress", chapterId: "trend", progress: 0.2 }],
      ["compare-toggle", { type: "compare-toggle", slug: "venice" }],
      ["set-filters", { type: "set-filters", filters: makeFilters({ query: "venice" }) }],
      ["toggle-layer", { type: "toggle-layer", id: "active" }],
      ["set-layers", { type: "set-layers", layers: ["active"] }],
      ["set-sheet", { type: "set-sheet", sheet: "expanded" }],
      ["set-renderer", { type: "set-renderer", renderer: "google3d" }],
      ["set-selected-pois", { type: "set-selected-pois", ids: ["p1"] }],
      ["set-camera", { type: "set-camera", camera: makePose() }],
      ["hydrate", { type: "hydrate", state: { scrollY: 10 } }],
    ];
    for (const [name, action] of quiet) {
      expect(interactionReducer(base, action).generation, `${name} must not bump the generation`).toBe(base.generation);
    }
  });
});

describe("isolation of filters, layers and the sheet", () => {
  it("set-filters changes only the filters", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A" });
    const filters = makeFilters({ query: "venice", budgetMax: 1_500_000, homeType: "condo", lifestyle: ["coastal"] });
    const next = run(focused, { type: "set-filters", filters });

    expect(next.snapshot.filters).toEqual(filters);
    expect(next.snapshot.selectedListing).toBe("A");
    expect(next.snapshot.layers).toEqual(focused.snapshot.layers);
    expect(next.snapshot.mode).toBe("focus");
    expect(next.snapshot.sheet).toBe(focused.snapshot.sheet);
    expect(next.back).toEqual(focused.back);
  });

  it("set-layers does not disturb the selection, mode or chapter", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A" });
    const next = run(focused, { type: "set-layers", layers: ["active", "routes"] });

    expect(next.snapshot.layers).toEqual(["active", "routes"]);
    expect(next.snapshot.selectedListing).toBe("A");
    expect(next.snapshot.mode).toBe("focus");
    expect(next.snapshot.chapterId).toBe("homes");
    expect(next.snapshot.filters).toEqual(focused.snapshot.filters);
  });

  it("toggle-layer adds and removes without touching anything else", () => {
    const base = guidedVenice();
    const on = run(base, { type: "toggle-layer", id: "active" });
    expect(on.snapshot.layers).toEqual(["sales", "active"]);
    const off = run(on, { type: "toggle-layer", id: "sales" });
    expect(off.snapshot.layers).toEqual(["active"]);
    expect(off.snapshot.chapterId).toBe("homes");
    expect(off.snapshot.selectedListing).toBe(base.snapshot.selectedListing);
  });

  it("set-sheet scrolls the sheet only: no camera, chapter or mode change", () => {
    const guided = guidedVenice();
    for (const sheet of ["half", "expanded", "collapsed"] as const) {
      const next = run(guided, { type: "set-sheet", sheet });
      expect(next.snapshot.sheet).toBe(sheet);
      expect(next.snapshot.mode).toBe("guided");
      expect(next.snapshot.chapterId).toBe("homes");
      expect(next.snapshot.chapterProgress).toBe(0.4);
      expect(next.snapshot.camera).toEqual(guided.snapshot.camera);
    }
  });

  it("story-progress is ignored outside guided, so a stale scroll cannot move a free camera", () => {
    const free = run(guidedVenice(), { type: "grab", camera: makePose({ zoom: 15 }) });
    expect(run(free, { type: "story-progress", chapterId: "trend", progress: 0.9 })).toBe(free);
  });

  it("set-renderer keeps the pose and selection, so a renderer swap does not lose the view", () => {
    const focused = run(guidedVenice(), { type: "focus-home", listingId: "A", camera: makePose({ zoom: 16 }) });
    const swapped = run(focused, { type: "set-renderer", renderer: "google3d" });
    expect(swapped.snapshot.renderer).toBe("google3d");
    expect(swapped.snapshot.camera).toEqual(makePose({ zoom: 16 }));
    expect(swapped.snapshot.selectedListing).toBe("A");
  });
});

describe("history bounds", () => {
  it("caps the back stack so repeated entry and exit cannot grow it without limit", () => {
    let state = INITIAL_STATE;
    for (let i = 0; i < 60; i += 1) {
      state = run(state, { type: "enter-neighborhood", slug: `area-${i}` }, { type: "city" });
    }
    expect(state.back.length).toBeLessThanOrEqual(24);
  });

  it("enter-neighborhood from compare keeps the tray ids and leaves the tray", () => {
    const opened = run(guidedVenice(), { type: "compare-open" }, { type: "compare-toggle", slug: "venice" });
    const entered = run(opened, { type: "enter-neighborhood", slug: "marina-del-rey" });
    expect(entered.snapshot.mode).toBe("guided");
    expect(entered.snapshot.slug).toBe("marina-del-rey");
    expect(entered.snapshot.comparisonIds).toEqual(["venice"]);
    expect(entered.snapshot.chapterId).toBeNull();
    expect(entered.snapshot.layers).toEqual([]);
  });
});

describe("selectors", () => {
  it("returnMode names the mode a transient panel returns to", () => {
    const guided = guidedVenice();
    // The stack from enter-neighborhood is [city, guided]. From guided the topmost non-transient
    // entry is the city one; from a focus inside guided it is the guided entry.
    expect(returnMode(guided)).toBe("city");
    const focused = run(guided, { type: "focus-home", listingId: "A" });
    expect(returnMode(focused)).toBe("guided");
    expect(returnMode(INITIAL_STATE)).toBe("city");
    // With no history at all but a slug (a deep link straight into a focus), it falls back to guided.
    const orphan = { ...INITIAL_STATE, snapshot: { ...INITIAL_STATE.snapshot, slug: "venice", mode: "focus" as const } };
    expect(returnMode(orphan)).toBe("guided");
  });

  it("tourPaused is true only while a checkpoint waits in free or focus", () => {
    expect(tourPaused(INITIAL_STATE)).toBe(false);
    const guided = guidedVenice();
    expect(tourPaused(guided)).toBe(false);
    const free = run(guided, { type: "grab", camera: makePose() });
    expect(tourPaused(free)).toBe(true);
    const focused = run(free, { type: "focus-home", listingId: "A" });
    expect(tourPaused(focused)).toBe(true);
    const resumed = run(focused, { type: "resume-tour" });
    expect(tourPaused(resumed)).toBe(false);
  });
});

describe("purity", () => {
  it("never mutates the state it is given", () => {
    const guided = guidedVenice();
    const frozen = JSON.stringify(guided);
    run(
      guided,
      { type: "grab", camera: makePose() },
      { type: "focus-home", listingId: "A" },
      { type: "orbit-start" },
      { type: "orbit-stop", reason: "manual" },
      { type: "compare-open" },
      { type: "compare-toggle", slug: "venice" },
      { type: "back" },
      { type: "close-home" },
      { type: "set-layers", layers: ["active"] },
    );
    expect(JSON.stringify(guided)).toBe(frozen);
  });

  it("returns the same object for an unknown action, so React can bail out of a render", () => {
    const guided = guidedVenice();
    const unknown = { type: "not-an-action" } as unknown as Action;
    expect(interactionReducer(guided, unknown)).toBe(guided);
  });
});
