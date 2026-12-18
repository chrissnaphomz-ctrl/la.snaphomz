import {validPath} from "./roads";
/**
 * The selected route, drawn on the MapLibre map.
 *
 * A route is a GeoJSON line plus direction cues, styled to sit with the story's own `routes`
 * layer with a dark casing. Unlike that layer this one is not part of the scene's
 * TARGETS map, so it manages its own sources and layers and cleans every one of them up on
 * unmount — a route left behind after the panel closes would read as a permanent feature of the
 * neighborhood.
 *
 * Every call is guarded by `mapAlive`, since the map is torn down and removed per neighborhood
 * while a route may still be in flight.
 */

import type maplibregl from "maplibre-gl";
import type { GeoJSONSource, LineLayerSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import type { RouteSummary } from "../features/contracts";
import { mapAlive } from "../map/MapScene";

const SOURCE = "nav-route";
const ARROW_SOURCE = "nav-route-arrows";
const ENDS_SOURCE = "nav-route-ends";

const CASING_LAYER = "nav-route-casing";
const LINE_LAYER = "nav-route-line";
const ARROW_LAYER = "nav-route-direction";
const ORIGIN_LAYER = "nav-route-origin";
const TARGET_LAYER = "nav-route-target";

type Line = Array<[number, number]>;

function empty(): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

function lineFeature(line: Line, properties: Record<string, unknown>): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties, geometry: { type: "LineString", coordinates: line } }],
  };
}

/**
 * A direction cue every `spacing` vertices: a short chevron-shaped segment along the line. The
 * story's routes have no arrows, so these are drawn straight rather than as a symbol layer that
 * would need a glyph sprite (the base style has one, but a symbol layer with a data-driven
 * rotation is more moving parts than the cue needs).
 */
function arrows(line: Line, spacing: number): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (line.length < 2) return { type: "FeatureCollection", features };
  // A chevron about 26 m across at the route's own scale would be invisible at city zoom, so the
  // cue is emitted in screen units by the layer's `line-width`; here we only place the vertices.
  for (let index = spacing; index < line.length - 1; index += spacing) {
    const before = line[Math.max(0, index - 1)];
    const point = line[index];
    const after = line[Math.min(line.length - 1, index + 1)];
    const dx = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const arm = 0.00035;
    const back = 0.00022;
    const tip: [number, number] = [point[0], point[1]];
    const left: [number, number] = [point[0] - ux * back - uy * arm, point[1] - uy * back + ux * arm];
    const right: [number, number] = [point[0] - ux * back + uy * arm, point[1] - uy * back - ux * arm];
    features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [left, tip, right] } });
    if (features.length >= 60) break;
  }
  return { type: "FeatureCollection", features };
}

function endsFeature(line: Line, basis: RouteSummary["basis"]): GeoJSON.FeatureCollection {
  const start = line[0];
  const end = line[line.length - 1];
  if (!start || !end) return empty();
  return {
    type: "FeatureCollection",
    features: [
      { type: "Feature", properties: { kind: "origin", estimate: basis === "estimate" }, geometry: { type: "Point", coordinates: start } },
      { type: "Feature", properties: { kind: "target", estimate: basis === "estimate" }, geometry: { type: "Point", coordinates: end } },
    ],
  };
}

/** How far apart the direction cues sit along the line, in vertices. */
function arrowSpacing(vertices: number): number {
  if (vertices < 12) return 4;
  return Math.max(8, Math.round(vertices / 24));
}

type Prepared = {
  line: Line;
  basis: RouteSummary["basis"];
  arrows: GeoJSON.FeatureCollection;
  ends: GeoJSON.FeatureCollection;
};

function prepare(route: RouteSummary): Prepared | null {
  const line = route.line;
  if(route.basis!=="provider"||!validPath(line))return null;
  return {line,basis:route.basis,arrows: arrows(line, arrowSpacing(line.length)), ends: endsFeature(line, route.basis) };
}

/**
 * Add the sources and layers once. `insertBefore` puts the route over the story's own routes but
 * under anything the map draws later (POIs, the selected home).
 */
function ensureLayers(map: maplibregl.Map): void {
  if (map.getSource(SOURCE)) return;
  map.addSource(SOURCE, { type: "geojson", data: empty() });
  map.addSource(ARROW_SOURCE, { type: "geojson", data: empty() });
  map.addSource(ENDS_SOURCE, { type: "geojson", data: empty() });

  const casing: LineLayerSpecification = {
    id: CASING_LAYER,
    type: "line",
    source: SOURCE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#0b1220", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5, 15, 10], "line-opacity": 0.85 },
  };
  const line: LineLayerSpecification = {
    id: LINE_LAYER,
    type: "line",
    source: SOURCE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#63e7ff",
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.5, 15, 5],
    },
  };
  const direction: LineLayerSpecification = {
    id: ARROW_LAYER,
    type: "line",
    source: ARROW_SOURCE,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#0b1220",
      "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.6, 15, 3],
      "line-opacity": 0.9,
    },
  };
  const origin = {
    id: ORIGIN_LAYER,
    type: "circle",
    source: ENDS_SOURCE,
    filter: ["==", ["get", "kind"], "origin"],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4, 15, 8],
      "circle-color": "#0b1220",
      "circle-stroke-color": "#DCF763",
      "circle-stroke-width": 2,
      "circle-pitch-alignment": "map",
    },
  } as unknown as maplibregl.CircleLayerSpecification;
  const target = {
    id: TARGET_LAYER,
    type: "circle",
    source: ENDS_SOURCE,
    filter: ["==", ["get", "kind"], "target"],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 5, 15, 9],
      "circle-color": "#DCF763",
      "circle-stroke-color": "#0b1220",
      "circle-stroke-width": 2,
      "circle-pitch-alignment": "map",
    },
  } as unknown as maplibregl.CircleLayerSpecification;

  // Above the story's routes and POI dots, under nothing in particular: appended last.
  for (const layer of [casing, line, direction, origin, target]) {
    if (!map.getLayer(layer.id)) map.addLayer(layer);
  }
}

function removeLayers(map: maplibregl.Map): void {
  for (const id of [TARGET_LAYER, ORIGIN_LAYER, ARROW_LAYER, LINE_LAYER, CASING_LAYER]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  for (const id of [ENDS_SOURCE, ARROW_SOURCE, SOURCE]) {
    if (map.getSource(id)) map.removeSource(id);
  }
}

function setData(map: maplibregl.Map, prepared: Prepared | null): void {
  const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
  const arrowSource = map.getSource(ARROW_SOURCE) as GeoJSONSource | undefined;
  const endsSource = map.getSource(ENDS_SOURCE) as GeoJSONSource | undefined;
  if (!source || !arrowSource || !endsSource) return;
  if (!prepared) {
    source.setData(empty());
    arrowSource.setData(empty());
    endsSource.setData(empty());
    // Keep the layers so a second route does not rebuild them; an empty collection draws nothing.
    return;
  }
  source.setData(lineFeature(prepared.line, { basis: prepared.basis }));
  arrowSource.setData(prepared.arrows);
  endsSource.setData(prepared.ends);
}

export type RouteOverlayProps = {
  map: maplibregl.Map | null;
  route: RouteSummary | null;
  /** Shown only while the route panel is open; a route outlives neither the panel nor the map. */
  visible?: boolean;
};

/**
 * Renders nothing to the DOM: the route lives in the map's own sources and layers. A route is
 * added when it appears, replaced when it changes, and removed when the prop goes null, when the
 * overlay unmounts, or when the map it was drawn on goes away.
 */
export function RouteOverlay({ map, route, visible = true }: RouteOverlayProps) {
  const drawn = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    if (!map) {
      drawn.current = null;
      return;
    }
    const prepared = route && visible ? prepare(route) : null;

    const apply = () => {
      if (!mapAlive(map)) return;
      try {
        if (prepared) {
          ensureLayers(map);
          setData(map, prepared);
          drawn.current = map;
        } else if (drawn.current === map || map.getSource(SOURCE)) {
          setData(map, null);
          drawn.current = null;
        }
      } catch {
        // A style swap mid-flight leaves the source gone; the next route rebuilds it.
        drawn.current = null;
      }
    };

    if (!map.getSource("sales") && !map.isStyleLoaded()) {
      map.once("load", apply);
      // The story adds its data layers on load; a route asked for earlier waits for them.
      return () => {
        map.off("load", apply);
      };
    }
    apply();
    return undefined;
  }, [map, route, visible]);

  // Unmount: take the route off the map, or drop it with the map if the map has already gone.
  useEffect(() => {
    const owner = map;
    return () => {
      if (!owner || !mapAlive(owner)) return;
      try {
        setData(owner, null);
        removeLayers(owner);
      } catch {
        // The style was replaced under us; the map has already dropped its own layers.
      }
      drawn.current = null;
    };
  }, [map]);

  return null;
}

/** The ids the overlay owns, so a caller can assert it cleaned up after itself. */
export const ROUTE_LAYER_IDS = [CASING_LAYER, LINE_LAYER, ARROW_LAYER, ORIGIN_LAYER, TARGET_LAYER] as const;
export const ROUTE_SOURCE_IDS = [SOURCE, ARROW_SOURCE, ENDS_SOURCE] as const;
