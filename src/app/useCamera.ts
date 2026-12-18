import { useCallback, useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import { flightMs, prefersReducedMotion, type CameraAdapter } from "../map/camera";
import { mapAlive } from "../map/MapScene";
import type { CameraPose } from "../interaction/types";

/**
 * The one object that may move the camera.
 *
 * Two renderers exist (MapLibre and Google 3D) but only one camera: this hook owns the adapter,
 * the generation counter and the "is a flight in progress" flag, and exposes a tiny surface to
 * the rest of the app. Any component that wants the camera to move asks this hook; nothing else
 * calls map.jumpTo/easeTo directly. That is what makes "select Venice then immediately drag"
 * stop the old flight instead of fighting it.
 *
 * The generation counter also makes stale async work inert: a flight started under generation N
 * checks the current generation before each frame, so a superseded flight stops without a snap.
 */
export function useCamera(map: maplibregl.Map | null) {
  const generation = useRef(0);
  const adapter = useRef<CameraAdapter | null>(null);
  const moving = useRef(false);
  const queued = useRef<{ pose: CameraPose; ms: number } | null>(null);

  /** Bump the generation: every in-flight async completion from before this call is stale. */
  const bump = useCallback((): number => {
    generation.current += 1;
    return generation.current;
  }, []);

  const current = useCallback((): number => generation.current, []);

  const read = useCallback((): CameraPose | null => {
    if (!map || !mapAlive(map)) return null;
    const centre = map.getCenter();
    return {
      center: [centre.lng, centre.lat],
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      elevation: map.transform.elevation,
    };
  }, [map]);

  /**
   * Fly the MapLibre camera to a pose with panel-aware padding. Returns a promise that resolves
   * true on arrival and false when superseded; callers use that to chain follow-up work safely.
   */
  const flyTo = useCallback(
    async (pose: CameraPose, options: { ms?: number; padding?: { top: number; bottom: number; left: number; right: number } } = {}): Promise<boolean> => {
      if (!map || !mapAlive(map)) return false;
      const from = read();
      const started = bump();
      if (!from) return false;
      // Reduced motion: place the camera and be done. No easing, no animation frames.
      if (prefersReducedMotion()) {
        applyImmediately(map, pose, options.padding);
        return true;
      }
      const ms = options.ms ?? flightMs(from, pose, 900);
      return new Promise<boolean>((resolve) => {
        moving.current = true;
        const start = performance.now();
        const tick = (now: number) => {
          if (generation.current !== started || !mapAlive(map)) {
            moving.current = false;
            resolve(false);
            return;
          }
          const t = Math.min(1, (now - start) / ms);
          // Ease in and out; a linear flight looks mechanical over a long hop.
          const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          const bearing = from.bearing + shortest(from.bearing, pose.bearing) * e;
          const centre: [number, number] = [from.center[0] + (pose.center[0] - from.center[0]) * e, from.center[1] + (pose.center[1] - from.center[1]) * e];
          const offset = paddingOffset(options.padding);
          // Offset the target in screen space at the destination zoom. Unprojecting
          // against the prior frame here accumulates drift throughout a flight.
          map.easeTo({
            duration:0,animate:false,
            offset:[-offset.x*e,-offset.y*e],
            center: centre,
            zoom: from.zoom + (pose.zoom - from.zoom) * e,
            pitch: from.pitch + (pose.pitch - from.pitch) * e,
            bearing,
            elevation: (from.elevation ?? 0) + ((pose.elevation ?? 0) - (from.elevation ?? 0)) * e,
          });
          if (t >= 1) {
            moving.current = false;
            resolve(true);
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    },
    [map, read, bump],
  );

  const apply = useCallback(
    (pose: CameraPose, padding?: { top: number; bottom: number; left: number; right: number }) => {
      if (!map || !mapAlive(map)) return;
      bump();
      applyImmediately(map, pose, padding);
    },
    [map, bump],
  );

  /** Stop everything and keep the camera where it is. Used on any manual gesture. */
  const cancel = useCallback(() => {
    if (!map || !mapAlive(map)) return;
    bump();
    queued.current = null;
    moving.current = false;
    // Invalidate our animation only. Map.stop also resets the active pan handler.
  }, [map, bump]);

  /** Frame a box, honouring the padding a panel needs. */
  const fitBounds = useCallback(
    (bounds: [[number, number], [number, number]], options: { padding?: { top: number; bottom: number; left: number; right: number }; maxZoom?: number; ms?: number } = {}): Promise<boolean> => {
      if (!map || !mapAlive(map)) return Promise.resolve(false);
      const box = map.cameraForBounds(bounds, { padding: options.padding ?? { top: 0, bottom: 0, left: 0, right: 0 }, maxZoom: options.maxZoom ?? 16 });
      if (!box || !box.center) return Promise.resolve(false);
      const centre = maplibregl.LngLat.convert(box.center);
      const pose: CameraPose = { center: [centre.lng, centre.lat], zoom: box.zoom ?? map.getZoom(), pitch: 0, bearing: 0, elevation: 0 };
      if (prefersReducedMotion()) {
        apply(pose);
        return Promise.resolve(true);
      }
      return flyTo(pose, { ms: options.ms ?? 900 });
    },
    [map, flyTo, apply],
  );

  // Keep one adapter alive for the current map so callers that want the generic interface can use it.
  useEffect(() => {
    if (!map || !mapAlive(map)) {
      adapter.current = null;
      return;
    }
    adapter.current = {
      renderer: "maplibre",
      read,
      apply: (pose) => apply(pose),
      flyTo: (pose, options) => flyTo(pose, { ms: options.ms, padding: options.padding }),
      cancel,
      fitBounds: (bounds, options) => fitBounds(bounds, options),
      resize: () => {
        if (mapAlive(map)) map.resize();
      },
    };
  }, [map, read, apply, flyTo, cancel, fitBounds]);

  return { read, flyTo, apply, cancel, fitBounds, bump, current, adapter, moving };
}

function shortest(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

/** Panel padding becomes a screen-space offset of the map's look-at point. */
function paddingOffset(padding?: { top: number; bottom: number; left: number; right: number }): { x: number; y: number } {
  if (!padding) return { x: 0, y: 0 };
  return { x: (padding.right - padding.left) / 2, y: (padding.bottom - padding.top) / 2 };
}

function applyImmediately(map: maplibregl.Map, pose: CameraPose, padding?: { top: number; bottom: number; left: number; right: number }): void {
  const offset = paddingOffset(padding);
  if(!offset.x&&!offset.y)map.jumpTo({...pose,elevation:pose.elevation??0});
  else map.easeTo({...pose,animate:false,duration:0,offset:[-offset.x,-offset.y]});
}
