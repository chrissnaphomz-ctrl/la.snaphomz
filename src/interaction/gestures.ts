/**
 * Who gets the gesture: the map, the story, or neither.
 *
 * The rule from CAMERA.md, in one place:
 *
 *  - guided: the wheel and a single finger belong to the page, so the story advances. A desktop
 *    drag past a small threshold, a pinch, or ctrl/meta + wheel is a deliberate grab: the story
 *    freezes, a checkpoint is kept, and the camera is the reader's.
 *  - every other mode: the map owns the wheel, the drag and the pinch; nothing advances a chapter.
 *  - a pointer that starts inside a panel is the panel's. Scrolling a property sheet must never
 *    pan the map underneath it.
 *  - a press that never travels past the threshold is a click, not a drag, and is left alone so
 *    MapLibre's own `click` still fires on the dot under the pointer.
 *
 * `classifyGesture` is pure: it takes what happened and the mode, and answers. `attachGesturePolicy`
 * is the thin, leak-free wiring that turns real events into those answers and calls `onGrab` once
 * per gesture.
 *
 * MapLibre's own cooperative-gesture handler already blocks a plain wheel and a one-finger touch
 * pan while it is enabled (see `setInteractiveForMode` in map/maplibreCamera.ts), so this module
 * does not have to preventDefault anything to keep the page scrolling. It only decides when to
 * hand the camera over.
 */

import type maplibregl from "maplibre-gl";
import type { CameraPose, Mode } from "../interaction/types";
import { mapAlive } from "../map/MapScene";

/** How far a press must travel before it counts as a drag rather than a click. */
export const DRAG_THRESHOLD = 6;

/** Modes in which the story, not the reader, drives the camera until a deliberate grab. */
const STORY_MODES: Mode[] = ["guided", "city"];

/**
 * Elements that own their own pointer input. A press that starts inside one of these is never a
 * map gesture, however far it travels.
 */
export const PANEL_SELECTORS = [
  ".prop-panel",
  ".prop-pin",
  ".disc-root",
  ".disc-cmp",
  ".disc-tray",
  ".nav-panel",
  ".ask-panel",
  ".mc",
  ".loc",
  ".maplibregl-ctrl",
  "[role='dialog']",
  "[role='menu']",
] as const;

/** True when the event started inside a panel, a control or a popup rather than on the bare map. */
export function pointerOnSomethingInteractive(target: EventTarget | null, extra: readonly string[] = []): boolean {
  if (!(target instanceof Element)) return false;
  for (const selector of [...PANEL_SELECTORS, ...extra]) {
    try {
      if (target.closest(selector)) return true;
    } catch {
      // A malformed extra selector must not break the map.
    }
  }
  return false;
}

/* ------------------------------------------------------------------ the classifier */

export type GestureInput =
  | { kind: "wheel"; mode: Mode; ctrlKey: boolean; metaKey: boolean; deltaX: number; deltaY: number; coarse: boolean }
  | { kind: "drag"; mode: Mode; pointerType: "mouse" | "touch" | "pen"; distance: number; coarse: boolean }
  | { kind: "touch"; mode: Mode; touches: number; coarse: boolean }
  | { kind: "cancel"; mode: Mode };

export type GestureVerdict = {
  /** Hand the camera to the reader: freeze the story and keep a checkpoint. */
  grab: boolean;
  /** Let MapLibre act on this event (zoom, pan, rotate). */
  map: boolean;
  /** Let the page scroll, which advances the story. */
  story: boolean;
  /** A short reason, for tests and for a debug readout. */
  reason: string;
};

const NONE: GestureVerdict = { grab: false, map: false, story: false, reason: "ignored" };

/**
 * Decide what a gesture means in the current mode. Pure: same input, same answer, no DOM.
 */
export function classifyGesture(input: GestureInput): GestureVerdict {
  const story = STORY_MODES.includes(input.mode);

  switch (input.kind) {
    case "cancel":
      return { ...NONE, reason: "cancelled" };

    case "wheel": {
      // A trackpad pinch arrives as ctrl + wheel; ctrl/meta + wheel is the documented way in on a
      // desktop, and both are unambiguous intent.
      if (input.ctrlKey || input.metaKey) {
        return { grab: true, map: true, story: false, reason: "ctrl-wheel" };
      }
      if (Math.abs(input.deltaX) > Math.abs(input.deltaY) * 2 && Math.abs(input.deltaX) > 4) {
        // A horizontal-only wheel is a trackpad swipe, not a zoom.
        return story ? { grab: false, map: false, story: true, reason: "wheel-horizontal" } : { grab: true, map: false, story: false, reason: "wheel-horizontal" };
      }
      if (story) {
        // Guided: the page scrolls, the chapter advances, the map stays put.
        return { grab: false, map: false, story: true, reason: "wheel-story" };
      }
      return { grab: true, map: true, story: false, reason: "wheel-zoom" };
    }

    case "drag": {
      if (input.distance < DRAG_THRESHOLD) {
        // Still a click: let MapLibre fire `click` on whatever is under the pointer.
        return { ...NONE, reason: "below-threshold" };
      }
      if (story && input.pointerType !== "mouse") {
        // Guided on touch: one finger is the story's. A pinch is handled as `touch`.
        return { grab: false, map: false, story: true, reason: "touch-story" };
      }
      return { grab: true, map: true, story: false, reason: story ? "drag-grab" : "drag-pan" };
    }

    case "touch": {
      if (input.touches >= 2) {
        // A pinch always grabs, in every mode.
        return { grab: true, map: true, story: false, reason: "pinch" };
      }
      if (story) return { grab: false, map: false, story: true, reason: "touch-story" };
      return { grab: true, map: true, story: false, reason: "touch-pan" };
    }

    default:
      return NONE;
  }
}

/* ------------------------------------------------------------------ the controller */

export type GesturePolicyOptions = {
  /** The mode right now. Read on every event, never captured. */
  getMode: () => Mode;
  /** Called once per gesture, with the pose the camera was at when the hand landed. */
  onGrab: (pose: CameraPose | null) => void;
  /** Called when a wheel lands inside a panel, so the app can close a popover first. */
  onOpenPanelScroll?: () => void;
  /** Read the live pose; defaults to the map's own transform. */
  readPose?: () => CameraPose | null;
  /** Extra selectors that count as interactive, on top of PANEL_SELECTORS. */
  interactive?: readonly string[];
  /** Coarse pointer (a phone or a tablet). Defaults to a media query. */
  coarse?: () => boolean;
  threshold?: number;
};

function readMapPose(map: maplibregl.Map): CameraPose | null {
  if (!mapAlive(map)) return null;
  try {
    const centre = map.getCenter();
    return { center: [centre.lng, centre.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.transform.elevation };
  } catch {
    return null;
  }
}

function defaultCoarse(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(max-width: 900px)").matches;
}

/**
 * Wire the classifier to a MapLibre map. Returns a disposer that removes every listener it added
 * and resets every flag it set; call it on unmount and on every map swap.
 *
 * The listeners are capture-phase on the canvas, so they see a pointer before MapLibre's own
 * handlers do. That ordering is what lets a grab cancel a flight *before* the flight's next
 * `jumpTo` resets MapLibre's gesture state.
 */
export function attachGesturePolicy(map: maplibregl.Map, options: GesturePolicyOptions): () => void {
  const threshold = options.threshold ?? DRAG_THRESHOLD;
  const coarse = options.coarse ?? defaultCoarse;
  const readPose = options.readPose ?? (() => readMapPose(map));

  const canvas = map.getCanvas();
  const container = map.getCanvasContainer();

  /** Pointers currently down on the map. Two means a pinch. */
  const pointers = new Set<number>();
  /** The press being measured, if any. */
  let press: { id: number; x: number; y: number; type: "mouse" | "touch" | "pen" } | null = null;
  /**
   * One handover per gesture. A pointer gesture ends at pointerup/cancel; a wheel is a burst that
   * ends when the events stop. Without the burst timer the latch would stay set after the first
   * wheel — no pointerup ever arrives for a wheel — and every later gesture would go unreported.
   */
  let grabbed = false;
  let burstTimer = 0;
  let disposed = false;

  const grab = (reason: string) => {
    if (grabbed || disposed) return;
    grabbed = true;
    if (reason) options.onGrab(readPose());
  };

  /** End the current gesture, so the next one reports its own handover. */
  const settle = () => {
    grabbed = false;
    window.clearTimeout(burstTimer);
    burstTimer = 0;
  };

  const settleSoon = () => {
    window.clearTimeout(burstTimer);
    burstTimer = window.setTimeout(settle, 180);
  };

  const reset = () => {
    press = null;
    pointers.clear();
    settle();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (disposed) return;
    if (pointerOnSomethingInteractive(event.target, options.interactive)) {
      // A hand on a panel is the panel's; nothing here should move the map.
      press = null;
      return;
    }
    pointers.add(event.pointerId);
    if (pointers.size >= 2) {
      const verdict = classifyGesture({ kind: "touch", mode: options.getMode(), touches: pointers.size, coarse: coarse() });
      if (verdict.grab) grab(verdict.reason);
      press = null;
      return;
    }
    const type = event.pointerType === "touch" || event.pointerType === "pen" ? event.pointerType : "mouse";
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, type };
  };

  const onPointerMove = (event: PointerEvent) => {
    if (disposed || !press || press.id !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (distance < threshold) return;
    if (pointers.size >= 2) return;
    const verdict = classifyGesture({ kind: "drag", mode: options.getMode(), pointerType: press.type, distance, coarse: coarse() });
    if (verdict.grab) grab(verdict.reason);
  };

  const onPointerUp = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (press && press.id === event.pointerId) press = null;
    if (pointers.size === 0) settle();
  };

  const onPointerCancel = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    reset();
  };

  const onWheel = (event: WheelEvent) => {
    if (disposed) return;
    if (pointerOnSomethingInteractive(event.target, options.interactive)) {
      options.onOpenPanelScroll?.();
      return;
    }
    const verdict = classifyGesture({
      kind: "wheel",
      mode: options.getMode(),
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      coarse: coarse(),
    });
    if (verdict.grab) grab(verdict.reason);
    // A wheel has no pointerup; end the burst once the events stop so the next scroll reports again.
    settleSoon();
    // Never preventDefault here: in guided mode the page must scroll, and in free mode MapLibre's
    // own scrollZoom handler does the preventing once it has decided to zoom.
  };

  const onTouchStart = (event: TouchEvent) => {
    if (disposed) return;
    // `touches` is always present on a real touchstart; a synthetic event may omit it.
    const count = event.touches?.length ?? 0;
    if (count >= 2) {
      const verdict = classifyGesture({ kind: "touch", mode: options.getMode(), touches: count, coarse: coarse() });
      if (verdict.grab) grab(verdict.reason);
      // A pinch ends at touchend, which may not reach the canvas; settle on a short timer too.
      settleSoon();
    }
  };

  const onTouchCancel = () => reset();
  const onBlur = () => reset();

  canvas.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
  canvas.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });
  canvas.addEventListener("pointerup", onPointerUp, { capture: true, passive: true });
  canvas.addEventListener("pointercancel", onPointerCancel, { capture: true, passive: true });
  canvas.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
  canvas.addEventListener("touchcancel", onTouchCancel, { capture: true, passive: true });
  container.addEventListener("wheel", onWheel, { capture: true, passive: true });
  window.addEventListener("blur", onBlur);

  return () => {
    disposed = true;
    reset();
    // `reset` clears the burst timer, so no callback can fire after this point.
    canvas.removeEventListener("pointerdown", onPointerDown, true);
    canvas.removeEventListener("pointermove", onPointerMove, true);
    canvas.removeEventListener("pointerup", onPointerUp, true);
    canvas.removeEventListener("pointercancel", onPointerCancel, true);
    canvas.removeEventListener("touchstart", onTouchStart, true);
    canvas.removeEventListener("touchcancel", onTouchCancel, true);
    container.removeEventListener("wheel", onWheel, true);
    window.removeEventListener("blur", onBlur);
  };
}

/* ------------------------------------------------------------------ keyboard */

export type KeyboardCameraHandlers = {
  onZoom?: (direction: 1 | -1) => void;
  /** Degrees, positive is clockwise. */
  onRotate?: (degrees: number) => void;
  /** Degrees, positive tilts toward the horizon. */
  onPitch?: (degrees: number) => void;
  onNorthUp?: () => void;
  onRecenter?: () => void;
};

export type KeyboardCameraOptions = {
  /**
   * Also take PageUp/PageDown for zoom. Off by default: App already uses them to step chapters,
   * and two handlers on one key fight.
   */
  pageKeys?: boolean;
  /** Only act while the target (or something inside it) has focus. Default false. */
  requireFocus?: boolean;
  /** Step sizes, in degrees. Zoom is a direction: App picks the zoom delta it likes. */
  rotateStep?: number;
  pitchStep?: number;
};

/**
 * Camera keys for a map surface. Returns a disposer.
 *
 * Deliberately narrow: it never claims Escape, the arrow keys or PageUp/PageDown unless asked,
 * because App owns those for the story. It also ignores keys typed into a field, keys already
 * handled (`defaultPrevented`), and any key pressed with a modifier other than Shift.
 *
 * The target is made focusable (`tabindex="0"`) so the keys have somewhere to land, and the
 * attribute is removed again on dispose if this function added it.
 */
export function attachKeyboardCamera(target: HTMLElement, handlers: KeyboardCameraHandlers, options: KeyboardCameraOptions = {}): () => void {
  const rotateStep = options.rotateStep ?? 15;
  const pitchStep = options.pitchStep ?? 10;
  const addedTabIndex = !target.hasAttribute("tabindex");
  if (addedTabIndex) target.setAttribute("tabindex", "0");

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const element = event.target as HTMLElement | null;
    if (element && /^(INPUT|SELECT|TEXTAREA)$/.test(element.tagName)) return;
    if (element?.isContentEditable) return;
    if (options.requireFocus && !target.contains(element) && element !== target) return;

    let handled = true;
    switch (event.key) {
      case "+":
      case "=":
        handlers.onZoom?.(1);
        break;
      case "-":
      case "_":
        handlers.onZoom?.(-1);
        break;
      case "[":
        handlers.onRotate?.(-rotateStep);
        break;
      case "]":
        handlers.onRotate?.(rotateStep);
        break;
      case "0":
        handlers.onNorthUp?.();
        break;
      case "PageUp":
        if (!options.pageKeys) return;
        handlers.onZoom?.(1);
        break;
      case "PageDown":
        if (!options.pageKeys) return;
        handlers.onZoom?.(-1);
        break;
      case "ArrowUp":
        if (!event.shiftKey) return;
        handlers.onPitch?.(pitchStep);
        break;
      case "ArrowDown":
        if (!event.shiftKey) return;
        handlers.onPitch?.(-pitchStep);
        break;
      case "Home":
        handlers.onRecenter?.();
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
  };

  // On the target itself, so a focused child's bubble still reaches it.
  target.addEventListener("keydown", onKey);
  return () => {
    target.removeEventListener("keydown", onKey);
    if (addedTabIndex) target.removeAttribute("tabindex");
  };
}

/** Exported so App and the tests share one answer for "how far is a zoom step". */
export const KEYBOARD_ZOOM_STEP = 0.6;
