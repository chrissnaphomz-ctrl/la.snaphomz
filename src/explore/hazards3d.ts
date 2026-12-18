/**
 * Hazard zones on Google's 3D mesh, for the story backdrop.
 *
 * The MapLibre story draws flood, fire, liquefaction, landslide and fault as fills on the satellite map.
 * Google's mesh cannot read MapLibre layers, so each zone is drawn with the same Polygon3D and
 * Polyline3D primitives the assessor-parcel code uses. Empty rings are skipped: Google throws
 * "Cannot set property innerPaths ... empty iterable" for them.
 */

import type { FeatureCollection, HazardGeometry, HazardKey } from "../types";

type Shape = HTMLElement;
type Lib = Record<string, unknown>;
type Map3D = HTMLElement;

/** The fill colour per hazard, matching the MapLibre story's hazard palette. */
const FILL: Record<HazardKey, string> = {
  flood: "#2563ebb3",
  fire: "#f97316b3",
  liquefaction: "#9333eab3",
  landslide: "#d97706b3",
  fault: "#dc2626d9",
};

/** Lift each zone a little above the mesh so it isn't swallowed by the ground. */
const LIFT = 3;

type Position = [number, number];
type Ring = Position[];
type Geometry = { type: string; coordinates: unknown };

function rings(geometry: Geometry): Ring[][] {
  if (geometry.type === "Polygon") return [geometry.coordinates as Ring[]];
  if (geometry.type === "MultiPolygon") return geometry.coordinates as Ring[][];
  return [];
}

function lines(geometry: Geometry): Ring[] {
  if (geometry.type === "LineString") return [geometry.coordinates as Ring];
  if (geometry.type === "MultiLineString") return geometry.coordinates as Ring[];
  return [];
}

function toPath(ring: Ring): { lat: number; lng: number; altitude: number }[] {
  return ring.map(([lng, lat]) => ({ lat, lng, altitude: LIFT }));
}

/** Draw one hazard collection. Returns the created shapes so the caller can remove them. */
export function drawHazard(map3d: Map3D, lib: Lib, key: HazardKey, collection: FeatureCollection): Shape[] {
  const Polygon3D = lib.Polygon3DElement as (new (o: Record<string, unknown>) => Shape) | undefined;
  const Polyline3D = lib.Polyline3DElement as (new (o: Record<string, unknown>) => Shape) | undefined;
  const AltitudeMode = lib.AltitudeMode as Record<string, string> | undefined;
  const out: Shape[] = [];
  for (const feature of collection.features) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    for (const polygon of rings(geometry)) {
      const [outer, ...holes] = polygon.filter((ring) => ring.length >= 3);
      if (!outer || !Polygon3D) continue;
      const shape = new Polygon3D({
        path: toPath(outer),
        // Google rejects an empty innerPaths array, so holes are passed only when there are some.
        ...(holes.length ? { innerPaths: holes.map(toPath) } : {}),
        fillColor: FILL[key],
        strokeColor: "#ffffff66",
        strokeWidth: 1,
        altitudeMode: AltitudeMode?.RELATIVE_TO_MESH,
        extruded: false,
        drawsOccludedSegments: false,
      });
      map3d.append(shape);
      out.push(shape);
    }
    for (const line of lines(geometry)) {
      if (line.length < 2 || !Polyline3D) continue;
      const shape = new Polyline3D({
        path: toPath(line),
        strokeColor: FILL[key].slice(0, 7),
        strokeWidth: 2,
        altitudeMode: AltitudeMode?.RELATIVE_TO_MESH,
        drawsOccludedSegments: false,
      });
      map3d.append(shape);
      out.push(shape);
    }
  }
  return out;
}

/** Remove every shape a hazard drew. */
export function clearHazard(shapes: Shape[]): void {
  for (const shape of shapes) shape.remove();
}

/** Draw the whole hazard set, timing each collection so the cost is visible. */
export function drawHazards(map3d: Map3D, lib: Lib, hazards: HazardGeometry): { shapes: Shape[]; timings: Record<string, number> } {
  const shapes: Shape[] = [];
  const timings: Record<string, number> = {};
  for (const key of Object.keys(FILL) as HazardKey[]) {
    const collection = hazards[key];
    if (!collection) continue;
    const started = performance.now();
    shapes.push(...drawHazard(map3d, lib, key, collection));
    timings[key] = Math.round(performance.now() - started);
  }
  return { shapes, timings };
}
