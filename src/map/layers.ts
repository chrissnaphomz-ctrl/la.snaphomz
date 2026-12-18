/**
 * The map's data layers, as the app needs them, without the story's scroll machinery.
 *
 * MapScene.tsx was written for a scroll-driven story: it builds every layer once and fades them
 * by chapter. The new app needs the same layers but with an explicit visible set, plus a few
 * additions (a selected-home highlight, a route line, a discovery hover). Rather than fork the
 * whole file, this module owns the *policy* (which layers are on, what a selected home looks
 * like) and reuses MapScene's own layer builders through the exported helpers.
 *
 * The story still uses MapScene directly; this is the free/explore surface's view of the same map.
 */

import type maplibregl from "maplibre-gl";
import type { Neighborhood } from "../types";
import { LAYER_GROUPS, mapAlive, showLayers } from "./MapScene";

/** The layer ids a reader can switch on the free map, with their human names. */
export const LAYER_LABELS: Array<{ id: string; label: string; hint: string }> = [
  { id: "sales", label: "Closed sales", hint: "Every sale in the last 12 months" },
  { id: "active", label: "For sale", hint: "Active listings, where the feed has run" },
  { id: "walk", label: "Walkability", hint: "EPA walkability by block group" },
  { id: "flood", label: "Flood", hint: "FEMA flood zones" },
  { id: "fire", label: "Fire", hint: "CAL FIRE hazard severity" },
  { id: "liquefaction", label: "Liquefaction", hint: "Soft-soil earthquake risk" },
  { id: "landslide", label: "Landslide", hint: "Earthquake-induced landslide zones" },
  { id: "fault", label: "Fault", hint: "Alquist-Priolo fault zones" },
  { id: "noise", label: "Noise", hint: "Daily road, rail and air noise" },
];

/** Which layers a fresh free view starts with: the two that answer "what is for sale". */
export const DEFAULT_LAYERS = ["sales", "active"];

/** Every map layer a group expands to, so a caller can ask "is this group on". */
export function layerGroup(id: string): string[] {
  return LAYER_GROUPS[id] ?? [id];
}

/** Apply a visible set to the map, keeping the story's fade behaviour and its next-chapter prefetch off. */
export function applyLayers(map: maplibregl.Map, visible: string[]): void {
  if (!mapAlive(map)) return;
  showLayers(map, visible, []);
}

/** The selected home's halo: a lime ring and a white core, drawn above the dots. */
const SELECTED_SOURCE = "selected-home";
const SELECTED_LAYER = "selected-home-halo";

export function ensureSelectedLayer(map: maplibregl.Map): void {
  if (!mapAlive(map) || map.getLayer(SELECTED_LAYER)) return;
  if (!map.getSource(SELECTED_SOURCE)) {
    map.addSource(SELECTED_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  }
  map.addLayer({
    id: SELECTED_LAYER,
    type: "circle",
    source: SELECTED_SOURCE,
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 10, 16, 22],
      "circle-color": "rgba(220, 247, 99, 0.18)",
      "circle-stroke-color": "#DCF763",
      "circle-stroke-width": 2.5,
      "circle-pitch-alignment": "map",
    },
  } as unknown as maplibregl.LayerSpecification);
}

export function setSelectedHome(map: maplibregl.Map, at: [number, number] | null): void {
  if (!mapAlive(map)) return;
  ensureSelectedLayer(map);
  const source = map.getSource(SELECTED_SOURCE) as maplibregl.GeoJSONSource | undefined;
  if (!source) return;
  source.setData(
    at
      ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: at } }] }
      : { type: "FeatureCollection", features: [] },
  );
}

/** A route line, in the same lime as the story's commute routes, with a dark casing. */
const ROUTE_SOURCE = "active-route";
const ROUTE_CASING = "active-route-casing";
const ROUTE_LINE = "active-route-line";

export function setRouteLine(map: maplibregl.Map, line: Array<[number, number]> | null): void {
  if (!mapAlive(map)) return;
  const data = {
    type: "FeatureCollection" as const,
    features: line && line.length > 1 ? [{ type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: line } }] : [],
  };
  if (!map.getSource(ROUTE_SOURCE)) {
    map.addSource(ROUTE_SOURCE, { type: "geojson", data });
    map.addLayer({
      id: ROUTE_CASING,
      type: "line",
      source: ROUTE_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#0b1220", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 6, 16, 11] },
    } as unknown as maplibregl.LayerSpecification);
    map.addLayer({
      id: ROUTE_LINE,
      type: "line",
      source: ROUTE_SOURCE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#DCF763", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 3, 16, 6] },
    } as unknown as maplibregl.LayerSpecification);
  } else {
    (map.getSource(ROUTE_SOURCE) as maplibregl.GeoJSONSource).setData(data);
  }
}

/** The map's own centre height in plain metres, for placing things on the ground. */
export function groundAt(map: maplibregl.Map, lon: number, lat: number): number | null {
  if (!mapAlive(map)) return null;
  const height = map.queryTerrainElevation([lon, lat]);
  return height == null ? null : height / (map.getTerrain()?.exaggeration ?? 1);
}

/** The story's zoom that fits a neighborhood, reused so a flight lands where the story would sit. */
export function storyZoomFor(data: Neighborhood, widthPx: number): number {
  const widthDegrees = data.bounds[1][0] - data.bounds[0][0];
  const worldPx = (360 * widthPx * 0.8) / Math.max(widthDegrees, 1e-6);
  return Math.log2(worldPx / 512);
}
