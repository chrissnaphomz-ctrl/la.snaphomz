/**
 * The selected home, marked on the map.
 *
 * A dot with a halo over the home's coordinates. The sibling PropertyParcel overlay asks the county
 * for the lot boundary; this component keeps the exact selected point visible. The dot follows the camera by writing its position
 * straight to the DOM inside the map's `move` event (the way Labels and SaleTeasers do), so it never
 * lags a drag or a wheel zoom, and React never re-renders for a camera frame.
 *
 * The panel covers part of the map — the right-hand side on a desktop, the bottom on a phone — so
 * the dot is kept inside the part of the map that is actually visible. When the home itself is under
 * the panel or the sheet, the dot is held at the edge of the visible area and turned into a pointer
 * towards it, rather than disappearing behind the surface.
 *
 * The dot is decorative (`aria-hidden`); the panel's heading and its "on the map" control say the
 * same thing in text, so a keyboard or screen-reader reader loses nothing.
 */

import type maplibregl from "maplibre-gl";
import { useEffect, useRef } from "react";
import { mapAlive, screenPoint } from "../map/MapScene";
import type { PropertyRecord } from "./types";

/** Fired by the panel's "on the map" control so the dot can flash where it is. */
export const PIN_PULSE_EVENT = "prop:pin-pulse";

/** How far inside the visible map area the dot is held. */
const PAD = 28;
/** The attribute the panel puts on its own surface, so the pin can find the part of the map it hides. */
const SURFACE = "[data-prop-surface], .nav-scrim .nav";

type Edge = "none" | "left" | "right" | "top" | "bottom";

/** The part of the map the panel does not cover, in container pixels. */
function visibleBox(map: maplibregl.Map): { left: number; top: number; right: number; bottom: number } {
  const width = map.getContainer().clientWidth;
  const height = map.getContainer().clientHeight;
  const box = { left: 0, top: 0, right: width, bottom: height };
  const surface = document.querySelector(SURFACE);
  if (!surface) return box;
  const rect = surface.getBoundingClientRect();
  const host = map.getContainer().getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return box;
  const left = rect.left - host.left;
  const top = rect.top - host.top;
  const right = rect.right - host.left;
  const bottom = rect.bottom - host.top;
  // Which side the surface is anchored to, by where its centre sits in the map: a panel on the right
  // half takes the right of the map, a sheet on the lower half takes the bottom. Comparing centres
  // rather than edges keeps the panel's own margins from deciding it.
  const centreX = (left + right) / 2;
  const centreY = (top + bottom) / 2;
  const onRight = centreX > width / 2 && left > width * 0.25;
  const onBottom = centreY > height / 2 && top > height * 0.15;
  if (onRight) box.right = Math.min(box.right, left);
  else if (onBottom) box.bottom = Math.min(box.bottom, top);
  // A surface that is neither (a centred dialog) covers the frame: hold the dot at the top of it.
  else box.bottom = Math.min(box.bottom, Math.max(top, PAD * 2));
  return box;
}

export function PropertyPin({ map, home }: { map: maplibregl.Map | null; home: PropertyRecord | null }) {
  const node = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = node.current;
    if (!map || !home || !element) return;

    let box=visibleBox(map);
    let host=map.getContainer().getBoundingClientRect();
    const place = () => {
      if (!mapAlive(map)) return;
      const point = screenPoint(map, [home.lon, home.lat]);
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        element.style.opacity = "0";
        return;
      }

      const minX = box.left + PAD;
      const maxX = Math.max(minX, box.right - PAD);
      const minY = box.top + PAD;
      const maxY = Math.max(minY, box.bottom - PAD);
      const x = Math.min(Math.max(point.x, minX), maxX);
      const y = Math.min(Math.max(point.y, minY), maxY);
      const edge: Edge =
        point.x < minX ? "left" : point.x > maxX ? "right" : point.y < minY ? "top" : point.y > maxY ? "bottom" : "none";
      // The pin is fixed to the viewport; the map's container is where its pixels are measured.

      element.style.transform = `translate(${(host.left + x).toFixed(1)}px, ${(host.top + y).toFixed(1)}px)`;
      element.style.opacity = "1";
      element.dataset.edge = edge;
      element.classList.toggle("is-off", edge !== "none");
    };

    place();
    map.on("move", place);
    const measure=()=>{
      if(!mapAlive(map))return;
      box=visibleBox(map);
      host=map.getContainer().getBoundingClientRect();
      place();
    };
    map.on("resize", measure);
    // The panel changes size (a sheet state, a resize) without the map moving; look again as it settles.
    const watch = window.setInterval(measure, 400);
    return () => {
      map.off("move", place);
      map.off("resize", measure);
      window.clearInterval(watch);
    };
  }, [map, home]);

  useEffect(() => {
    const element = node.current;
    if (!element) return;
    let timer = 0;
    const pulse = () => {
      element.classList.remove("is-pulse");
      // Restart the animation even when it is already running.
      void element.offsetWidth;
      element.classList.add("is-pulse");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => element.classList.remove("is-pulse"), 1400);
    };
    window.addEventListener(PIN_PULSE_EVENT, pulse);
    return () => {
      window.removeEventListener(PIN_PULSE_EVENT, pulse);
      window.clearTimeout(timer);
    };
  }, []);

  if (!home) return null;

  return (
    <div
      ref={node}
      className={`prop-pin ${home.status === "sold" ? "is-sold" : "is-sale"}`}
      data-edge="none"
      aria-hidden="true"
    >
      <span className="prop-pin-halo" />
      <span className="prop-pin-dot" /><span className="home-tag">Selected home<strong>{home.address||"This property"}</strong></span>
    </div>
  );
}
