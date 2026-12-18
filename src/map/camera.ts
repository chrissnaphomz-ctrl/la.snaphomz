import type { CameraPose } from "../interaction/types";

/**
 * The camera adapter contract. Exactly one object implements it at a time — the MapLibre story
 * map, or Google photoreal 3D — and App holds it so no feature talks to a renderer directly.
 * Every async completion carries the generation it started under; App bumps the generation on
 * each ownership change, so a stale flight that lands late is ignored instead of pulling the
 * camera back.
 */
export type CameraAdapter = {
  readonly renderer: "maplibre" | "google3d";
  /** Where the camera is right now, in the shared pose shape. */
  read(): CameraPose | null;
  /** Put the camera here at once, with no animation. */
  apply(pose: CameraPose): void;
  /** Fly to a pose. Resolves true when it arrived, false when it was cancelled or superseded. */
  flyTo(pose: CameraPose, options: { ms: number; generation: number; padding?: { top: number; bottom: number; left: number; right: number } }): Promise<boolean>;
  /** Stop whatever is moving the camera and leave it where it is. */
  cancel(): void;
  /** Frame a bounding box, honouring panel padding. Same cancellation semantics as flyTo. */
  fitBounds(bounds: [[number, number], [number, number]], options: { generation: number; padding?: { top: number; bottom: number; left: number; right: number }; maxZoom?: number; ms?: number }): Promise<boolean>;
  resize(): void;
};

/** Shortest signed angle from `from` to `to`, in degrees. Shared so flights never spin the wrong way. */
export function shortestAngle(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + shortestAngle(a, b) * t;
}

export function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** Distances decide the flight length: a hop next door is quicker than a jump across the county. */
export function flightMs(from: CameraPose, to: CameraPose, base: number): number {
  const dx = (to.center[0] - from.center[0]) * Math.cos((from.center[1] * Math.PI) / 180);
  const dy = to.center[1] - from.center[1];
  const degrees = Math.hypot(dx, dy);
  const zoomFactor = Math.abs(to.zoom - from.zoom);
  return Math.round(Math.min(base * 2.2, Math.max(base * 0.55, base * (0.55 + degrees * 1.6 + zoomFactor * 0.25))));
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
