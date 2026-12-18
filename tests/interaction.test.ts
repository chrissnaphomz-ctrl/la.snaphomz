/**
 * The interaction rules, tested as pure functions.
 *
 * Each block maps to a row of SnapHomz_Implementation/07-qa/ACCEPTANCE.md or a rule in
 * 02-motion/CAMERA.md. Nothing here touches a real map or a real window: `classifyGesture`,
 * `scrollForChapter` and `syncHash` are all pure, and the browser-facing wrappers are thin enough
 * that the browser checks in tests/e2e cover them.
 */

import { describe, expect, it } from "vitest";

import { classifyGesture, DRAG_THRESHOLD, KEYBOARD_ZOOM_STEP, type GestureInput } from "../src/interaction/gestures";
import { CHAPTER_SWITCH, positionAtScroll, scrollForChapter, scrollForIndex } from "../src/interaction/checkpoint";
import { hashForSlug, readSlugFromHash, syncHash } from "../src/interaction/history";
import type { Action, Snapshot } from "../src/interaction/types";
import type { Chapter } from "../story/chapters";

/* ------------------------------------------------------------------ gesture policy */

/** A wheel input with sensible defaults; override what the case is about. */
function wheelIn(overrides: Partial<Extract<GestureInput, { kind: "wheel" }>> = {}): GestureInput {
  return { kind: "wheel", mode: "guided", ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 100, coarse: false, ...overrides };
}

function dragIn(overrides: Partial<Extract<GestureInput, { kind: "drag" }>> = {}): GestureInput {
  return { kind: "drag", mode: "guided", pointerType: "mouse", distance: DRAG_THRESHOLD + 4, coarse: false, ...overrides };
}

describe("classifyGesture: guided mode keeps the page", () => {
  it("lets a plain wheel scroll the story and never zooms the map", () => {
    const verdict = classifyGesture(wheelIn({ mode: "guided" }));
    expect(verdict).toMatchObject({ grab: false, map: false, story: true });
  });

  it("treats ctrl + wheel (a trackpad pinch) as a deliberate grab", () => {
    const verdict = classifyGesture(wheelIn({ mode: "guided", ctrlKey: true }));
    expect(verdict).toMatchObject({ grab: true, map: true, story: false });
  });

  it("treats meta + wheel the same way on a Mac", () => {
    expect(classifyGesture(wheelIn({ mode: "guided", metaKey: true })).grab).toBe(true);
  });

  it("does not grab on a horizontal-only trackpad swipe", () => {
    const verdict = classifyGesture(wheelIn({ mode: "guided", deltaX: 120, deltaY: 2 }));
    expect(verdict.grab).toBe(false);
    expect(verdict.story).toBe(true);
  });

  it("leaves a press under the threshold alone, so the click still fires", () => {
    const verdict = classifyGesture(dragIn({ distance: DRAG_THRESHOLD - 1 }));
    expect(verdict).toMatchObject({ grab: false, map: false, story: false });
  });

  it("grabs on a desktop drag past the threshold", () => {
    expect(classifyGesture(dragIn({ distance: DRAG_THRESHOLD + 1 }))).toMatchObject({ grab: true, map: true });
  });

  it("reserves one-finger motion for the story on touch, in guided mode", () => {
    expect(classifyGesture(dragIn({ pointerType: "touch" }))).toMatchObject({ grab: false, story: true });
  });

  it("always grabs on a pinch, in every mode", () => {
    for (const mode of ["guided", "city", "free", "focus", "orbit", "street", "route", "compare"] as const) {
      expect(classifyGesture({ kind: "touch", mode, touches: 2, coarse: true })).toMatchObject({ grab: true, map: true });
    }
  });
});

describe("classifyGesture: free mode hands the map over", () => {
  it("zooms at the pointer on a plain wheel and never advances the chapter", () => {
    const verdict = classifyGesture(wheelIn({ mode: "free" }));
    expect(verdict).toMatchObject({ grab: true, map: true, story: false });
  });

  it("pans on a drag and on one finger", () => {
    expect(classifyGesture(dragIn({ mode: "free" })).grab).toBe(true);
    expect(classifyGesture({ kind: "touch", mode: "free", touches: 1, coarse: true }).grab).toBe(true);
  });

  it("still treats a sub-threshold press as a click", () => {
    expect(classifyGesture(dragIn({ mode: "free", distance: 2 })).grab).toBe(false);
  });
});

describe("classifyGesture: cancellation", () => {
  it("never grabs on a cancel", () => {
    expect(classifyGesture({ kind: "cancel", mode: "guided" })).toMatchObject({ grab: false, map: false, story: false });
  });
});

/* ------------------------------------------------------------------ checkpoint scroll */

/** Five chapters with the story's real proportions; the ids match story/chapters.ts. */
const chapters: Chapter[] = [
  { id: "hero", height: 1.2 },
  { id: "homes", height: 1.6 },
  { id: "trend", height: 1.4 },
  { id: "places", height: 1.3 },
  { id: "closing", height: 1.0 },
].map((chapter) => ({ ...chapter, kind: "story", headline: "", camera: { center: [0, 0], zoomDelta: 0, pitch: 0, bearing: 0 }, layers: [], labels: [], stats: [] })) as Chapter[];

const VIEWPORT = 900;

describe("scrollForChapter is the exact inverse of the story's own mapping", () => {
  it("round-trips every chapter at every progress the story can report", () => {
    const samples = [0, 0.05, 0.3, 0.5, 0.7, 0.85, CHAPTER_SWITCH - 0.002, CHAPTER_SWITCH, 0.9, 0.999, 1];
    for (let index = 0; index < chapters.length; index += 1) {
      const last = index === chapters.length - 1;
      for (const progress of samples) {
        const scrollY = scrollForIndex(chapters, index, progress, { viewport: VIEWPORT });
        const back = positionAtScroll(chapters, scrollY, { viewport: VIEWPORT });
        // Past the switch point the story reports the next chapter, so the checkpoint clamps.
        const expected = last ? progress : Math.min(progress, CHAPTER_SWITCH - 0.001);
        expect(back.index, `${chapters[index].id} at ${progress}`).toBe(index);
        expect(back.progress).toBeCloseTo(expected, 2);
      }
    }
  });

  it("never restores a progress that would read back as the next chapter", () => {
    // 0.95 through Homes would switch the active chapter to Prices; the restore must sit below it.
    const scrollY = scrollForChapter(chapters, "homes", 0.95, { viewport: VIEWPORT });
    expect(positionAtScroll(chapters, scrollY, { viewport: VIEWPORT }).index).toBe(1);
  });

  it("returns the top of the story for an unknown chapter", () => {
    expect(scrollForChapter(chapters, "nope", 0.5, { viewport: VIEWPORT })).toBe(0);
    expect(scrollForChapter(chapters, null, 0.5, { viewport: VIEWPORT })).toBe(0);
    expect(scrollForChapter([], "homes", 0.5, { viewport: VIEWPORT })).toBe(0);
  });

  it("lands on the right chapter for a rail click", () => {
    for (let index = 0; index < chapters.length; index += 1) {
      const scrollY = scrollForIndex(chapters, index, 0, { viewport: VIEWPORT });
      expect(positionAtScroll(chapters, scrollY, { viewport: VIEWPORT }).index).toBe(index);
    }
  });
});

/* ------------------------------------------------------------------ history */

describe("hash routing", () => {
  it("reads the county and a neighborhood from every spelling the app has used", () => {
    expect(readSlugFromHash("")).toBe("");
    expect(readSlugFromHash("#")).toBe("");
    expect(readSlugFromHash("#/")).toBe("");
    expect(readSlugFromHash("#/venice")).toBe("venice");
    expect(readSlugFromHash("#venice")).toBe("venice");
    expect(readSlugFromHash("#/venice?x=1")).toBe("venice");
  });

  it("writes a canonical hash", () => {
    expect(hashForSlug("")).toBe("#/");
    expect(hashForSlug("venice")).toBe("#/venice");
  });
});

/** A window-shaped stub: just enough for syncHash, with the history calls recorded. */
function fakeWindow(hash: string) {
  const calls: Array<{ kind: "push" | "replace"; url: string }> = [];
  const win = {
    location: { hash },
    history: {
      state: null,
      pushState(_state: unknown, _title: string, url: string) {
        calls.push({ kind: "push", url });
        win.location.hash = url;
      },
      replaceState(_state: unknown, _title: string, url: string) {
        calls.push({ kind: "replace", url });
        win.location.hash = url;
      },
    },
    scrollY: 0,
  };
  return { win, calls };
}

const snapshot = (slug: string): Snapshot => ({
  slug,
  mode: slug ? "guided" : "city",
  renderer: "maplibre",
  camera: null,
  chapterId: null,
  chapterProgress: 0,
  scrollY: 0,
  selectedListing: null,
  selectedPoiIds: [],
  filters: { query: "", budgetMax: null, homeType: "any", lifestyle: [] },
  layers: [],
  comparisonIds: [],
  sheet: "collapsed",
});

describe("syncHash pushes only meaningful navigation", () => {
  const enter: Action = { type: "enter-neighborhood", slug: "venice" };
  const city: Action = { type: "city" };
  const focus: Action = { type: "focus-home", listingId: "closed-sale:3" };
  const progress: Action = { type: "story-progress", chapterId: "homes", progress: 0.4 };
  const compare: Action = { type: "compare-open" };

  it("pushes one entry for entering a neighborhood", () => {
    const { win, calls } = fakeWindow("#/");
    const result = syncHash(enter, snapshot("venice"), { win: win as unknown as Window });
    expect(result).toMatchObject({ kind: "push", pushed: true, hash: "#/venice" });
    expect(calls).toHaveLength(1);
  });

  it("pushes one entry for returning to the county", () => {
    const { win, calls } = fakeWindow("#/venice");
    expect(syncHash(city, snapshot(""), { win: win as unknown as Window }).kind).toBe("push");
    expect(calls).toHaveLength(1);
  });

  it("does not push for focus, orbit, street, route, compare, filters or story progress", () => {
    for (const action of [focus, progress, compare, { type: "set-filters", filters: snapshot("venice").filters } as Action]) {
      const { win, calls } = fakeWindow("#/venice");
      const result = syncHash(action, snapshot("venice"), { win: win as unknown as Window });
      expect(result.kind, action.type).toBe("noop");
      expect(calls, action.type).toHaveLength(0);
    }
  });

  it("does not duplicate an entry for the same slug", () => {
    const { win, calls } = fakeWindow("#/venice");
    expect(syncHash(enter, snapshot("venice"), { win: win as unknown as Window }).kind).toBe("noop");
    expect(calls).toHaveLength(0);
  });

  it("replaces rather than pushes when only the spelling of the hash differs", () => {
    const { win, calls } = fakeWindow("#venice");
    const result = syncHash(enter, snapshot("venice"), { win: win as unknown as Window });
    expect(result).toMatchObject({ kind: "replace", pushed: false });
    expect(calls).toEqual([{ kind: "replace", url: "#/venice" }]);
  });

  it("honours an explicit replace for a redirect", () => {
    const { win, calls } = fakeWindow("#/");
    const result = syncHash(enter, snapshot("venice"), { win: win as unknown as Window, replace: true });
    expect(result.kind).toBe("replace");
    expect(calls).toEqual([{ kind: "replace", url: "#/venice" }]);
  });
});

describe("keyboard step", () => {
  it("is a fraction of a zoom level, not a whole one", () => {
    expect(KEYBOARD_ZOOM_STEP).toBeGreaterThan(0);
    expect(KEYBOARD_ZOOM_STEP).toBeLessThan(1);
  });
});
