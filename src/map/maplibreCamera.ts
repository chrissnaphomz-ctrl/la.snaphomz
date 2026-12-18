/**
 * The MapLibre side of the camera adapter.
 *
 * ## One writer
 *
 * Exactly one thing may move this map at a time. `MapLibreCamera` is that thing while it is
 * flying; when it is not flying it touches nothing, and App's own story loop owns the camera.
 * The two never run together because:
 *
 *  - every public entry point (`flyTo`, `fitBounds`, `apply`, `cancel`) first calls `halt()`,
 *    which cancels the outstanding frame and settles the outstanding promise with `false`;
 *  - a flight installs capture-phase listeners on the canvas for `pointerdown`, `wheel` and
 *    `touchstart`, so the first sign of a hand on the map stops the flight *before* MapLibre's
 *    own gesture handlers run. That ordering matters: `jumpTo` calls `map.stop()` internally,
 *    which resets MapLibre's gesture handlers, so a flight that kept jumping through a drag
 *    would eat the drag and turn its release into a click.
 *
 * ## The generation counter
 *
 * Every flight carries the `generation` it was started under. `latestGeneration` is the newest
 * generation this adapter has been told about, and each frame compares the two: a flight whose
 * generation has been superseded stops without writing another frame and resolves `false`. A
 * second flight started inside the *same* generation (fly, then fit) is caught by `seq`, a plain
 * monotonic counter, because the generation alone cannot tell those apart.
 *
 * ## Padding
 *
 * A panel over the map should not hide what the camera is looking at. Padding is not written to
 * the map's own transform (that would shift App's story camera too); it is converted into a
 * centre offset for the duration of the flight, using the transform's own projection at the
 * *target* pose so the maths is exact rather than approximate. `read()` therefore reports the
 * live centre, which differs from the requested pose by that offset — capture checkpoints with
 * `read()`, not with the pose you asked for.
 *
 * ## Reduced motion
 *
 * With `prefers-reduced-motion: reduce` nothing is animated: poses are applied in one jump and
 * the promise resolves `true` immediately.
 */

import { LngLat, Point } from "maplibre-gl";
import type maplibregl from "maplibre-gl";
import type { CameraPose, Mode } from "../interaction/types";
import { lerp, lerpAngle, prefersReducedMotion, smoothstep, type CameraAdapter } from "./camera";
import { mapAlive } from "./MapScene";

export type Padding = { top: number; bottom: number; left: number; right: number };

const NO_PADDING: Padding = { top: 0, bottom: 0, left: 0, right: 0 };

/** How far a padded centre may be pushed from the middle of the viewport, as a fraction of it. */
const MAX_OFFSET_X = 0.4;
const MAX_OFFSET_Y = 0.35;
/** A padded centre further than this from the requested one is treated as a projection failure. */
const MAX_OFFSET_DEGREES = 5;

/** Default flight lengths, from CAMERA.md. App may pass its own; these are the fallbacks. */
export const FLIGHT_MS = {
  city: 1500,
  chapter: 800,
  focus: 900,
  back: 500,
  fit: 1500,
} as const;

function hasPadding(padding: Padding | undefined): padding is Padding {
  return Boolean(padding && (padding.top || padding.bottom || padding.left || padding.right));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The map centre that puts `pose.center` in the middle of the *unpadded* part of the viewport.
 *
 * With the map centred on C, C sits at (w/2, h/2). To move C to (w/2 + dx, h/2 + dy) the centre
 * must become the location that appears at (w/2 - dx, h/2 - dy) in that frame. The projection is
 * taken at the target pose's zoom, pitch and bearing, so the answer is exact for where the
 * camera is going rather than where it happens to be.
 */
function paddedCentre(map: maplibregl.Map, pose: CameraPose, padding: Padding): [number, number] {
  const dx = (padding.left - padding.right) / 2;
  const dy = (padding.top - padding.bottom) / 2;
  if (dx === 0 && dy === 0) return pose.center;
  try {
    const tr = map.transform.clone();
    tr.setZoom(pose.zoom);
    tr.setPitch(pose.pitch);
    tr.setBearing(pose.bearing);
    tr.setCenter(LngLat.convert(pose.center));
    const w = tr.width;
    const h = tr.height;
    const px = w / 2 - clamp(dx, -w * MAX_OFFSET_X, w * MAX_OFFSET_X);
    const py = h / 2 - clamp(dy, -h * MAX_OFFSET_Y, h * MAX_OFFSET_Y);
    const at = tr.screenPointToLocation(new Point(px, py));
    if (!Number.isFinite(at.lng) || !Number.isFinite(at.lat)) return pose.center;
    if (Math.abs(at.lng - pose.center[0]) > MAX_OFFSET_DEGREES) return pose.center;
    if (Math.abs(at.lat - pose.center[1]) > MAX_OFFSET_DEGREES) return pose.center;
    return [at.lng, at.lat];
  } catch {
    // A transform mid-teardown can throw; an unpadded flight is still a flight.
    return pose.center;
  }
}

type Flight = {
  seq: number;
  generation: number;
  frame: number;
  settle: ((arrived: boolean) => void) | null;
  detach: (() => void) | null;
};

export class MapLibreCamera implements CameraAdapter {
  readonly renderer = "maplibre" as const;

  private readonly map: maplibregl.Map;
  /** The newest generation this adapter knows about; a flight with an older one is inert. */
  private latestGeneration = Number.NEGATIVE_INFINITY;
  /** Monotonic, so two flights in one generation still supersede each other. */
  private seq = 0;
  private flight: Flight | null = null;

  constructor(map: maplibregl.Map) {
    this.map = map;
  }

  /* ------------------------------------------------------------------ reading */

  read(): CameraPose | null {
    const map = this.map;
    if (!mapAlive(map)) return null;
    try {
      const centre = map.getCenter();
      return {
        center: [centre.lng, centre.lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        elevation: map.transform.elevation,
      };
    } catch {
      return null;
    }
  }

  /* ------------------------------------------------------------------ writing */

  apply(pose: CameraPose): void {
    this.halt(false);
    if (!mapAlive(this.map)) return;
    try {
      this.map.jumpTo(this.options(pose, pose.center));
    } catch {
      /* a map being removed mid-call: nothing to apply to */
    }
  }

  flyTo(
    pose: CameraPose,
    options: { ms: number; generation: number; padding?: { top: number; bottom: number; left: number; right: number } },
  ): Promise<boolean> {
    this.halt(false);
    if (!mapAlive(this.map)) return Promise.resolve(false);
    const from = this.read();
    if (!from) return Promise.resolve(false);

    if (options.generation > this.latestGeneration) this.latestGeneration = options.generation;
    const to: CameraPose = { ...pose, elevation: pose.elevation ?? from.elevation ?? 0 };
    const centre = hasPadding(options.padding) ? paddedCentre(this.map, to, options.padding) : to.center;
    const duration = Math.max(0, options.ms);

    if (duration === 0 || prefersReducedMotion()) {
      // Reduced motion: the destination, in one frame, with no drift and no easing.
      try {
        this.map.jumpTo(this.options(to, centre));
      } catch {
        return Promise.resolve(false);
      }
      return Promise.resolve(true);
    }

    const seq = ++this.seq;
    const generation = options.generation;
    const start = performance.now();
    const fromElevation = from.elevation ?? 0;
    const toElevation = to.elevation ?? 0;

    return new Promise<boolean>((resolve) => {
      const flight: Flight = { seq, generation, frame: 0, settle: resolve, detach: null };
      this.flight = flight;

      const step = (now: number) => {
        flight.frame = 0;
        if (this.flight !== flight || seq !== this.seq || generation !== this.latestGeneration || !mapAlive(this.map)) {
          this.halt(false);
          return;
        }
        const t = clamp((now - start) / duration, 0, 1);
        const e = smoothstep(t);
        try {
          this.map.jumpTo({
            center: [lerp(from.center[0], centre[0], e), lerp(from.center[1], centre[1], e)],
            zoom: lerp(from.zoom, to.zoom, e),
            pitch: lerp(from.pitch, to.pitch, e),
            // Shortest way round, so a bearing of 350 to 10 turns 20 degrees, not 340.
            bearing: lerpAngle(from.bearing, to.bearing, e),
            elevation: lerp(fromElevation, toElevation, e),
          });
        } catch {
          this.halt(false);
          return;
        }
        if (t >= 1) {
          this.halt(true);
          return;
        }
        flight.frame = requestAnimationFrame(step);
      };

      // A hand on the map ends the flight without resetting MapLibre's gesture handlers, so the
      // drag that interrupted it still pans.
      const canvas = this.map.getCanvas();
      const interrupt = () => this.halt(false);
      canvas.addEventListener("pointerdown", interrupt, { capture: true, passive: true });
      canvas.addEventListener("wheel", interrupt, { capture: true, passive: true });
      canvas.addEventListener("touchstart", interrupt, { capture: true, passive: true });
      flight.detach = () => {
        canvas.removeEventListener("pointerdown", interrupt, true);
        canvas.removeEventListener("wheel", interrupt, true);
        canvas.removeEventListener("touchstart", interrupt, true);
      };

      flight.frame = requestAnimationFrame(step);
    });
  }

  fitBounds(
    bounds: [[number, number], [number, number]],
    options: { generation: number; padding?: { top: number; bottom: number; left: number; right: number }; maxZoom?: number; ms?: number },
  ): Promise<boolean> {
    this.halt(false);
    if (!mapAlive(this.map)) return Promise.resolve(false);
    if (options.generation > this.latestGeneration) this.latestGeneration = options.generation;
    const padding = options.padding ?? NO_PADDING;
    const pose = this.fitPose(bounds, padding, options.maxZoom);
    if (!pose) return Promise.resolve(false);
    return this.flyTo(pose, { ms: options.ms ?? FLIGHT_MS.fit, generation: options.generation, padding });
  }

  cancel(): void {
    this.halt(false);
    if (!mapAlive(this.map)) return;
    try {
      // Stops MapLibre's own eases too, in case anything else started one.
      this.map.stop();
    } catch {
      /* already gone */
    }
  }

  resize(): void {
    if (!mapAlive(this.map)) return;
    try {
      this.map.resize();
    } catch {
      /* already gone */
    }
  }

  /**
   * Tell the adapter that ownership has moved on. App calls this (or `cancel()`) whenever it
   * bumps the reducer's generation, so a flight started under the old generation stops at its
   * next frame instead of finishing into a view the reader has already left.
   */
  noteGeneration(generation: number): void {
    if (generation > this.latestGeneration) this.latestGeneration = generation;
  }

  /** True while a flight is running; useful for a "camera busy" readout and for tests. */
  get flying(): boolean {
    return this.flight !== null;
  }

  /* ------------------------------------------------------------------ internals */

  private options(pose: CameraPose, centre: [number, number]): maplibregl.JumpToOptions {
    return {
      center: centre,
      zoom: pose.zoom,
      pitch: pose.pitch,
      bearing: pose.bearing,
      elevation: pose.elevation ?? 0,
    };
  }

  /**
   * Stop the running flight. `arrived` is what its promise resolves with: `true` only when the
   * camera actually got there.
   */
  private halt(arrived: boolean): void {
    const flight = this.flight;
    if (!flight) return;
    this.flight = null;
    if (flight.frame) cancelAnimationFrame(flight.frame);
    flight.frame = 0;
    flight.detach?.();
    flight.detach = null;
    const settle = flight.settle;
    flight.settle = null;
    settle?.(arrived);
  }

  /**
   * The pose that frames `bounds` inside the padded viewport at the map's current pitch and
   * bearing.
   *
   * `cameraForBounds` gives a pitch-agnostic answer, which over-zooms once the map is tilted (the
   * top of a pitched view shows less ground than the middle). So it is used only as the starting
   * upper bound, and the zoom is then bisected against the transform's own projection until all
   * four corners of the box sit inside the padded rectangle. That is the same maths MapLibre uses,
   * generalised for pitch, and it needs no height guesswork.
   */
  private fitPose(bounds: [[number, number], [number, number]], padding: Padding, maxZoom?: number): CameraPose | null {
    const map = this.map;
    const west = Math.min(bounds[0][0], bounds[1][0]);
    const east = Math.max(bounds[0][0], bounds[1][0]);
    const south = Math.min(bounds[0][1], bounds[1][1]);
    const north = Math.max(bounds[0][1], bounds[1][1]);
    if (![west, east, south, north].every(Number.isFinite) || west === east || south === north) return null;

    const centre: [number, number] = [(west + east) / 2, (south + north) / 2];
    const corners = [
      LngLat.convert([west, south]),
      LngLat.convert([west, north]),
      LngLat.convert([east, south]),
      LngLat.convert([east, north]),
    ];

    let hint: number | undefined;
    try {
      hint = map.cameraForBounds(bounds, { padding, bearing: map.getBearing(), maxZoom })?.zoom;
    } catch {
      hint = undefined;
    }

    try {
      const tr = map.transform.clone();
      const w = tr.width;
      const h = tr.height;
      const availW = Math.max(16, w - padding.left - padding.right);
      const availH = Math.max(16, h - padding.top - padding.bottom);
      const ceiling = Math.min(maxZoom ?? tr.maxZoom, tr.maxZoom);
      const floor = tr.minZoom;

      const fits = (zoom: number): boolean => {
        tr.setZoom(zoom);
        tr.setCenter(LngLat.convert(centre));
        for (const corner of corners) {
          const p = tr.locationToScreenPoint(corner);
          if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
          if (Math.abs(p.x - w / 2) > availW / 2 - 2) return false;
          if (Math.abs(p.y - h / 2) > availH / 2 - 2) return false;
        }
        return true;
      };

      if (!fits(floor)) return null;
      let lo = floor;
      let hi = clamp(hint == null || !Number.isFinite(hint) ? ceiling : hint + 1, floor, ceiling);
      if (!fits(hi)) {
        // The hint was too generous (pitch, or a rotated box); bisect down to the real answer.
        for (let i = 0; i < 24; i += 1) {
          const mid = (lo + hi) / 2;
          if (fits(mid)) lo = mid;
          else hi = mid;
        }
      } else {
        lo = hi;
      }

      const zoom = clamp(lo, floor, ceiling);
      // The unpadded pose: `flyTo` converts the padding into a centre offset itself, so applying
      // it here as well would shift the box twice.
      return { center: centre, zoom, pitch: map.getPitch(), bearing: map.getBearing(), elevation: map.transform.elevation };
    } catch {
      return null;
    }
  }
}

/* ------------------------------------------------------------------ interaction policy */

// Leave pan, zoom and rotation handlers intact through mode changes.
export function setInteractiveForMode(map: maplibregl.Map, mode: Mode): void {
  if (!mapAlive(map)) return;
  const cooperative = (mode === "guided" || mode === "city") && window.matchMedia("(pointer:fine)").matches;
  if (map.cooperativeGestures.isEnabled() === cooperative) return;
  if (cooperative) map.cooperativeGestures.enable();
  else map.cooperativeGestures.disable();
}
