/**
 * The assessor parcel for the selected home, drawn directly on the regular MapLibre scene.
 * A home may be geocoded a few metres into the street, so the county query considers parcels within
 * 25 metres and chooses the containing parcel first, then the parcel with the nearest boundary.
 */

import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from "geojson";
import type maplibregl from "maplibre-gl";
import { useEffect } from "react";
import { mapAlive } from "../map/MapScene";
import type { PropertyRecord } from "./types";

const SERVICE = "https://services.arcgis.com/RmCCgQtiZLDCtblq/arcgis/rest/services/ASSR_PARCELS_25_View/FeatureServer/0/query";
const SOURCE = "selected-home-parcel";
const FILL = `${SOURCE}-fill`;
const LINE = `${SOURCE}-line`;
const YELLOW = "#f4ff57";
const REACH_METRES = 25;

type ParcelGeometry = Polygon | MultiPolygon;
type ParcelFeature = Feature<ParcelGeometry, { AIN?: string }>;

function rings(geometry: ParcelGeometry): Position[][] {
  return geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
}

function inRing(ring: Position[], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function contains(geometry: ParcelGeometry, lon: number, lat: number): boolean {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((polygon) => inRing(polygon[0], lon, lat) && !polygon.slice(1).some((hole) => inRing(hole, lon, lat)));
}

function edgeDistance(geometry: ParcelGeometry, lon: number, lat: number): number {
  const xScale = 111320 * Math.cos((lat * Math.PI) / 180);
  const yScale = 110540;
  let best = Infinity;
  for (const ring of rings(geometry)) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = (ring[j][0] - lon) * xScale;
      const ay = (ring[j][1] - lat) * yScale;
      const bx = (ring[i][0] - lon) * xScale;
      const by = (ring[i][1] - lat) * yScale;
      const dx = bx - ax;
      const dy = by - ay;
      const length = dx * dx + dy * dy;
      const along = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length));
      best = Math.min(best, Math.hypot(ax + along * dx, ay + along * dy));
    }
  }
  return best;
}

async function parcelAt(lon: number, lat: number, signal: AbortSignal): Promise<ParcelFeature | null> {
  const params = new URLSearchParams({
    f: "geojson",
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    distance: String(REACH_METRES),
    units: "esriSRUnit_Meter",
    outFields: "AIN",
    outSR: "4326",
    geometryPrecision: "6",
    returnGeometry: "true",
  });
  const response = await fetch(SERVICE, { method: "POST", body: params, signal });
  if (!response.ok) return null;
  const features = ((await response.json()) as FeatureCollection<ParcelGeometry, { AIN?: string }>).features;
  return features.find((feature) => contains(feature.geometry, lon, lat)) ??
    [...features].sort((a, b) => edgeDistance(a.geometry, lon, lat) - edgeDistance(b.geometry, lon, lat))[0] ?? null;
}

function removeOverlay(map: maplibregl.Map): void {
  if (!mapAlive(map)) return;
  if (map.getLayer(LINE)) map.removeLayer(LINE);
  if (map.getLayer(FILL)) map.removeLayer(FILL);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

export function PropertyParcel({ map, home }: { map: maplibregl.Map | null; home: PropertyRecord | null }) {
  useEffect(() => {
    if (!map || !home || !mapAlive(map)) return;
    const controller = new AbortController();
    let alive = true;
    removeOverlay(map);

    void parcelAt(home.lon, home.lat, controller.signal)
      .then((parcel) => {
        if (!alive || !parcel || !mapAlive(map)) return;
        const data: FeatureCollection<ParcelGeometry, { AIN?: string }> = { type: "FeatureCollection", features: [parcel] };
        map.addSource(SOURCE, { type: "geojson", data });
        map.addLayer({
          id: FILL,
          type: "fill",
          source: SOURCE,
          paint: { "fill-color": YELLOW, "fill-opacity": 0.2, "fill-antialias": true },
        });
        map.addLayer({
          id: LINE,
          type: "line",
          source: SOURCE,
          paint: {
            "line-color": YELLOW,
            "line-opacity": 1,
            "line-width": ["interpolate", ["linear"], ["zoom"], 13, 2, 16, 3.5, 19, 6],
            "line-blur": 0.25,
          },
        });
      })
      .catch(() => undefined);

    return () => {
      alive = false;
      controller.abort();
      removeOverlay(map);
    };
  }, [map, home]);

  return null;
}
