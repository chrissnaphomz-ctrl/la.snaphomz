import maplibregl from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { money } from "./lib/format";
import { collapseAttribution, mapAlive } from "./map/MapScene";
import { overviewStyle } from "./map/style";
import type { IndexEntry } from "./types";
import { city } from "./city";

const SOURCE = "neighborhoods";

function terciles(values: number[]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))] ?? 0;
  return [pick(1 / 3), pick(2 / 3)];
}

export type CityMapProps = {
  index: IndexEntry[];
  /** Highlighted by hover or keyboard focus on the list. Never moves the camera. */
  focused: string | null;
  /** The area the reader clicked: shown as a ring, still no flight. */
  selected: string | null;
  /** Areas pinned for comparison. */
  compareIds: string[];
  /** Dots that pass the current filters; everything else dims rather than disappears. */
  markers: Array<{slug:string; price:number | null; verified:boolean}> | null;
  onFocus: (slug: string | null) => void;
  onSelect: (slug: string | null) => void;
  /** Fly into the area. The only action here that moves the camera. */
  onOpen: (slug: string) => void;
};

/**
 * The front door: every neighborhood on a stationary map of the county, labeled by median
 * price. Hover and click are deliberately separate: a hover or a click highlights a dot and its
 * list row, and only the explicit open action flies. That is what keeps the camera still while
 * someone reads the list.
 */
export function CityMap({ index, focused, selected, compareIds, markers, onFocus, onSelect, onOpen }: CityMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  // The last pose this map wrote to the document, so cleanup can tell its own value from the story
  // map's and never erase a pose it did not write.
  const reported = useRef<string | null>(null);
  const handlers = useRef({ onFocus, onSelect, onOpen });
  handlers.current = { onFocus, onSelect, onOpen };

  useEffect(() => {
    if (!container.current || index.length === 0) return;
    const wide = window.innerWidth > 900;
    const lons = index.map((e) => e.center[0]);
    const lats = index.map((e) => e.center[1]);
    const bounds: [[number, number], [number, number]] = [
      [Math.min(...lons), Math.min(...lats)],
      [Math.max(...lons), Math.max(...lats)],
    ];
    const map = new maplibregl.Map({
      container: container.current,
      style: overviewStyle(),
      bounds,
      // On phones the list covers the bottom of the screen, so keep the dots above it.
      fitBoundsOptions: { padding: wide ? { top: 120, bottom: 50, left: 480, right: 50 } : { top: 180, bottom: Math.round(window.innerHeight * 0.4) + 40, left: 24, right: 24 } },
      pitch: 0,
      bearing: 0,
      maxPitch: 80,
      interactive: true, keyboard:false, doubleClickZoom:false, clickTolerance:6,
      attributionControl: { compact: true },
      fadeDuration: 100,
      pixelRatio:Math.min(window.devicePixelRatio||1,1.25),
      canvasContextAttributes: { antialias: false },
    });
    mapRef.current = map;
    map.once("style.load", () => {
      map.addSource(SOURCE, {
        type: "geojson",
        promoteId: "slug",
        data: {
          type: "FeatureCollection",
          features: index.map((e) => ({
            type: "Feature",
            properties: { slug: e.slug, name: e.name, price: e.medianPrice, sales: e.sales },
            geometry: { type: "Point", coordinates: e.center },
          })),
        },
      });
      map.addLayer({
        id: "dots",
        type: "circle",
        source: SOURCE,
        paint: {
          "circle-radius": ["+", ["interpolate", ["linear"], ["get", "sales"], 100, 4.5, 1000, 9], ["case", ["boolean", ["feature-state", "hover"], false], 3, 0]],
          "circle-radius-transition": { duration: 200, delay: 0 },
          "circle-color": ["case", ["boolean", ["feature-state", "partial"], false], "#ffc374", "#dcf763"],
          "circle-stroke-color": "#0b1220",
          "circle-stroke-width": 1.5,
          "circle-opacity": ["case", ["boolean", ["feature-state", "dim"], false], 0.22, 1],
          "circle-stroke-opacity": ["case", ["boolean", ["feature-state", "dim"], false], 0.2, 1],
        },
      });
      // The selected area gets a ring; a compared area gets a second, offset ring in coral.
      map.addLayer({
        id: "selected",
        type: "circle",
        source: SOURCE,
        filter: ["==", ["get", "slug"], ""],
        paint: { "circle-radius": ["+", ["interpolate", ["linear"], ["get", "sales"], 100, 12, 1000, 18], 0], "circle-color": "rgba(220,247,99,0)", "circle-stroke-color": "#DCF763", "circle-stroke-width": 2.5 },
      });
      map.addLayer({
        id: "compared",
        type: "circle",
        source: SOURCE,
        filter: ["in", ["get", "slug"], ["literal", []]],
        paint: { "circle-radius": ["+", ["interpolate", ["linear"], ["get", "sales"], 100, 15, 1000, 21], 0], "circle-color": "rgba(251,146,60,0)", "circle-stroke-color": "#fb923c", "circle-stroke-width": 2 },
      });
      map.addLayer({
        id: "names",
        type: "symbol",
        source: SOURCE,
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": wide ? 13 : 11,
          "text-offset": [0, 1.1],
          "text-anchor": "top",
          "text-optional": true,
          "text-padding": 4,
        },
        paint: { "text-color": "#ffffff", "text-halo-color": "#0b1220", "text-halo-width": 2 },
      });
      collapseAttribution(map);
      setReady(true);
    });
    return () => {
      mapRef.current = null;
      setReady(false);
      map.remove();
      // Hand the hook back only if it still holds *this* map's pose. Unmounting the landing map as
      // a neighborhood opens races the story map's own first report, and an unconditional delete
      // would erase the story's pose that the story had already written.
      if (reported.current !== null) {
        if (document.documentElement.dataset.camera === reported.current) {
          delete document.documentElement.dataset.camera;
        }
        reported.current = null;
      }
    };
    // Built once per index load; hover and selection are handled through feature state below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Report this map's camera the same way the story map does. The landing page builds its own map
  // and never hands the instance to App, so without this the acceptance rows about hovering a card
  // ("highlight changes, camera stays still") have nothing to measure and skip. The city map is
  // not interactive, so hovering never shifts the view.
  //
  // Keyed off `index` rather than `ready`: `ready` waits for the style's load event, and a test that
  // samples the hook before the tiles arrive would still see nothing. A created map is already
  // alive and already knows where it is.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapAlive(map)) return;
    const report = () => {
      const centre = map.getCenter();
      const pose = `${centre.lng.toFixed(6)},${centre.lat.toFixed(6)},${map.getZoom().toFixed(4)},${map.getPitch().toFixed(2)},${map.getBearing().toFixed(2)}`;
      reported.current = pose;
      document.documentElement.dataset.camera = pose;
    };
    report();
    map.on("move", report);
    return () => {
      map.off("move", report);
    };
  }, [index]);

  const previousHover=useRef<string|null>(null);
  // Hover from the list lights the marker; hovering a marker lights the list row.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !mapAlive(map)) return;
    if(previousHover.current)map.setFeatureState({source:SOURCE,id:previousHover.current},{hover:false});
    if(focused)map.setFeatureState({source:SOURCE,id:focused},{hover:true});
    previousHover.current=focused;
  }, [focused, index, ready]);

  // Filtered-out dots dim rather than vanish, so the county keeps its shape while a search narrows.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !mapAlive(map)) return;
    const bySlug = new Map(markers?.map(m => [m.slug,m]));
    const labels: Record<string,string> = {};
    for (const entry of index) {
      const marker = bySlug.get(entry.slug);
      map.setFeatureState({ source: SOURCE, id: entry.slug }, {
        dim: markers !== null && !marker, partial: marker?.verified === false
      });
      const price = marker ? marker.price : entry.medianPrice;
      labels[entry.slug] = entry.name + (price ? "\n" + money(price) : "") + (marker?.verified === false ? " · incomplete" : "");
    }
    map.setFilter("names", markers ? ["in", ["get","slug"], ["literal", [...bySlug.keys()]]] : null);
    map.setLayoutProperty("names", "text-field", ["get", ["get", "slug"], ["literal", labels]]);
  }, [markers, index, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !mapAlive(map)) return;
    if (map.getLayer("selected")) map.setFilter("selected", ["==", ["get", "slug"], selected ?? ""]);
    if (map.getLayer("compared")) map.setFilter("compared", ["in", ["get", "slug"], ["literal", compareIds]]);
  }, [selected, compareIds, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !mapAlive(map)) return;
    const canvas = map.getCanvas();
    const slugAt = (event: MouseEvent): string | null => {
      if (!mapAlive(map)) return null;
      const rect = canvas.getBoundingClientRect();
      const hit = map.queryRenderedFeatures([event.clientX - rect.left, event.clientY - rect.top], { layers: ["dots", "names"] })[0];
      if (!hit) return null;
      const slug = String(hit.properties.slug);
      return map.getFeatureState({source:SOURCE,id:slug}).dim ? null : slug;
    };
    const onMove = (event: MouseEvent) => {
      if(event.buttons||map.isMoving())return;
      const slug = slugAt(event);
      handlers.current.onFocus(slug);
      canvas.style.cursor = slug ? "pointer" : "";
    };
    const onClick = (event: MouseEvent) => {
      const slug = slugAt(event);
      handlers.current.onSelect(slug);
    };
    // A double click is the deliberate open: it flies. A single click only selects.
    const onDouble = (event: MouseEvent) => {
      const slug = slugAt(event);
      if (slug) handlers.current.onOpen(slug);
    };
    const onLeave = () => handlers.current.onFocus(null);
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("click", onClick);
    canvas.addEventListener("dblclick", onDouble);
    canvas.addEventListener("mouseleave", onLeave);
    return () => {
      canvas.removeEventListener("mousemove", onMove);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("dblclick", onDouble);
      canvas.removeEventListener("mouseleave", onLeave);
    };
  }, [ready]);

  return <div ref={container} className="map map-live" aria-label={`Map of ${city.name} neighborhoods`} />;
}

/** The shared price legend, so the map and the list agree on what the colours mean. */
export function PriceLegend({ index }: { index: IndexEntry[] }) {
  const bands = useMemo(() => terciles(index.map((e) => e.medianPrice).filter((p) => p > 0)), [index]);
  return (
    <div className="legend">
      <span className="legend-item"><span className="swatch swatch-dot" style={{ background: "#7dd3fc" }} />Under {money(bands[0])}</span>
      <span className="legend-item"><span className="swatch swatch-dot" style={{ background: "#DCF763" }} />{money(bands[0])} to {money(bands[1])}</span>
      <span className="legend-item"><span className="swatch swatch-dot" style={{ background: "#fb7185" }} />Over {money(bands[1])}</span>
      <span className="legend-item">Dot size: sales in the last year</span>
    </div>
  );
}
