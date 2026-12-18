/**
 * The tour checkpoint: where the story was when the reader took the camera, and how to put it
 * back exactly.
 *
 * ## The guarantee
 *
 * "Free explore → Resume restores exact chapter and progress without a scroll jump."
 *
 * Three separate things have to survive a trip into free look and back:
 *
 *  1. **Which chapter** and **how far through it**. Those come from the reducer's snapshot
 *     (`chapterId`, `chapterProgress`), captured when the hand landed on the map, not read back
 *     from the DOM later.
 *  2. **The scroll offset** the story is derived from. `useScrollStory` recomputes its position
 *     from `window.scrollY` on every scroll event, so restoring the chapter means restoring the
 *     scroll, and doing it with `behavior: "instant"` so no smooth animation drags the camera
 *     across the county on the way back.
 *  3. **Silence during the restore.** While free look is on, App's own scroll listener hands the
 *     camera back to the story on the next scroll (that is how a wheel-out works). A restore that
 *     fires a scroll event would therefore re-trigger that handover mid-restore and fight the
 *     write. `restoreTourScroll` brackets the write in a suspend window: every listener that
 *     consults `storyScrollSuspended()` stays quiet for the duration, and the window closes on
 *     the next animation frame after the scroll event has been delivered.
 *
 * ## The inverse mapping
 *
 * `scrollForChapter` is the exact inverse of `positionFor` in story/useScrollStory.ts:
 *
 *     chapter i occupies [start, start + height_i * viewport), progress = (scrollY - start) / length
 *
 * One wrinkle is deliberate. `positionFor` reports the *next* chapter once progress passes 0.86
 * (`switchEarly`), so a checkpoint recorded from the live position can only hold a progress above
 * 0.86 for the final chapter. `scrollForChapter` clamps to that same rule, so a restored offset
 * always reads back as the chapter and progress it was captured with. If it were allowed to drift
 * past the switch point, "Resume tour · Homes" would quietly land on Prices.
 */

import type { Chapter } from "../story/chapters";
import type { CameraPose, Renderer, Snapshot, TourCheckpoint } from "./types";

/** Where `positionFor` switches the active chapter to the next one. Keep in step with useScrollStory. */
export const CHAPTER_SWITCH = 0.86;

/* ------------------------------------------------------------------ capture */

/**
 * Take a checkpoint from the reducer's snapshot. `camera` should be the pose actually visible at
 * the moment the hand landed (read it from the adapter), so the glide back starts where the
 * reader left the view rather than where the story last commanded it.
 */
export function captureTour(snapshot: Snapshot, camera: CameraPose | null, renderer?: Renderer): TourCheckpoint {
  return {
    slug: snapshot.slug,
    chapterId: snapshot.chapterId,
    chapterProgress: clamp01(snapshot.chapterProgress),
    scrollY: snapshot.scrollY,
    camera: camera ?? snapshot.camera,
    renderer: renderer ?? snapshot.renderer,
  };
}

/** A checkpoint for a chapter the reader picked directly (a rail click), with no prior pose. */
export function checkpointForChapter(slug: string, chapters: Chapter[], chapterId: string, progress: number, renderer: Renderer = "maplibre"): TourCheckpoint {
  return {
    slug,
    chapterId,
    chapterProgress: clamp01(progress),
    scrollY: scrollForChapter(chapters, chapterId, progress),
    camera: null,
    renderer,
  };
}

/* ------------------------------------------------------------------ scroll mapping */

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function viewportOf(options: { viewport?: number }): number {
  if (options.viewport && options.viewport > 0) return options.viewport;
  return typeof window === "undefined" ? 800 : window.innerHeight;
}

/**
 * The `window.scrollY` that puts the story on `chapterId` at `progress` (0 to 1 through it).
 * Returns 0 for an unknown chapter, which is the top of the story.
 */
export function scrollForChapter(chapters: Chapter[], chapterId: string | null, progress: number, options: { viewport?: number } = {}): number {
  if (!chapters.length || !chapterId) return 0;
  const index = chapters.findIndex((chapter) => chapter.id === chapterId);
  if (index < 0) return 0;
  return scrollForIndex(chapters, index, progress, options);
}

/** The same mapping by chapter index; useful for the rail's own clicks. */
export function scrollForIndex(chapters: Chapter[], index: number, progress: number, options: { viewport?: number } = {}): number {
  if (!chapters.length) return 0;
  const viewport = viewportOf(options);
  const at = Math.min(chapters.length - 1, Math.max(0, index));
  let start = 0;
  for (let i = 0; i < at; i += 1) start += chapters[i].height * viewport;
  const length = Math.max(1, chapters[at].height * viewport);
  // Clamp to the range that reads back as this chapter (see the module note).
  const local = at === chapters.length - 1 ? clamp01(progress) : Math.min(clamp01(progress), CHAPTER_SWITCH - 0.001);
  return Math.round(start + local * length);
}

/**
 * The chapter index and progress a scroll offset lands on, matching `positionFor` exactly. Exposed
 * so App can assert, after a restore, that the story really is where the checkpoint said.
 */
export function positionAtScroll(chapters: Chapter[], scrollY: number, options: { viewport?: number } = {}): { index: number; progress: number } {
  if (!chapters.length) return { index: 0, progress: 0 };
  const viewport = viewportOf(options);
  let start = 0;
  const last = chapters.length - 1;
  for (let index = 0; index < chapters.length; index += 1) {
    const length = chapters[index].height * viewport;
    if (scrollY < start + length || index === last) {
      const progress = clamp01((scrollY - start) / Math.max(1, length));
      return progress > CHAPTER_SWITCH && index < last ? { index: index + 1, progress: 0 } : { index, progress };
    }
    start += length;
  }
  return { index: last, progress: 1 };
}

/* ------------------------------------------------------------------ the suspend window */

let suspendedUntil = 0;
let releaseTimer = 0;

/**
 * True while a programmatic scroll restore is in progress. App's scroll listeners should return
 * early when this is true; everything else is unaffected.
 */
export function storyScrollSuspended(): boolean {
  return suspendedUntil > performance.now();
}

/**
 * Run `work` with story scroll listeners muted for `ms` (default: two frames). Returns what
 * `work` returned. Used by `restoreTourScroll`; exposed so a caller can mute around its own jump.
 */
export function withoutStoryScroll<T>(work: () => T, ms = 64): T {
  const end = performance.now() + ms;
  suspendedUntil = Math.max(suspendedUntil, end);
  window.clearTimeout(releaseTimer);
  // Clear the flag shortly after the window closes so nothing reads a stale "true".
  releaseTimer = window.setTimeout(() => {
    suspendedUntil = 0;
  }, ms + 16);
  try {
    return work();
  } finally {
    // Nothing else: the timer above ends the window, so the scroll event that the write fires
    // (delivered asynchronously) is inside it.
  }
}

/** End the suspend window now. */
export function releaseStoryScroll(): void {
  window.clearTimeout(releaseTimer);
  suspendedUntil = 0;
}

/* ------------------------------------------------------------------ restoring */

export type RestoredScroll = {
  /** Whether the window was actually moved. False when it was already there. */
  moved: boolean;
  /** Where the restore put it. */
  scrollY: number;
  /**
   * False when the suspend window has closed: App should keep the scroll alone either way, but
   * may advance a chapter animation once this is true.
   */
  readonly suspended: boolean;
  /** Close the suspend window early (App calls this once the story has re-read the position). */
  release(): void;
};

export type RestoreOptions = {
  viewport?: number;
  /** How long to keep story listeners muted after the write, in ms. Default 64. */
  suspendMs?: number;
  /** Skip the write when the window is already within a pixel of the target. Default true. */
  skipIfClose?: boolean;
};

/**
 * Put the reader back where the checkpoint says, in one instant scroll.
 *
 * The write happens inside a suspend window (`storyScrollSuspended()` is true while it runs), and
 * the window stays open for `suspendMs` afterwards so the scroll event the browser dispatches is
 * seen by listeners that honour the flag. The caller does not have to do anything else; call
 * `release()` when the story has settled if it needs the second frame back sooner.
 */
export function restoreTourScroll(checkpoint: TourCheckpoint, chapters: Chapter[], options: RestoreOptions = {}): RestoredScroll {
  const suspendMs = options.suspendMs ?? 64;
  const target = scrollForChapter(chapters, checkpoint.chapterId, checkpoint.chapterProgress, options);
  let moved = false;

  if (typeof window !== "undefined") {
    const skip = options.skipIfClose !== false && Math.abs(window.scrollY - target) < 1;
    if (!skip) {
      withoutStoryScroll(() => {
        window.scrollTo({ top: target, behavior: "instant" });
        // A layout that is still settling can clamp the first write; one more makes it stick.
        if (Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
      }, suspendMs);
      moved = Math.abs(window.scrollY - target) < 2;
    }
  }

  return {
    moved,
    scrollY: typeof window === "undefined" ? target : window.scrollY,
    get suspended() {
      return storyScrollSuspended();
    },
    release: releaseStoryScroll,
  };
}

/**
 * The reverse of `captureTour` in one call: scroll home, then report whether the story now reads
 * back as the chapter that was captured. App can use the boolean to decide between "done" and
 * "the layout moved under us, re-pin the chapter".
 */
export function resumeTour(
  checkpoint: TourCheckpoint,
  chapters: Chapter[],
  options: RestoreOptions = {},
): { scroll: RestoredScroll; index: number; progress: number; exact: boolean } {
  const scroll = restoreTourScroll(checkpoint, chapters, options);
  const at = positionAtScroll(chapters, scroll.scrollY, options);
  const expected = checkpoint.chapterId ? chapters.findIndex((chapter) => chapter.id === checkpoint.chapterId) : 0;
  const exact = expected < 0 || (at.index === expected && Math.abs(at.progress - clamp01(checkpoint.chapterProgress)) < 0.01);
  return { scroll, index: at.index, progress: at.progress, exact };
}
