/**
 * Fly Around: an opt-in orbit around the selected home.
 *
 * One revolution takes about 25 seconds. The loop is a requestAnimationFrame that only exists while
 * the orbit is running, and it only turns the map's bearing, so the selected coordinates stay in the
 * middle of the frame while the city turns around them. Nothing starts on its own: `start()` is a
 * button. A drag, a wheel or a touch cancels it at once, and so does `cancel()` — the caller wires
 * that to its own gesture handling. Reduced motion means no orbit at all, reported as unavailable
 * rather than run silently.
 *
 * The map may be removed mid-orbit (a neighborhood change, a handoff to Google 3D); every frame checks
 * `mapAlive` and the loop ends quietly instead of throwing.
 */

import type maplibregl from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "../map/camera";
import { mapAlive } from "../map/MapScene";

/** One full revolution, in milliseconds. */
export const ORBIT_MS = 25_000;
/** The pitch an orbit is most readable at; a flat map is raised to it, a steeper one is left alone. */
const ORBIT_PITCH = 55;
/** How long the camera takes to settle onto the home before turning. */
const SETTLE_MS = 700;

export type Orbit = {
  /** True while the camera is circling. */
  active: boolean;
  /** Why the orbit cannot run here, or null when it can. */
  unavailable: string | null;
  /** Begin the orbit. Returns false when it could not start (no map, no home, reduced motion). */
  start: () => boolean;
  /** End the orbit and leave the camera where it is. */
  stop: () => void;
  /** End the orbit because the reader took the camera (drag, wheel, touch). Same as stop. */
  cancel: () => void;
};

export function useOrbit(map: maplibregl.Map | null, target: [number, number] | null): Orbit {
  const [active, setActive] = useState(false);
  const frame = useRef(0);
  const running = useRef(false);
  const targetRef = useRef(target);
  targetRef.current = target;

  const halt = useCallback(() => {
    running.current = false;
    if (frame.current) {
      cancelAnimationFrame(frame.current);
      window.clearTimeout(frame.current);
    }
    frame.current = 0;
    setActive(false);
  }, []);

  const stop = useCallback(() => halt(), [halt]);

  const start = useCallback((): boolean => {
    const home = targetRef.current;
    if (!map || !mapAlive(map) || !home) return false;
    if (prefersReducedMotion()) return false;
    if (running.current) return true;

    running.current = true;
    setActive(true);
    // Settle the home into the middle of the frame and raise a flat map to where an orbit reads.
    // The turn waits for that ease: a setBearing during it would cancel it and snap the camera.
    map.easeTo({
      center: home,
      pitch: Math.max(map.getPitch(), ORBIT_PITCH),
      duration: SETTLE_MS,
      essential: true,
    });

    const turn = () => {
      if (!running.current) return;
      if (!mapAlive(map)) {
        halt();
        return;
      }
      const from = map.getBearing();
      const began = performance.now();
      const step = (now: number) => {
        if (!running.current) return;
        if (!mapAlive(map)) {
          halt();
          return;
        }
        const progress = Math.min(1, (now - began) / ORBIT_MS);
        map.setBearing(from + progress * 360);
        if (progress >= 1) {
          halt();
          return;
        }
        frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    };
    // A timeout, not a frame, so a cancelled orbit clears it in halt().
    frame.current = window.setTimeout(turn, SETTLE_MS) as unknown as number;
    return true;
  }, [map, halt]);

  const cancel = useCallback(() => halt(), [halt]);

  // A hand on the map ends the orbit.
  //
  // A drag can't be detected through `dragstart` here. The orbit writes `setBearing` on every frame,
  // and MapLibre restarts its gesture recognisers whenever the camera moves under them, so a real
  // drag on the canvas never produces the `dragstart` this used to wait for — the map did not even
  // pan. `pointerdown` on the canvas is the first, unmediated sign that a hand has arrived, so the
  // orbit ends there. Clicks land on the canvas too, which is correct: taking the camera means the
  // orbit is over.
  useEffect(() => {
    if (!map || !active) return;
    const end = () => halt();
    map.on("wheel", end);
    map.on("touchstart", end);
    map.on("zoomstart", end);
    const canvas = map.getCanvas();
    canvas.addEventListener("pointerdown", end);
    canvas.addEventListener("mousedown", end);
    return () => {
      map.off("wheel", end);
      map.off("touchstart", end);
      map.off("zoomstart", end);
      canvas.removeEventListener("pointerdown", end);
      canvas.removeEventListener("mousedown", end);
    };
  }, [map, active, halt]);

  // The map can go away underneath a running orbit (a neighborhood change, a renderer handoff).
  useEffect(() => {
    if (!active) return;
    const check = window.setInterval(() => {
      if (!map || !mapAlive(map)) halt();
    }, 500);
    return () => window.clearInterval(check);
  }, [map, active, halt]);

  // Closing the home, or losing the map, ends the orbit rather than leaving it turning over nothing.
  const hasTarget = target !== null;
  useEffect(() => {
    if (!hasTarget) halt();
  }, [hasTarget, halt]);

  useEffect(() => () => halt(), [halt]);

  const unavailable = prefersReducedMotion()
    ? "Fly Around is off because this device asks for reduced motion."
    : !map
      ? "Fly Around needs the map to be ready."
      : null;

  return { active, unavailable, start, stop, cancel };
}
