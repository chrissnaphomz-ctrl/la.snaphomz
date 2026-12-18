import maplibregl from "maplibre-gl";
import type { FeatureCollection as GeoJsonFeatureCollection } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import { HAZARD_KEYS, type FeatureCollection, type HazardGeometry, type Neighborhood } from "../types";
import { TERRAIN_URL, baseStyle } from "./style";

type OpacityTarget = Record<string, unknown>;

/**
 * Data layers, with the opacity each one shows at (a number or a data-driven
 * expression). Everything starts hidden; showLayers() fades them in and out.
 */
const TARGETS: Record<string, OpacityTarget> = {
  sales: { "circle-opacity": 0.92, "circle-stroke-opacity": 0.9 },
  active: { "circle-opacity": 0.95, "circle-stroke-opacity": 1 },
  "sales-pointers": { "text-opacity": 1 },
  "active-pointers": { "text-opacity": 1 },
  "sales-heat": { "heatmap-opacity": 0.78 },
  "routes-casing": { "line-opacity": 0.8 },
  routes: { "line-opacity": 1 },
  "route-ends": { "circle-opacity": 1, "circle-stroke-opacity": 1 },
  parks: { "fill-opacity": 0.38 },
  walk: { "fill-opacity": ["interpolate", ["linear"], ["coalesce", ["get", "walk"], 0], 6, 0.0, 12, 0.05, 20, 0.16] },
  "pois-cafe": { "circle-opacity": 0.75, "circle-stroke-opacity": 0 },
  "pois-grocery": { "circle-opacity": 1, "circle-stroke-opacity": 1 },
  "pois-rail": { "circle-opacity": 1, "circle-stroke-opacity": 1 },
  "pois-park": { "circle-opacity": 0.9, "circle-stroke-opacity": 0.9 },
  zones: { "line-opacity": 0.7 },
  schools: { "circle-opacity": 1, "circle-stroke-opacity": 1 },
  flood: { "fill-opacity": ["match", ["get", "cls"], "sfha", 0.7, 0.5] },
  "flood-line": { "line-opacity": 1 },
  fire: { "fill-opacity": ["match", ["get", "severity"], 1, 0.45, 2, 0.55, 3, 0.65, 0.55] },
  liquefaction: { "fill-opacity": 0.55 },
  landslide: { "fill-opacity": 0.6 },
  fault: { "fill-opacity": 0.8 },
  noise: { "fill-opacity": 0.38 },
  permits: { "circle-opacity": 0.95, "circle-stroke-opacity": 0.9 },
};

export const LAYER_GROUPS: Record<string, string[]> = {
  flood: ["flood", "flood-line"],
  routes: ["routes-casing", "routes", "route-ends"],
  "home-pointers": ["sales-pointers", "active-pointers"],
};

type FakeTerrain = NonNullable<Parameters<maplibregl.Map["transform"]["locationToScreenPoint"]>[1]>;
const elevations = new WeakMap<maplibregl.Map, Map<string, number>>();

/**
 * Screen position of a map coordinate on the terrain. `map.project` reads the elevation from whichever
 * DEM tiles are loaded at that instant, and that drops to sea level for a few frames whenever the
 * drifting camera crosses a tile edge, which throws anything pinned to the ground 50 to 100 px off.
 * So each point's last good elevation is remembered and used in its place.
 */
export function screenPoint(map: maplibregl.Map, lngLat: [number, number]): maplibregl.Point {
  if (!map.getTerrain()) return map.project(lngLat);
  let cache = elevations.get(map);
  if (!cache) {
    cache = new Map();
    elevations.set(map, cache);
  }
  const key = `${lngLat[0]},${lngLat[1]}`;
  const read = (map.isMoving() ? cache.get(key) : undefined) ?? map.queryTerrainElevation(lngLat) ?? 0;
  if (read !== 0) cache.set(key, read);
  const elevation = read !== 0 ? read : (cache.get(key) ?? 0);
  const fixed = { getElevationForLngLat: () => elevation, getElevationForLngLatZoom: () => elevation } as unknown as FakeTerrain;
  return map.transform.locationToScreenPoint(maplibregl.LngLat.convert(lngLat), fixed);
}

/** Same breakpoint as the stylesheet's phone layout. */
export function phone(): boolean {
  return window.matchMedia("(max-width: 900px)").matches;
}

const TRANSITION = { duration: 190, delay: 0 };

function withTransitions(paint: Record<string, unknown>, target: OpacityTarget): Record<string, unknown> {
  const out: Record<string, unknown> = { ...paint };
  for (const property of Object.keys(target)) {
    out[property] = 0;
    out[`${property}-transition`] = TRANSITION;
  }
  return out;
}

function noiseSquares(data: Neighborhood): GeoJsonFeatureCollection {
  const noise = data.noise;
  if (!noise) return { type: "FeatureCollection", features: [] };
  const half = noise.cell / 2;
  return {
    type: "FeatureCollection",
    features: noise.cells.map(([lon, lat, db]) => ({
      type: "Feature",
      properties: { db },
      geometry: {
        type: "Polygon",
        coordinates: [[[lon - half, lat - half], [lon + half, lat - half], [lon + half, lat + half], [lon - half, lat + half], [lon - half, lat - half]]],
      },
    })),
  };
}

function empty(): GeoJsonFeatureCollection {
  return { type: "FeatureCollection", features: [] };
}

// Hazard geometry arrives in a separate file after first paint. It is kept per map, so a layer that is
// created before the file arrives gets its data from setHazardData, and a layer created after reads it here.
const hazardStore = new WeakMap<maplibregl.Map, HazardGeometry>();
function hazardSource(map: maplibregl.Map, key: (typeof HAZARD_KEYS)[number]): FeatureCollection | GeoJsonFeatureCollection | null {
  return hazardStore.get(map)?.[key] ?? null;
}
export function setHazardData(map: maplibregl.Map, geometry: HazardGeometry | null): void {
  hazardStore.set(map, geometry ?? {});
  for (const key of HAZARD_KEYS) {
    const source = map.getSource(key) as maplibregl.GeoJSONSource | undefined;
    source?.setData((geometry?.[key] ?? empty()) as GeoJsonFeatureCollection);
  }
}

// Keep geometry off the worker queue until someone requests the associated layer.
const pending = new WeakMap<maplibregl.Map,Map<string,()=>void>>();
export function addDataLayers(map: maplibregl.Map, data: Neighborhood): void {
  const deferred=new Map<string,()=>void>();
  pending.set(map,deferred);
  const add = (id: string, source: FeatureCollection | GeoJsonFeatureCollection | null | undefined, layer: Omit<maplibregl.LayerSpecification, "id" | "source"> & { paint?: Record<string, unknown> }, before?: string) => {
    map.addSource(id, { type: "geojson", data: (source ?? empty()) as GeoJsonFeatureCollection });
    const target = TARGETS[id] ?? {};
    map.addLayer({ ...(layer as maplibregl.LayerSpecification), id, source: id, paint: withTransitions(layer.paint ?? {}, target) } as maplibregl.LayerSpecification, before);
  };


  deferred.set("walk",()=>{
    add("walk", data.walkability?.polygons, {
      type: "fill",
      paint: { "fill-color": "#DCF763" },
    } as never, "water-names");
  });
  deferred.set("flood",()=>{
    add("flood", hazardSource(map, "flood"), {
      type: "fill",
      paint: { "fill-color": ["match", ["get", "cls"], "sfha", "#3b82f6", "#93c5fd"] },
    } as never, "water-names");
    map.addLayer(
      { id: "flood-line", type: "line", source: "flood", paint: withTransitions({ "line-color": "#bfdbfe", "line-width": 1.2 }, TARGETS["flood-line"]) } as maplibregl.LayerSpecification,
      "water-names",
    );
  });
  deferred.set("fire",()=>{
    add("fire", hazardSource(map, "fire"), {
      type: "fill",
      paint: { "fill-color": ["match", ["get", "severity"], 1, "#fbbf24", 2, "#f97316", 3, "#dc2626", "#f97316"] },
    } as never, "water-names");
  });
  deferred.set("liquefaction",()=>{
    add("liquefaction", hazardSource(map, "liquefaction"), { type: "fill", paint: { "fill-color": "#a855f7" } }, "water-names");
  });
  deferred.set("landslide",()=>{
    add("landslide", hazardSource(map, "landslide"), { type: "fill", paint: { "fill-color": "#b45309" } }, "water-names");
  });
  deferred.set("fault",()=>{
    add("fault", hazardSource(map, "fault"), { type: "fill", paint: { "fill-color": "#ef4444" } }, "water-names");
  });
  deferred.set("noise",()=>{
    add("noise", noiseSquares(data), {
      type: "fill",
      paint: { "fill-color": ["interpolate", ["linear"], ["get", "db"], 55, "#fde047", 65, "#f97316", 75, "#dc2626"] },
    } as never, "water-names");
  });

  // One plain colour for every sale dot: the reader reads the price from the label, not from the colour.
  const priceColor = "#fb923c";
  // Hover state is seconds since the pointer arrived (-1 when it is elsewhere): the dot swells over the first
  // fifth of a second. The zoom interpolate has to stay outermost, so the swell sits inside each stop.
  const hoverT = ["coalesce", ["feature-state", "hover"], -1];
  const swell = ["interpolate", ["linear"], hoverT, -1, 1, 0, 1, 0.2, 1.9];
  const stop = (base: number) => ["*", base, swell];
  const dotRadius = ["interpolate", ["linear"], ["zoom"], 12, stop(6), 14, stop(8), 16, stop(10)];
  const hovered = [">=", hoverT, 0];
  const salesSource: GeoJsonFeatureCollection = {
    type: "FeatureCollection",
    features: data.sales.map(([lon, lat, price, sqft, kind, beds, monthsAgo, listing, address], i) => ({
      type: "Feature",
      id: i,
      properties: { price, sqft, kind, beds, monthsAgo, listing: listing ?? "", address: address ?? "" },
      geometry: { type: "Point", coordinates: [lon, lat] },
    })),
  };
  // Where the money went: every sale as heat, weighted by price, under the buildings like a glow on the ground.
  map.addSource("sales", { type: "geojson", data: salesSource });
  map.addLayer(
    {
      id: "sales-heat",
      type: "heatmap",
      layout: {visibility:"none"},
      source: "sales",
      paint: withTransitions(
        {
          "heatmap-weight": ["min", 3, ["/", ["get", "price"], 1200000]],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 11, 24, 13, 40, 15, 64],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 11, 0.5, 15, 1.1],
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(29, 78, 216, 0)", 0.15, "rgba(29, 78, 216, 0.5)", 0.4, "rgba(125, 211, 252, 0.85)", 0.7, "#DCF763", 1, "#fb7185"],
        },
        TARGETS["sales-heat"],
      ),
    } as maplibregl.LayerSpecification,
    "water-names",
  );
  map.addLayer({
    id: "sales",
    type: "circle",
    source: "sales",
    paint: withTransitions(
      {
        "circle-radius": dotRadius,
        "circle-color": priceColor,
        "circle-stroke-color": ["case", hovered, "#ffffff", "#0b1220"],
        "circle-stroke-width": ["case", hovered, 2.5, 1.6],
        "circle-pitch-alignment": "map",
      },
      TARGETS.sales,
    ),
  } as maplibregl.LayerSpecification);
  // Homes for sale use the product's lime marker and a white ring. Orange is reserved for the
  // handful of decorative, non-clickable sold markers in the 3D story.
  const activeSource: GeoJsonFeatureCollection = {
    type: "FeatureCollection",
    features: (data.active ?? []).map(([lon, lat, price, sqft, kind, beds, monthsAgo, listing, address], i) => ({
      type: "Feature",
      id: i,
      properties: { price, sqft, kind, beds, monthsAgo, listing: listing ?? "", address: address ?? "" },
      geometry: { type: "Point", coordinates: [lon, lat] },
    })),
  };
  map.addSource("active", { type: "geojson", data: activeSource });
  const activeRadius = ["interpolate", ["linear"], ["zoom"], 12, ["*", 3, swell], 14, ["*", 4.6, swell], 16, ["*", 8.5, swell]];
  map.addLayer({
    id: "active",
    type: "circle",
    source: "active",
    paint: withTransitions(
      {
        "circle-radius": activeRadius,
        "circle-color": "#DCF763",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": ["case", hovered, 2.6, 1.4],
        "circle-pitch-alignment": "map",
      },
      TARGETS.active,
    ),
  } as maplibregl.LayerSpecification);

  // The Homes chapter uses a single, unmistakable marker language instead of price-tier dots:
  // every record is a yellow upward pointer. The original circle layers remain available for the
  // overview/free-map analytics, while this pair can be shown as one `home-pointers` group.
  const pointerLayer = (id: "sales-pointers" | "active-pointers", source: "sales" | "active") => {
    map.addLayer({
      id,
      type: "symbol",
      source,
      layout: {
        "text-field": "▲",
        "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 11, 11, 13, 14, 15, 18, 17, 23],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "text-pitch-alignment": "viewport",
        "text-rotation-alignment": "viewport",
      },
      paint: withTransitions(
        {
          "text-color": ["case", hovered, "#ffffff", source === "sales" ? "#fb923c" : "#DCF763"],
          "text-halo-color": "#0b1220",
          "text-halo-width": 2,
          "text-halo-blur": 0.4,
        },
        TARGETS[id],
      ),
    } as maplibregl.LayerSpecification);
  };
  pointerLayer("sales-pointers", "sales");
  pointerLayer("active-pointers", "active");

}

/** Collapse the attribution badge; MapLibre opens it on load and the map is not interactive. */
export function collapseAttribution(map: maplibregl.Map): void {
  map.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
}

/** True until map.remove() has run; calls on a removed map throw. */
export function mapAlive(map: maplibregl.Map): boolean {
  const inner = map as unknown as { _removed?: boolean; style?: unknown };
  return !inner._removed && inner.style !== undefined;
}

/** Fade data layers in or out. `visible` holds story layer ids; groups expand to their map layers. */
const hideTimers = new WeakMap<maplibregl.Map, number>();

function expand(ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) for (const layer of LAYER_GROUPS[id] ?? [id]) out.add(layer);
  return out;
}

/**
 * Fade the chapter's layers in and everything else out. Once the fade-out has run, the hidden layers
 * leave the frame altogether: at opacity 0 a draped layer still costs a render pass per tile on a
 * terrain map, and with twenty of them that was most of each frame (42 ms down to 13 ms measured).
 * A layer coming back needs its tiles rebuilt (about a quarter of a second), so the next chapter's
 * layers are kept in the frame, invisible, ready for when the story reaches them.
 */
export function showLayers(map: maplibregl.Map, visible: Iterable<string>, next: Iterable<string> = []): void {
  if (!mapAlive(map)) return;
  const wanted = expand(visible);
  const kept = new Set([...wanted, ...expand(next)]);
  const deferred=pending.get(map);
  for(const id of kept){
    const create=deferred?.get(id);
    if(create){create();deferred?.delete(id)}
  }
  for (const [id, target] of Object.entries(TARGETS)) {
    if (!map.getLayer(id)) continue;
    const on = wanted.has(id);
    if (kept.has(id) && map.getLayoutProperty(id, "visibility") === "none") map.setLayoutProperty(id, "visibility", "visible");
    for (const [property, value] of Object.entries(target)) {
      map.setPaintProperty(id, property, on ? (value as never) : 0);
    }
  }
  window.clearTimeout(hideTimers.get(map));
  hideTimers.set(
    map,
    window.setTimeout(() => {
      if (!mapAlive(map)) return;
      for (const id of Object.keys(TARGETS)) {
        if (!kept.has(id) && map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none") map.setLayoutProperty(id, "visibility", "none");
      }
    }, TRANSITION.duration + 100),
  );
}

// Relief costs a DEM tile fetch and a terrain pass per frame. The story starts flat and turns it on the
// first time a chapter is pitched, then leaves it on.
export function enableTerrain(map: maplibregl.Map): void {
  if (!mapAlive(map) || map.getTerrain()) return;
  if (!map.getSource("terrain")) {
    map.addSource("terrain", { type: "raster-dem", tiles: [TERRAIN_URL], tileSize: 256, encoding: "terrarium", maxzoom: 12, attribution: "Terrain: Mapzen, USGS, AWS" });
  }
  map.setTerrain({ source: "terrain", exaggeration: 1.25 });
}

// Relief comes back off for a property close-up. The DEM tops out at zoom 12, so at zoom 18 a single
// source texel covers a city block: the mesh tears into wedges and the near plane clips through it.
// At that distance the relief is invisible anyway, and the ground reads cleanly flat.
export function disableTerrain(map: maplibregl.Map): void {
  if (!mapAlive(map) || !map.getTerrain()) return;
  map.setTerrain(null);
}

export function MapScene({ data, hazards, onReady }: { data: Neighborhood; hazards?: HazardGeometry | null; onReady: (map: maplibregl.Map | null) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const hazardsRef = useRef(hazards);
  hazardsRef.current = hazards;

  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: baseStyle(),
      center: data.center,
      zoom: Math.min(17.5, Math.max(8.5, Math.log2(360 * container.current.clientWidth * .8 / (512 * Math.max(1e-6,data.bounds[1][0]-data.bounds[0][0]))) - .65)),
      pitch: 18,
      bearing: 0,
      maxPitch: 80,
      // The camera centre is not glued to the terrain surface: MapLibre reads the ground height there
      // only while the camera rests, and our loop drives it every frame, so the height flipped between
      // the terrain's value and zero whenever the drift started or stopped, which shifted the whole
      // scene by tens of pixels each time. Left alone, it stays at zero and nothing jumps.
      centerClampedToGround: false,
      minZoom: 8,
      maxZoom: 18.5,
      // Free look: a drag pans, ctrl + scroll zooms, two fingers on a phone; plain scrolling stays with the
      // story. The keys go to the chapters instead, and a double click would fight the click into look-around.
      interactive: true,
      cooperativeGestures: false, clickTolerance: 6,
      keyboard: false,
      doubleClickZoom: false,
      boxZoom: false,
      attributionControl: { compact: true },
      fadeDuration: 100,
      // No MSAA: on a terrain map it costs a good share of every frame, and over satellite imagery it shows nowhere.
      // Limit the WebGL drawing buffer on high-DPI screens.
      pixelRatio: Math.min(window.devicePixelRatio || 1, phone() ? 1.1 : 1.25),
    });
    // MapLibre builds a lngLat for every mouse and touch event by unprojecting the pointer through the
    // terrain, which reads a pixel back from the GPU and stalls the frame on every pointer move (the
    // stutter when the pointer crossed the sale dots). Nothing here needs that value, so the map
    // unprojects through the transform's flat-ground maths instead.
    map.unproject = (point) => map.transform.screenPointToLocation(maplibregl.Point.convert(point));
    mapRef.current = map;
    let alive = true;
    map.once("style.load", () => {
      if (!alive) return;
      setHazardData(map, hazardsRef.current ?? null);
      addDataLayers(map, data);
      collapseAttribution(map);
      onReady(map);
    });
    return () => {
      window.clearTimeout(hideTimers.get(map));
      alive = false;
      mapRef.current = null;
      onReady(null);
      map.remove();
    };
    // The scene is remounted per neighborhood (keyed by slug), so data is stable here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hazard geometry arrives after the map exists. Push it in when it does.
  useEffect(() => {
    const map = mapRef.current;
    if (map && hazards) setHazardData(map, hazards);
  }, [hazards]);

  return <div ref={container} className="map" aria-hidden="true" />;
}
