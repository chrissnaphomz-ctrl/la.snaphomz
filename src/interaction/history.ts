/**
 * Browser history and the existing `#/` / `#/<slug>` routing, reconciled.
 *
 * ## What the URL means
 *
 * `#/` is the county; `#/<slug>` is one neighborhood. Nothing else goes in the hash: focus,
 * orbit, street, route and comparison are sub-views of a place, and pushing an entry for each
 * one would mean Back takes four presses to leave a home — and would put a private address in
 * the URL. Filters live in the query string, written by the lead's storage module, not here.
 *
 * ## The rules this module enforces
 *
 *  1. **One entry per meaningful navigation.** Only city ↔ neighborhood writes history. Sub-view
 *     transitions dispatch reducer actions and never touch `window.history`.
 *  2. **Back and Forward do not push.** A `popstate`/`hashchange` caused by the browser is
 *     *restoration*: the handler receives the target slug and reconciles state to it. Writing the
 *     hash in response to a hash change is exactly how a Back button starts a loop, so
 *     `syncHash` never runs on the popstate path.
 *  3. **No duplicate entries.** `syncHash` compares against the hash that is already there; the
 *     same slug twice is a no-op. A navigation that replaces the current view (the initial
 *     redirect of a pasted `?area=venice` link, say) can pass `replace: true`.
 *  4. **Scroll is not reset on restoration.** Every `pushState`/`replaceState` records the scroll
 *     offset it was made at. When Back returns to that entry, `restoreScrollFor` scrolls back to
 *     it with `behavior: "instant"` — no smooth animation, no position 0 flash — and reports
 *     `keepScroll` so App does not do its own reset. A fresh navigation (a click, a pasted link)
 *     gives `keepScroll: false` and App may start at the top.
 *  5. **No reading `window` during render.** The current slug is passed in; the popstate handler
 *     is an explicit subscription with a disposer.
 *
 * ## What App must do
 *
 *  - `readSlugFromHash()` once at boot, pass it into the reducer's initial state.
 *  - `attachPopState(handler)` once; route the slug it reports through the reducer
 *    (`city` / `enter-neighborhood`) and honour `keepScroll`.
 *  - `syncHash({ slug }, snapshot)` after the reducer settles, on navigation *actions only*.
 *  - `rememberScroll()` on every scroll (debounced), and `restoreScrollFor(slug)` inside the
 *    popstate handler before dispatching, so the scroll position the story derives is the one
 *    that was left.
 */

import type { Action, Snapshot } from "./types";

/* ------------------------------------------------------------------ reading */

/** The slug in the current hash: `""` for the county, otherwise the area. Never throws. */
export function readSlugFromHash(hash?: string): string {
  const raw = hash ?? (typeof window === "undefined" ? "" : window.location.hash);
  // `#/`, `#`, `#/venice?x=1` and `#venice` all resolve sensibly.
  return raw.replace(/^#\/?/, "").split("?")[0].split("&")[0].trim();
}

/** The canonical hash for a slug. Always `#/` or `#/<slug>`, so links are predictable. */
export function hashForSlug(slug: string): string {
  return slug ? `#/${encodeURIComponent(slug)}` : "#/";
}

/* ------------------------------------------------------------------ scroll memory */

/**
 * A small, bounded map from slug to the scroll offset last seen there. Keyed by the hash the
 * reader was on, so Back restores the offset of the entry it returns to rather than of wherever
 * they happened to be last.
 */
const MAX_ENTRIES = 32;
const scrollMemory = new Map<string, number>();

function windowAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.scrollY === "number";
}

/** Record the current scroll offset against the current hash. Cheap; call it on every scroll. */
export function rememberScroll(hash?: string): void {
  if (!windowAvailable()) return;
  const key = hash ?? (window.location.hash || hashForSlug(readSlugFromHash()));
  scrollMemory.delete(key);
  scrollMemory.set(key, window.scrollY);
  while (scrollMemory.size > MAX_ENTRIES) {
    const oldest = scrollMemory.keys().next().value;
    if (oldest === undefined) break;
    scrollMemory.delete(oldest);
  }
}

/** The offset remembered for a slug, or `null` if this build has not seen it. */
export function rememberedScroll(slug: string): number | null {
  if (!windowAvailable()) return null;
  return scrollMemory.get(`#/${slug}`) ?? scrollMemory.get(slug) ?? null;
}

/**
 * Put the window back where it was, without animation and without a smooth-scroll that the story
 * listener would fight. Returns whether it moved.
 */
export function restoreScrollTo(top: number): boolean {
  if (!windowAvailable()) return false;
  if (Math.abs(window.scrollY - top) < 1) return false;
  window.scrollTo({ top, behavior: "instant" });
  // Some engines clamp the first call while layout settles; one re-apply makes it stick.
  if (Math.abs(window.scrollY - top) > 1) window.scrollTo(0, top);
  return true;
}

/* ------------------------------------------------------------------ writing */

export type SyncOptions = {
  /** Replace the current entry instead of pushing a new one (a redirect of a pasted link). */
  replace?: boolean;
  /** The window this is running in; defaults to the global one. */
  win?: Window;
};

export type SyncResult = {
  /** What actually happened. `noop` means the hash already said this. */
  kind: "noop" | "push" | "replace";
  hash: string;
  /** False while a popstate is being handled: a push then would start a loop. */
  pushed: boolean;
};

/** Guards against writing history from inside a popstate handler. */
let restoring = false;

/**
 * Make the hash match `desired.slug`, but only when the reducer reached that slug through a
 * meaningful navigation. Pass the *action* as well so this module can decide: `story-progress`,
 * `focus-home`, `orbit-*`, `street-*`, `route-*`, `compare-*`, `set-*`, `grab` and friends never
 * push. `enter-neighborhood` and `city` do.
 *
 * Never pushes while `attachPopState` is dispatching, which is what keeps Back from looping.
 */
export function syncHash(action: Action | null, snapshot: Snapshot | null, options: SyncOptions = {}): SyncResult {
  const win = options.win ?? (typeof window === "undefined" ? null : window);
  const desired: string = snapshot?.slug ?? "";
  const target = hashForSlug(desired);
  if (!win) return { kind: "noop", hash: target, pushed: false };

  if (!meaningful(action)) return { kind: "noop", hash: target, pushed: false };
  if (restoring) return { kind: "noop", hash: target, pushed: false };
  if (win.location.hash === target) return { kind: "noop", hash: target, pushed: false };
  // Same slug reached by a different spelling of the hash (`#venice` vs `#/venice`): replace it.
  if (readSlugFromHash(win.location.hash) === desired) {
    win.history.replaceState(win.history.state, "", target);
    return { kind: "replace", hash: target, pushed: false };
  }

  // The offset being left behind is the one Back should return to.
  rememberScroll(win.location.hash);
  if (options.replace) {
    win.history.replaceState(win.history.state, "", target);
    return { kind: "replace", hash: target, pushed: false };
  }
  win.history.pushState(win.history.state, "", target);
  return { kind: "push", hash: target, pushed: true };
}

/** Actions that change which place the reader is in, and so deserve a history entry. */
function meaningful(action: Action | null): boolean {
  if (!action) return true; // Explicit call with no action: the caller has already decided.
  switch (action.type) {
    case "enter-neighborhood":
    case "city":
      return true;
    default:
      return false;
  }
}

/* ------------------------------------------------------------------ restoring */

export type PopStateInfo = {
  /** The slug the browser landed on. */
  slug: string;
  /** The offset recorded for that entry, or null if this session never saw it. */
  scrollY: number | null;
  /** True when the browser moved us (Back/Forward). Always true from `attachPopState`. */
  restoring: boolean;
  /**
   * Whether App should leave the scroll alone. True when an offset was restored for it; false for
   * a fresh entry, where starting at the top is correct.
   */
  keepScroll: boolean;
};

export type PopStateHandler = (info: PopStateInfo) => void;

/**
 * Subscribe to Back/Forward. Reports the target slug and whether the scroll was already restored.
 *
 * Listens to `popstate` (which fires for Back/Forward and for a manually edited hash alike),
 * ignores a hash that resolves to the slug already dispatched to, and clears the restoring flag
 * before the handler returns so the reducer's own `syncHash` sees a settled world.
 */
export function attachPopState(handler: PopStateHandler, options: { win?: Window } = {}): () => void {
  const win = options.win ?? (typeof window === "undefined" ? null : window);
  if (!win) return () => undefined;

  let lastSlug: string | null = null;

  const onPop = () => {
    const slug = readSlugFromHash(win.location.hash);
    if (slug === lastSlug) return;
    lastSlug = slug;
    const scrollY = rememberedScroll(slug);
    restoring = true;
    try {
      const keepScroll = scrollY !== null && restoreScrollTo(scrollY);
      handler({ slug, scrollY, restoring: true, keepScroll });
    } finally {
      restoring = false;
    }
  };

  win.addEventListener("popstate", onPop);
  return () => win.removeEventListener("popstate", onPop);
}

/**
 * Whether this module is currently restoring. App can read it before resetting scroll, so a
 * popstate restoration never triggers a scroll-to-top.
 */
export function isRestoring(): boolean {
  return restoring;
}

/* ------------------------------------------------------------------ boot */

/**
 * Reconcile the hash at boot, before the first render paints. A directly opened `#/venice` must
 * not push a duplicate entry, and a hash in a non-canonical spelling should be replaced in place.
 * Returns the slug the app should start in.
 */
export function reconcileInitialHash(): { slug: string; replaced: boolean } {
  if (typeof window === "undefined") return { slug: "", replaced: false };
  const hash = window.location.hash;
  const slug = readSlugFromHash(hash);
  const canonical = hashForSlug(slug);
  if (!hash) {
    // No hash at all: the county is the front door, and it should not clutter the Back stack.
    window.history.replaceState(window.history.state, "", canonical);
    return { slug, replaced: true };
  }
  if (hash !== canonical) {
    window.history.replaceState(window.history.state, "", canonical);
    return { slug, replaced: true };
  }
  return { slug, replaced: false };
}
