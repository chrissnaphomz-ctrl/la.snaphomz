import {googleMaps} from "../navigation/service";
import { useEffect, useRef, useState } from "react";
import { saleKindName } from "../components/SaleTeasers";
import { money } from "../lib/format";
import { listingUrl } from "../links";
import { PARCEL_CREDIT, PARCEL_RANGE_MAX, PARCEL_YELLOW, parcelLines, type ParcelLayer } from "./parcels";
import { watchStill } from "./still";
import { drawHazards } from "./hazards3d";
import { clearPriceHeat, drawPriceHeat, type PriceHeatCell } from "./priceGrid3d";
import { clearStoryOverlays, drawStoryOverlays } from "./storyOverlays3d";
import type { Label } from "../story/chapters";
import type { HazardGeometry, Route } from "../types";
import type { RouteSummary } from "../features/contracts";
import { clearNavigationRoute3d, drawNavigationRoute3d } from "../navigation/Route3D";
import { mayApplyInitialCamera } from "./cameraOwnership";

/**
 * The look-around view: Google's photorealistic 3D mesh, opened on exactly the camera the
 * story is showing, free to scroll-zoom and drag, and handed back to the story on exit.
 * Needs VITE_GOOGLE_MAPS_KEY (Maps JavaScript API). Without it nothing here is reachable.
 */

export type ViewCamera = {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  /** Ground height at the centre, metres, so Google orbits the same point. */
  altitude: number;
  /** The map's own centre height, metres (terrain units): 0 for the story, the ground under a focused sale. */
  elevation?: number;
};

type GoogleCamera = { center: { lat: number; lng: number; altitude: number }; range: number; tilt: number; heading: number };

declare global {
  interface Window {
    google?: { maps: { importLibrary: (name: string) => Promise<Record<string, unknown>> } };
    __gmapsReady?: () => void;
  }
}

const KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY;
export const exploreAvailable = Boolean(KEY);

/**
 * Google's range (camera to centre, metres) that shows the same ground as MapLibre's view.
 * MapLibre's camera sits 1.5 viewport heights from the centre (36.87° vertical field of view);
 * Google's field of view is wider. 0.8 viewport heights matched the frame when the two were
 * toggled over each other at the dive's landing camera (tilt 60-64) over Glendale and over the
 * county-wide commute view: freeways, parks and ridge lines in the same screen positions.
 */
const CAMERA_HEIGHTS = 0.8;
const EQUATOR_METERS_PER_PIXEL = 156543.03392;

function metersPerPixel(lat: number, zoom: number): number {
  return (EQUATOR_METERS_PER_PIXEL * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
}

export function toGoogle(camera: ViewCamera, heightPx: number): GoogleCamera {
  return {
    center: { lat: camera.center[1], lng: camera.center[0], altitude: camera.altitude },
    range: CAMERA_HEIGHTS * heightPx * metersPerPixel(camera.center[1], camera.zoom),
    tilt: camera.pitch,
    heading: camera.bearing,
  };
}

export function fromGoogle(google: GoogleCamera, heightPx: number): ViewCamera {
  const mpp = google.range / (CAMERA_HEIGHTS * heightPx);
  const zoom = Math.log2((EQUATOR_METERS_PER_PIXEL * Math.cos((google.center.lat * Math.PI) / 180)) / mpp);
  return { center: [google.center.lng, google.center.lat], zoom, pitch: google.tilt, bearing: google.heading, altitude: google.center.altitude };
}

async function loadMaps3d(){
  const maps=await googleMaps();
  if(!maps)throw Error("Google Maps unavailable");
  return maps.importLibrary("maps3d");
}

/** Fetch the Google script while the story plays, so entering look-around only waits for tiles. */
export function preloadMaps3d(): void {
  if (KEY) loadMaps3d().catch(() => undefined);
}

type Map3D = HTMLElement &
  GoogleCamera & {
    gestureHandling: string;
    /** Cancels any camera move Google has started of its own accord. */
    stopCameraAnimation?(): void;
  };

/**
 * A home pinned to the mesh: authenticated active inventory or a non-interactive sold context row.
 */
export type Sale3D = {
  id: number;
  /** The property record this pin stands for, so a pin identifies its home without id arithmetic. */
  recordId: string;
  lon: number;
  lat: number;
  price: number;
  listing: string;
  address: string;
  beds: number;
  sqft: number;
  kind: number;
  /** "Apr 2026": the month it closed (sold) or was listed (for sale). */
  when: string;
  status: "sold" | "for sale";
  /** Only authenticated active listings can be selected or open a listing page. */
  interactive: boolean;
};

type Marker3D = HTMLElement & {
  position: { lat: number; lng: number; altitude: number };
  collisionPriority?: number;
  drawsWhenOccluded?: boolean;
  zIndex?: number;
};

/** The feed is capped at 50 live homes; every one of them must have a marker. */
export const HOME_PIN_LIMIT = 50;
const SOLD_CONTEXT_LIMIT = 10;

/**
 * Google's vertical field of view. Fitted against where it drew sixteen pins over Glendale at a
 * 1.5 km range and 60° tilt: with this value and the terrain heights, the pinhole model below lands
 * within 6 px of every pin.
 */
const FOV_DEG = 35;
/** A pin's anchor sits on the mesh, a few metres above the terrain model's ground. */
const PIN_LIFT = 5;
const PIN_COLOURS: Record<Sale3D["status"], string> = { sold: "#fb923c", "for sale": "#dcf763" };
/**
 * Each home is a price chip: a rounded box with a tail down to the roof, drawn as an SVG image so
 * the price is bold and lit, while Google still places it, keeps it the same size at any distance
 * and hides it behind hills like any marker. Sizes in css px; the chip's tail tip is the anchor.
 */
const CHIP_H = 46;
const CHIP_TAIL = 12;
const CHIP_PAD = 24;
const CHIP_CHAR = 9.6;
/** Resting marker: a price pill, narrower than the lit chip so fifty of them still read as a market. */
const BADGE_H = 32;
const BADGE_TAIL = 10;
function badgeWidth(text: string): number {
  return Math.max(70, Math.round(text.length * 10) + 22);
}
/** How far outside the chip's box a pointer still counts as on it. */
const CHIP_SLACK = 3;
/** How far the view must move before the pins are picked again for the new area, metres. */
const REPICK_M = 700;
/** How far above the terrain model a home's roof may put its chip on the mesh, metres. */
const MESH_SLACK_M = 10;
/** The close-up a picked home gets: the same frame a story dot's zoom lands on, metres and degrees. */
const FOCUS_RANGE = 240;
const FOCUS_TILT = 58;
/**
 * Address search should still identify the exact property without finishing at roof level. Keep
 * enough of the surrounding blocks in frame to orient the reader while the selected pin stays clear.
 */
const ADDRESS_FOCUS_RANGE = 560;
/** Start close enough that the address flight reads as a glide, not an extreme aerial dive. */
const ADDRESS_START_RANGE = 24_000;
/** A nearby destination lands in a readable district-scale frame, never a roof-level close-up. */
const DESTINATION_FOCUS_RANGE = 1_600;
const DESTINATION_FOCUS_MS = 2_200;
/**
 * If MapLibre has no elevation for a searched point, its `0` altitude may be hundreds of metres
 * below Google's mesh. This minimum keeps the camera safely above unknown terrain instead of
 * letting a close tilted view pass underground into Google's black/gray invalid frame.
 */
const UNVERIFIED_GROUND_RANGE = 3_500;
/**
 * The range the approach settles on before the last pull in. A picked home is approached in two
 * steps — the roofline, then the house — so the reader sees the zoom happen instead of arriving.
 */
const APPROACH_RANGE = 800;
/** Keep an address flight above the neighborhood until its final descent to the selected pin. */
const ADDRESS_APPROACH_RANGE = 4_000;
/**
 * How long the whole approach runs, ms, and how much of it the first step takes. Long on purpose: a
 * flight a reader can follow says where the camera went, where a short one is a cut.
 */
const FLY_MS = 3200;
/** Address search is the deliberate entrance to 3D, so give that approach more room to breathe. */
const ADDRESS_FLY_MS = 8500;
const APPROACH_SHARE = 0.58;
/** A home geocoded onto the street still lights the lot whose edge is within this many metres. */
const PIN_LOT_REACH = 25;

function chipWidth(text: string, status: Sale3D["status"], selected = false): number {
  const statusText = selected ? "YOUR PROPERTY" : status === "for sale" ? "FOR SALE" : "SOLD";
  return Math.max(92, CHIP_PAD + Math.max(text.length * CHIP_CHAR, statusText.length * 6.5));
}

function chipImage(text: string, status: Sale3D["status"], hot: boolean, selected = false, band = PIN_COLOURS[status]): string {
  // The band colour sets the border, tail and lit fill, so a chip reads as its price band. Status
  // stays in the shape and the label, so a sold home still looks different from a listing.
  const colour = band;
  const forSale = status === "for sale";
  const statusText = selected ? "YOUR PROPERTY" : forSale ? "FOR SALE" : "SOLD";
  if (!hot && !selected) {
    // Both statuses share one dark badge with the price in the status colour, the way the sold
    // markers already read, so the map is calm and the price stays the bright thing on it.
    const w = badgeWidth(text);
    const fill = "#10192b";
    const ink = forSale ? "#dcf763" : "#fdba74";
    const shape = `<rect x="1" y="1" width="${w - 2}" height="${BADGE_H - 2}" rx="7" fill="${fill}" stroke="${colour}" stroke-width="2"/>`;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${BADGE_H + BADGE_TAIL}" viewBox="0 0 ${w} ${BADGE_H + BADGE_TAIL}">` +
      shape +
      `<path d="M${w / 2 - 4} ${BADGE_H - 1} L${w / 2} ${BADGE_H + BADGE_TAIL - 1} L${w / 2 + 4} ${BADGE_H - 1}Z" fill="${colour}"/>` +
      `<text x="${w / 2}" y="21" text-anchor="middle" font-family="Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-size="14" font-weight="800" fill="${ink}">${text}</text>` +
      `</svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  const w = chipWidth(text, status, selected);
  const h = CHIP_H;
  // The lit and selected chip keeps the same dark fill and lime border as the resting one: only the
  // weight and the label change, so the badge never swaps to a bright block when it is under the pointer.
  const fill = "#10192b";
  const primary = forSale ? "#dcf763" : "#fdba74";
  const secondary = forSale ? "#a3b84a" : "#c98a4b";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h + CHIP_TAIL}" viewBox="0 0 ${w} ${h + CHIP_TAIL}">` +
    `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="7" fill="${fill}" stroke="${selected ? "#ffffff" : colour}" stroke-width="${hot || selected ? 3 : 2}"/>` +
    `<path d="M${w / 2 - 5} ${h - 1.5} L${w / 2} ${h + CHIP_TAIL - 1} L${w / 2 + 5} ${h - 1.5} Z" fill="${colour}"/>` +
    `<text x="${w / 2}" y="16" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="10" letter-spacing="1.2" fill="${secondary}">${statusText}</text>` +
    `<text x="${w / 2}" y="35" text-anchor="middle" font-family="Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-weight="800" font-size="15" fill="${primary}">${text}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** The marker's graphic. Google only reads a template once, so a change is a new template. */
function chipTemplate(sale: Sale3D, hot: boolean, selected = false): HTMLTemplateElement {
  const template = document.createElement("template");
  const image = document.createElement("img");
  image.src = chipImage(money(sale.price), sale.status, hot, selected);
  image.alt = "";
  template.content.append(image);
  return template;
}

/**
 * Screen position of a world point under Google's camera, which is a pinhole `range` metres behind
 * the centre, tilted off the nadir by `tilt` and turned to `heading`. Google draws its markers in
 * WebGL and reports nothing about where, so this is how a pointer finds a pin.
 */
type Frame = { cam: GoogleCamera; width: number; height: number; f: number[]; P: number[]; r: number[]; u: number[]; k: number; mlat: number; mlon: number };

function cameraFrame(cam: GoogleCamera, width: number, height: number): Frame {
  const t = (cam.tilt * Math.PI) / 180;
  const h = (cam.heading * Math.PI) / 180;
  // The view direction, the camera's place, and its right and up axes, in metres east/north/up of the centre.
  const f = [Math.sin(h) * Math.sin(t), Math.cos(h) * Math.sin(t), -Math.cos(t)];
  const P = [-cam.range * f[0], -cam.range * f[1], cam.center.altitude - cam.range * f[2]];
  const r = [Math.cos(h), -Math.sin(h), 0];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const k = height / 2 / Math.tan(((FOV_DEG / 2) * Math.PI) / 180);
  return { cam, width, height, f, P, r, u, k, mlat: 110540, mlon: 111320 * Math.cos((cam.center.lat * Math.PI) / 180) };
}

function projector(cam: GoogleCamera, width: number, height: number): (lon: number, lat: number, alt: number) => { x: number; y: number } | null {
  const { f, P, r, u, k, mlat, mlon } = cameraFrame(cam, width, height);
  return (lon, lat, alt) => {
    const v = [(lon - cam.center.lng) * mlon - P[0], (lat - cam.center.lat) * mlat - P[1], alt - P[2]];
    const depth = v[0] * f[0] + v[1] * f[1] + v[2] * f[2];
    if (depth < 1) return null;
    return {
      x: width / 2 + ((v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / depth) * k,
      y: height / 2 - ((v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / depth) * k,
    };
  };
}

function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lon: number }): number {
  const dx = (b.lon - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  const dy = (b.lat - a.lat) * 110540;
  return Math.hypot(dx, dy);
}

/**
 * The ground under a screen point: the ray through the pixel, marched out from the camera until it
 * drops below the terrain model, then narrowed down. Google reports nothing about what is under the
 * pointer, so this is how a pointer finds a lot.
 */
function groundUnder(frame: Frame, x: number, y: number, groundAt: (lon: number, lat: number) => number | null): { lon: number; lat: number } | null {
  const { cam, width, height, f, P, r, u, k, mlat, mlon } = frame;
  const sx = (x - width / 2) / k;
  const sy = (height / 2 - y) / k;
  const d = [f[0] + sx * r[0] + sy * u[0], f[1] + sx * r[1] + sy * u[1], f[2] + sx * r[2] + sy * u[2]];
  if (d[2] >= 0) return null; // above the horizon
  const place = (s: number) => ({ lon: cam.center.lng + (P[0] + d[0] * s) / mlon, lat: cam.center.lat + (P[1] + d[1] * s) / mlat, alt: P[2] + d[2] * s });
  const below = (s: number): boolean | null => {
    const at = place(s);
    const ground = groundAt(at.lon, at.lat);
    return ground == null ? null : at.alt <= ground;
  };
  const step = Math.max(4, cam.range / 120);
  for (let s = step; s < cam.range * 4; s += step) {
    const hit = below(s);
    if (hit === null) return null;
    if (!hit) continue;
    let lo = s - step;
    let hi = s;
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) / 2;
      if (below(mid) === false) lo = mid;
      else hi = mid;
    }
    const at = place(hi);
    return { lon: at.lon, lat: at.lat };
  }
  return null;
}

function el(className: string, text: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  node.textContent = text;
  return node;
}

/** The card over a pin: status and month, price, address, the facts, and the listing when there is one. */
function fillCard(card: HTMLElement, sale: Sale3D): void {
  card.replaceChildren();
  card.classList.toggle("is-sale", sale.status === "for sale");
  card.append(el(`sale-tip-status is-${sale.status === "sold" ? "sold" : "sale"}`, sale.status === "sold" ? `Sold · ${sale.when}` : `For sale · ${sale.when}`));
  card.append(el("sale-tip-price", money(sale.price)));
  if (sale.address) card.append(el("sale-tip-address", sale.address));
  const facts = [sale.beds > 0 ? `${sale.beds} bd` : "", sale.sqft > 0 ? `${sale.sqft.toLocaleString()} sqft` : "", saleKindName(sale.kind)].filter(Boolean);
  card.append(el("sale-tip-meta", facts.join(" · ")));
  if (sale.listing) {
    const link = document.createElement("a");
    link.className = "sale-tip-hint";
    link.href = listingUrl(sale.listing);
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "Open the listing on Snaphomz ↗";
    card.append(link);
  }
}

type PinLayer = { destroy(): void; setFocused(id: number | null): void; flyTo(sale: Sale3D): void };

/**
 * What the backdrop is doing with a picked home. `id` is the app's focused sale, `flying` marks the
 * moment the mesh is ours and the story must not write it, and `picked` remembers which pin was
 * clicked so a second click on that same pin means the listing.
 */
type Focus = { id: number | null; flying: boolean; picked: number | null };

/** An in-flight camera flight, and the way to drop it when another pick takes over. */
type Flight = { stop(): void };

/** Ease in and out: slow to leave, quickest halfway, slow to arrive. */
function easeInOut(k: number): number {
  return k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
}

/** Camera `k` of the way from `a` to `b`, turning the short way round in heading. */
function tweenCamera(a: GoogleCamera, b: GoogleCamera, k: number): GoogleCamera {
  const turn = ((b.heading - a.heading + 540) % 360) - 180;
  return {
    center: {
      lat: a.center.lat + (b.center.lat - a.center.lat) * k,
      lng: a.center.lng + (b.center.lng - a.center.lng) * k,
      altitude: a.center.altitude + (b.center.altitude - a.center.altitude) * k,
    },
    range: a.range + (b.range - a.range) * k,
    tilt: a.tilt + (b.tilt - a.tilt) * k,
    heading: a.heading + turn * k,
  };
}

/**
 * The approach, in two steps: the camera comes down to the roofline at APPROACH_RANGE, then pulls
 * the rest of the way onto the house. `share` is the part of FLY_MS each step takes. Two steps rather
 * than one long move, so the reader sees the camera choose the house it is going to. The roofline is
 * never further out than the camera already is, so a close start does not first zoom out.
 */
function approachLegs(start: GoogleCamera, end: GoogleCamera, approachRange = APPROACH_RANGE): { to: GoogleCamera; share: number }[] {
  const roof = Math.max(end.range, Math.min(start.range, approachRange));
  return [
    { to: { ...tweenCamera(start, end, APPROACH_SHARE), range: roof }, share: APPROACH_SHARE },
    { to: end, share: 1 - APPROACH_SHARE },
  ];
}

/**
 * Take the mesh down to a home along `approachLegs`, FLY_MS in all, each step eased in and out so the
 * zoom reads as a move rather than a cut. Driven a frame at a time rather than handed to Google's own
 * camera flight: that one runs straight through to its end camera, so a two-step approach given to it
 * arrives in one jump and the roofline stop is never seen. Setting the camera each frame is the only
 * way to make both steps visible. `onLand` marks the end.
 */
function flyToHome(map3d: Map3D, end: GoogleCamera, alive: () => boolean, onLand: () => void, durationMs = FLY_MS, approachRange = APPROACH_RANGE): Flight {
  map3d.stopCameraAnimation?.();
  const from = map3d.center;
  if (!from) {
    onLand();
    return { stop: () => undefined };
  }
  const start: GoogleCamera = {
    center: { lat: from.lat, lng: from.lng, altitude: from.altitude ?? 0 },
    range: map3d.range,
    tilt: map3d.tilt,
    heading: map3d.heading,
  };
  const legs = approachLegs(start, end, approachRange);
  const began = performance.now();
  let index = 0;
  let legFrom = start;
  let legStart = 0;
  let frame = 0;
  let stopped = false;
  const step = () => {
    if (stopped || !alive()) return;
    const leg = legs[index];
    const legMs = durationMs * leg.share;
    const k = Math.min(1, (performance.now() - began - legStart) / legMs);
    const at = tweenCamera(legFrom, leg.to, easeInOut(k));
    map3d.center = at.center;
    map3d.range = at.range;
    map3d.tilt = at.tilt;
    map3d.heading = at.heading;
    if (k < 1) {
      frame = requestAnimationFrame(step);
    } else if (index + 1 < legs.length) {
      // The next step starts from exactly where this one landed, and its clock starts now, so the two
      // join without a jolt even if a slow frame overshot this one's end.
      index += 1;
      legFrom = leg.to;
      legStart = performance.now() - began;
      frame = requestAnimationFrame(step);
    } else {
      frame = 0;
      stopped = true;
      onLand();
    }
  };
  frame = requestAnimationFrame(step);
  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

/**
 * The homes as price chips on Google's mesh, with a card that follows the pointer onto a chip.
 * Google's 3D markers only report clicks, so the hover is ours: every frame the chips are projected
 * through the camera model above and the pointer is matched to the chip it is inside. The chip
 * under the pointer lights up, and so does its lot. A click on a chip opens its listing; a tap (no
 * hover) pins the card, whose link opens the listing. Every live listing is kept (up to the feed's
 * HOME_PIN_LIMIT cap), with a smaller separate sample of nearby sold records for market context.
 * That set is mounted once and never replaced during a pan, so every banner remains attached to the
 * same home for the life of the 3D scene.
 *
 * `through` is the story backdrop, where the mesh takes no pointer input at all so the page keeps
 * its wheel, its text and its buttons. There the same pointer is read from the page and a point the
 * story's own chrome covers is left to that chrome, so only a chip under the pointer answers. On the
 * backdrop a click is a two-step: the first flies the mesh down to the home and lets the app open
 * its panel, the second on that same home opens the listing.
 */
async function pinSales(
  map3d: Map3D,
  lib: Record<string, unknown>,
  sales: Sale3D[],
  groundAt: (lon: number, lat: number) => number | null,
  host: HTMLElement,
  card: HTMLElement,
  parcels: ParcelLayer | null,
  alive: () => boolean,
  through = false,
  focus?: Focus,
  pickHandler?: () => ((sale: Sale3D) => void) | undefined,
  picksEnabled = true,
  onFocusSettled?: () => void,
): Promise<PinLayer | null> {
  if (sales.length === 0 || !window.google) return null;
  const Marker = lib.Marker3DElement as new (options: Record<string, unknown>) => Marker3D;
  const AltitudeMode = lib.AltitudeMode as Record<string, string>;
  const markerLib = await window.google.maps.importLibrary("marker");
  if (!alive()) return null;
  const onMesh = AltitudeMode.RELATIVE_TO_MESH ?? AltitudeMode.CLAMP_TO_GROUND;
  // The pointer projection knows about every mounted listing but Google does not expose which
  // optional markers it hid after collision resolution. Requiring the marker keeps the visual and
  // interactive layers honest: if a listing can produce a card, its marker is visible.
  const collision = (markerLib.CollisionBehavior as Record<string, string> | undefined)?.REQUIRED ?? "REQUIRED";

  const shown = new Map<number, { marker: Marker3D; sale: Sale3D; alt: number; half: number }>();
  /** Where the pins currently mounted were picked for, so a far pan re-picks for the new view. */
  let pickedFor = { lat: 0, lng: 0 };
  let lit: Sale3D | null = null;
  let focusedMarkerId = focus?.id ?? focus?.picked ?? null;
  const paintMarker = (id: number | null) => {
    if (id === null) return;
    const entry = shown.get(id);
    if (!entry) return;
    const selected = id === focusedMarkerId;
    const hot = id === lit?.id;
    entry.marker.querySelector("template")?.replaceWith(chipTemplate(entry.sale, hot, selected));
    entry.marker.zIndex = selected ? 1000 : entry.sale.status === "for sale" ? 2 : 1;
    entry.marker.collisionPriority = selected ? 1000 : entry.sale.status === "for sale" ? 2 : 1;
    entry.marker.drawsWhenOccluded = true;
    entry.marker.dataset.focused = selected ? "true" : "false";
    entry.marker.dataset.propertyPin = selected ? "true" : "false";
  };
  const setFocused = (id: number | null) => {
    const previous = focusedMarkerId;
    focusedMarkerId = id;
    paintMarker(previous);
    paintMarker(id);
  };
  const endFocus = () => {
    if (focus) focus.flying = false;
  };
  let flight: Flight | null = null;

  /** Put one pin on the mesh. Called for the mounted set, and again for a home a search asked for. */
  const mountOne = (sale: Sale3D) => {
    if (shown.has(sale.id)) return;
    const centre = map3d.center;
    if (!centre) return;
    const selected = sale.id === focusedMarkerId;
    const marker = new Marker({
      position: { lat: sale.lat, lng: sale.lon, altitude: 0 },
      altitudeMode: onMesh,
      extruded: false,
      sizePreserved: true,
      collisionBehavior: collision,
      collisionPriority: selected ? 1000 : sale.status === "for sale" ? 2 : 1,
      drawsWhenOccluded: true,
      zIndex: selected ? 1000 : sale.status === "for sale" ? 2 : 1,
    });
    marker.dataset.listingStatus = sale.status;
    marker.dataset.listingId = String(sale.id);
    marker.setAttribute("aria-label", `${sale.status === "for sale" ? "For sale" : "Sold"} ${money(sale.price)}${sale.address ? ` at ${sale.address}` : ""}`);
    marker.dataset.focused = selected ? "true" : "false";
    marker.dataset.propertyPin = selected ? "true" : "false";
    marker.append(chipTemplate(sale, false, selected));
    map3d.append(marker);
    shown.set(sale.id, { marker, sale, alt: (groundAt(sale.lon, sale.lat) ?? centre.altitude) + PIN_LIFT, half: badgeWidth(money(sale.price)) / 2 + CHIP_SLACK });
  };

  /** The camera flight onto a home, handed to whoever asked for it when it lands. */
  const approach = (sale: Sale3D, onLand: () => void, durationMs = FLY_MS, finalRange = FOCUS_RANGE, approachRange = APPROACH_RANGE) => {
    flight?.stop();
    const ground = groundAt(sale.lon, sale.lat);
    const verifiedGround = ground !== null;
    flight = flyToHome(
      map3d,
      {
        center: { lat: sale.lat, lng: sale.lon, altitude: (ground ?? 0) + PIN_LIFT },
        range: verifiedGround ? finalRange : Math.max(finalRange, UNVERIFIED_GROUND_RANGE),
        tilt: verifiedGround ? FOCUS_TILT : 45,
        heading: map3d.heading,
      },
      alive,
      () => {
        flight = null;
        // Keep the final camera pose locked while React opens the panel, then hand the selection to
        // the app. The full 3.2-second approach stays unobstructed and easy to follow.
        endFocus();
        onLand();
      },
      durationMs,
      approachRange,
    );
  };

  /** The ground the camera can see, in lon/lat, so coverage is judged on what the reader sees. */
  const frameBounds = (mesh: Map3D): { west: number; east: number; south: number; north: number } | null => {
    const centre = mesh.center;
    if (!centre) return null;
    const width = host.clientWidth;
    const height = host.clientHeight;
    const frame = cameraFrame({ center: centre, range: mesh.range, tilt: mesh.tilt, heading: mesh.heading }, width, height);
    const corners = [groundUnder(frame, 0, 0, groundAt), groundUnder(frame, width, 0, groundAt), groundUnder(frame, 0, height, groundAt), groundUnder(frame, width, height, groundAt)];
    const lons = corners.filter((p): p is { lon: number; lat: number } => Boolean(p)).map((p) => p.lon);
    const lats = corners.filter((p): p is { lon: number; lat: number } => Boolean(p)).map((p) => p.lat);
    // A steep tilt can put a corner behind the camera and past the horizon, so only the corners that
    // landed on real ground define the frame. Two is enough to name a span.
    if (lons.length < 2 || lats.length < 2) return null;
    return { west: Math.min(...lons), east: Math.max(...lons), south: Math.min(...lats), north: Math.max(...lats) };
  };

  /**
   * Choose the pins that cover the frame. The bounds are cut into a grid and each cell gives one
   * home, so the pins reach the edges of what the reader sees instead of clumping where the listings
   * happen to be densest. `pool` is already ranked, so the first home in a cell wins it.
   */
  const takeCovering = (pool: Sale3D[], limit: number, bounds: { west: number; east: number; south: number; north: number }): Sale3D[] => {
    const columns = Math.max(2, Math.round(Math.sqrt(limit * 1.4)));
    const rows = Math.max(2, Math.round(limit / columns));
    const cells = new Map<string, { sale: Sale3D; reach: number }>();
    for (const sale of pool) {
      if (sale.lon < bounds.west || sale.lon > bounds.east || sale.lat < bounds.south || sale.lat > bounds.north) continue;
      const cx = Math.min(columns - 1, Math.floor(((sale.lon - bounds.west) / Math.max(1e-9, bounds.east - bounds.west)) * columns));
      const cy = Math.min(rows - 1, Math.floor(((sale.lat - bounds.south) / Math.max(1e-9, bounds.north - bounds.south)) * rows));
      const key = `${cx}:${cy}`;
      // A cell keeps the home nearest its own centre, so pins sit inside their cell rather than on its edge.
      const centreLon = bounds.west + ((cx + 0.5) / columns) * (bounds.east - bounds.west);
      const centreLat = bounds.south + ((cy + 0.5) / rows) * (bounds.north - bounds.south);
      const reach = Math.hypot((sale.lon - centreLon) * Math.cos((sale.lat * Math.PI) / 180), sale.lat - centreLat);
      const current = cells.get(key);
      if (!current || reach < current.reach) cells.set(key, { sale, reach });
    }
    // Most spread-out cells first, so a crowded edge does not starve the far side of the frame.
    const chosen = [...cells.values()].sort((a, b) => a.reach - b.reach).map((cell) => cell.sale).slice(0, limit);
    if (chosen.length >= limit) return chosen;
    // Fewer filled cells than slots (a sparse neighbourhood): fill the rest from the pool in frame.
    for (const sale of pool) {
      if (chosen.length >= limit) break;
      if (sale.lon < bounds.west || sale.lon > bounds.east || sale.lat < bounds.south || sale.lat > bounds.north) continue;
      if (!chosen.includes(sale)) chosen.push(sale);
    }
    return chosen;
  };

  const refresh = () => {
    const centre = map3d.center;
    if (!alive() || !centre) return;
    // Once mounted, markers stay on the exact same homes until the camera moves to a new area. The
    // view is re-picked only when its centre has travelled far enough that the old pins no longer
    // cover the frame; a small pan keeps the pins where they are.
    const bounds = frameBounds(map3d);
    if (shown.size > 0) {
      if (!bounds) return;
      const moved = Math.hypot(
        (centre.lng - pickedFor.lng) * 111_320 * Math.cos((centre.lat * Math.PI) / 180),
        (centre.lat - pickedFor.lat) * 110_540,
      );
      if (moved < REPICK_M) return;
      for (const { marker } of shown.values()) marker.remove();
      shown.clear();
    }
    pickedFor = { lat: centre.lat, lng: centre.lng };
    const ranked = sales
      .map((sale) => ({ sale, distance: metresBetween(centre, sale) }))
      .sort((a, b) => a.distance - b.distance);
    // The 50-slot cap belongs to live inventory. Sold records are a separate context layer and must
    // never displace a home advertised by the inventory count or property browser.
    const area = bounds ?? { west: centre.lng - 0.02, east: centre.lng + 0.02, south: centre.lat - 0.02, north: centre.lat + 0.02 };
    const forSale = takeCovering(ranked.filter(({ sale }) => sale.status === "for sale").map(({ sale }) => sale), HOME_PIN_LIMIT, area);
    // The sold markers sit beside the for-sale ones, never out on their own: a sold home is context
    // for a listing next to it, so each is picked from the homes nearest a chosen for-sale pin first.
    const soldRanked = sales
      .filter((sale) => sale.status === "sold")
      .map((sale) => {
        // The nearest chosen listing, not the average: a sold home next to one listing is the point.
        const near = forSale.reduce((best, listing) => {
          const dx = (listing.lon - sale.lon) * 111_320 * Math.cos((sale.lat * Math.PI) / 180);
          const dy = (listing.lat - sale.lat) * 110_540;
          return Math.min(best, Math.hypot(dx, dy));
        }, Infinity);
        return { sale, near };
      })
      .sort((a, b) => a.near - b.near)
      .map(({ sale }) => sale);
    const sold = takeCovering(soldRanked, SOLD_CONTEXT_LIMIT, area);
    const nearest = [...forSale, ...sold].map((sale) => ({ sale, distance: metresBetween(centre, sale) })).sort((a, b) => a.distance - b.distance);
    // Never discard the home currently being approached or shown, even if the camera reports a
    // transient centre while settling at the end of the flight.
    const focusedId = focusedMarkerId;
    if (focusedId !== null && !nearest.some(({ sale }) => sale.id === focusedId)) {
      const focused = sales.find((sale) => sale.id === focusedId);
      if (focused) nearest.push({ sale: focused, distance: 0 });
    }
    for (const { sale } of nearest) mountOne(sale);
    parcels?.ensure(nearest.map(({ sale }) => ({ lon: sale.lon, lat: sale.lat })));
  };
  const onSteady = (event: Event) => {
    if ((event as Event & { isSteady?: boolean }).isSteady) refresh();
  };
  map3d.addEventListener("gmp-steadychange", onSteady);
  const stopWatching = watchStill(map3d, alive, refresh);
  const destroyVisuals = () => {
    stopWatching();
    map3d.removeEventListener("gmp-steadychange", onSteady);
    for (const { marker } of shown.values()) marker.remove();
    shown.clear();
  };

  // Start pre-renders the exact same mesh markers but leaves them inert. This keeps the first frame
  // informative without installing the page-wide pointer projection that previously exposed a
  // blank satellite interaction surface over the hero. An address search is the one thing that still
  // moves the mesh from here, so it gets its own pin and its own flight.
  if (!picksEnabled) {
    /**
     * Take the mesh to a searched home from the inert Start chapter. Focus claims camera ownership
     * before the tween begins, so neither delayed startup nor the story follow loop can overwrite it.
     */
    const flyToInert = (sale: Sale3D) => {
      setFocused(sale.id);
      mountOne(sale);
      if (focus) {
        focus.id = sale.id;
        focus.flying = true;
      }
      approach(sale, () => onFocusSettled?.(), ADDRESS_FLY_MS, ADDRESS_FOCUS_RANGE, ADDRESS_APPROACH_RANGE);
    };
    return {
      setFocused,
      flyTo: flyToInert,
      destroy() {
        flight?.stop();
        flight = null;
        endFocus();
        destroyVisuals();
      },
    };
  }

  // The hover: the pointer's place, the pin under it, and (after a tap) the pin whose card stays.
  let pointer: { x: number; y: number } | null = null;
  let hover: Sale3D | null = null;
  let pinned: Sale3D | null = null;
  let down: { x: number; y: number; touch: boolean } | null = null;
  let frame = 0;
  let groundKey = "";

  /**
   * Take the mesh to a home the app named rather than a pin the reader clicked. An address search
   * lands on a house that is usually outside the nearest-fifty set, so its pin is mounted here.
   * No pick handler: the app has already opened the home by the time this is asked for it.
   */
  const flyToPin = (sale: Sale3D) => {
    if (!map3d.center) return;
    // Focus first, so the pin mounts already drawn as the selected one.
    setFocused(sale.id);
    mountOne(sale);
    if (focus) focus.id = sale.id;
    approach(sale, () => onFocusSettled?.());
  };
  /**
   * A click on a chip. The first click on a home flies the mesh down to it and hands it to the app,
   * which opens the property panel; a second click on the same home opens its listing. The story's
   * backdrop only: over the free 3D view there is no panel to open, so a click keeps opening the
   * listing as it always has.
   */
  const pickPin = (sale: Sale3D) => {
    if (!sale.interactive) return;
    const onPick = pickHandler?.();
    if (!focus || !onPick) {
      if (sale.listing) window.open(listingUrl(sale.listing), "_blank", "noopener");
      return;
    }
    // The home the panel is already showing: the app's own focus when it has taken the pick, and
    // otherwise the pin this backdrop last clicked, until the app clears it.
    const isFocused = focus.id !== null ? focus.id === sale.id : focus.picked === sale.id;
    if (isFocused) {
      if (sale.listing) window.open(listingUrl(sale.listing), "_blank", "noopener");
      return;
    }
    focus.picked = sale.id;
    focus.flying = true;
    setFocused(sale.id);
    approach(sale, () => {
      focus.id = sale.id;
      onPick(sale);
    });
  };
  const currentProjector = () => {
    const centre = map3d.center;
    return centre ? projector({ center: centre, range: map3d.range, tilt: map3d.tilt, heading: map3d.heading }, host.clientWidth, host.clientHeight) : null;
  };
  /**
   * The chip under a screen point: inside its box (plus slack), the nearest box centre wins.
   *
   * Google anchors a Marker3DElement by the tip of its tail — the docs call `position` "the
   * location of the tip of the marker" — and it plants that tip on the *mesh*, which carries roofs
   * and trees that the terrain model under it does not. So the drawn chip always sits some pixels
   * ABOVE the projected terrain point, never below it. The pick box follows that: it runs from the
   * tail tip up past the whole chip, and the roof allowance is added on the top only.
   *
   * Centring the box on the terrain point instead (the previous shape) put it half a roof too low,
   * which missed the chip's upper edge and claimed empty ground below it — hovering the chip did
   * nothing while hovering the street under it lit the pin.
   */
  const pick = (at: { x: number; y: number }, slack = 0): Sale3D | null => {
    const project = currentProjector();
    if (!project) return null;
    const focal = host.clientHeight / 2 / Math.tan(((FOV_DEG / 2) * Math.PI) / 180);
    // How far a roof may lift the chip off the terrain, in pixels at this range. The cap only keeps
    // a roof-level view from turning the whole frame into one pin's target.
    const slackY = Math.min(120, Math.max(CHIP_SLACK, (focal * MESH_SLACK_M) / map3d.range));
    let best: Sale3D | null = null;
    let bestGap = Infinity;
    for (const entry of shown.values()) {
      const tip = project(entry.sale.lon, entry.sale.lat, entry.alt);
      if (!tip) continue;
      const dx = Math.abs(tip.x - at.x);
      if (dx > entry.half + slack) continue;
      // The union of every place the chip can be: tail tip down at the terrain, chip top a roof up.
      const top = tip.y - BADGE_TAIL - BADGE_H - slackY;
      const bottom = tip.y;
      if (at.y < top - slack || at.y > bottom + slack) continue;
      const gap = Math.hypot(dx, at.y - (top + bottom) / 2);
      if (gap < bestGap) {
        bestGap = gap;
        best = entry.sale;
      }
    }
    return best;
  };
  /** The chip the pointer means: on the backdrop, a chip the story's chrome covers is not the pointer's. */
  const chipAt = (at: { x: number; y: number }, slack = 0): Sale3D | null => {
    const sale = pick(at, slack);
    return sale && !isTaken(at) ? sale : null;
  };
  /** The chip with the card lights up, and so does its lot. */
  const light = (sale: Sale3D | null) => {
    if (sale === lit) return;
    const previous = lit?.id ?? null;
    lit = sale;
    paintMarker(previous);
    paintMarker(sale?.id ?? null);
    parcels?.highlight(sale ? { lon: sale.lon, lat: sale.lat } : null, PARCEL_YELLOW, PIN_LOT_REACH);
  };
  // Where the pointer is read from. Over the mesh the map holds it. On the story backdrop the mesh
  // stays inert (see `.explore.backdrop`), so the page keeps its wheel, its text and its own buttons;
  // the pointer is read from the page instead and the point is hit-tested from the outside, so only
  // a point the story's chrome does not cover can belong to a chip.
  const surface: EventTarget = through ? window : host;
  const cursorOn = (through ? document.documentElement : host).style;
  /**
   * True when the point is the page itself with nothing of the story's on it. Only a backdrop needs
   * this: its mesh takes no pointer input, so a hover and a click there are matched to a chip by hand,
   * and the story's own buttons and panels must keep what is theirs. Its text stays clickable-looking
   * but is pointer-transparent on purpose (it lets the map through), so it is not in the way here.
   */
  const isBarePage = (target: EventTarget | null): boolean => {
    if (!through) return true;
    return (
      target === document.body ||
      target === document.documentElement ||
      (target instanceof Element &&
        (target.id === "root" ||
          target.tagName === "GMP-MAP-3D" ||
          target.classList.contains("explore-map")))
    );
  };
  const onCardAt = (at: { x: number; y: number }): boolean => {
    if (!through) return false;
    const top = document.elementFromPoint(at.x, at.y);
    return Boolean(top && card.contains(top));
  };
  /** True when the point belongs to the story rather than to the page and its pins. */
  const isTaken = (at: { x: number; y: number }): boolean => {
    if (!through) return false;
    const top = document.elementFromPoint(at.x, at.y);
    // Nothing there, or the pin's own card: ours either way.
    if (!top || card.contains(top)) return false;
    return !isBarePage(top) && !host.contains(top);
  };
  const show = (sale: Sale3D | null, keep: boolean) => {
    const was = pinned ?? hover;
    if (keep) pinned = sale;
    else hover = sale;
    const now = pinned ?? hover;
    if (now !== was) {
      if (now) fillCard(card, now);
      card.classList.toggle("show", now !== null);
    }
    card.classList.toggle("pinned", pinned !== null);
    cursorOn.cursor = hover?.interactive ? "pointer" : "";
    light(now);
  };
  const tick = () => {
    if (!alive()) return;
    frame = requestAnimationFrame(tick);
    // Which chip is under the pointer. While the button is down the hover is frozen, so a click on
    // a chip keeps it through the release; a drag lets go of it below.
    if (pointer && !down) {
      const best = chipAt(pointer);
      if (best !== hover) show(best, false);
    }
    // With no chip under the pointer, the lot under it is outlined (worked out again only when the
    // pointer or the camera has moved).
    if (parcels && pointer && !down && !(pinned ?? hover)) {
      const centre = map3d.center;
      const key = centre ? `${pointer.x},${pointer.y},${centre.lat},${centre.lng},${map3d.range},${map3d.tilt},${map3d.heading}` : "";
      if (centre && key !== groundKey) {
        groundKey = key;
        const at = map3d.range <= PARCEL_RANGE_MAX ? groundUnder(cameraFrame({ center: centre, range: map3d.range, tilt: map3d.tilt, heading: map3d.heading }, host.clientWidth, host.clientHeight), pointer.x, pointer.y, groundAt) : null;
        parcels.highlight(at);
      }
    }
    // The card rides above its chip.
    const sale = pinned ?? hover;
    if (sale) {
      const entry = shown.get(sale.id);
      const project = currentProjector();
      const at = entry && project ? project(sale.lon, sale.lat, entry.alt) : null;
      const width = host.clientWidth;
      const height = host.clientHeight;
      if (!at || at.x < -40 || at.x > width + 40 || at.y < -40 || at.y > height + 40) {
        show(null, pinned !== null);
      } else {
        card.style.transform = `translate(${at.x.toFixed(1)}px, ${(at.y - CHIP_TAIL - CHIP_H - 10).toFixed(1)}px) translate(-50%, -100%)`;
      }
    }
  };
  frame = requestAnimationFrame(tick);

  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const at = { x: event.clientX, y: event.clientY };
    // Walking from the chip onto its own card is not leaving the pin: the card stays where it is.
    pointer = onCardAt(at) ? null : at;
    // A drag is not a click: once the pointer has moved, the pin it pressed on is let go.
    if (down && hover && Math.hypot(at.x - down.x, at.y - down.y) >= 6) show(null, false);
  };
  const onLeave = (event?: PointerEvent) => {
    pointer = null;
    groundKey = "";
    // Leaving the map for the card is not leaving the pin.
    if (event?.relatedTarget instanceof Node && card.contains(event.relatedTarget)) return;
    if (hover) show(null, false);
    if (!pinned) parcels?.highlight(null);
  };
  const onCardLeave = (event: PointerEvent) => {
    if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return;
    if (hover) show(null, false);
  };
  const onCardClick = (event: MouseEvent) => {
    const sale = pinned ?? hover;
    if (!sale?.interactive || !sale.listing) return;
    event.preventDefault();
    window.open(listingUrl(sale.listing), "_blank", "noopener");
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    // A press that lands on the story's own chrome is the story's, not a pin's.
    if (!isBarePage(event.target)) return;
    down = { x: event.clientX, y: event.clientY, touch: event.pointerType === "touch" };
  };
  const onUp = (event: PointerEvent) => {
    if (!down) return;
    const tap = Math.hypot(event.clientX - down.x, event.clientY - down.y) < 6;
    const touch = down.touch;
    down = null;
    if (!tap) return;
    if (touch) {
      // No hover on a touch screen: a tap on a chip pins its card; on the story's backdrop it also
      // flies down to that home. A tap elsewhere lets the card go.
      const sale = chipAt({ x: event.clientX, y: event.clientY }, 8);
      show(sale, true);
      if (sale && pickHandler?.()) pickPin(sale);
    } else {
      const sale = hover;
      if (sale) pickPin(sale);
    }
  };
  const leaveOn: EventTarget = through ? document.documentElement : host;
  // The DOM listener type is the generic Event; the handlers above want the pointer or mouse event.
  const asPointer = (handler: (event: PointerEvent) => void): EventListener => (event) => handler(event as PointerEvent);
  const asMouse = (handler: (event: MouseEvent) => void): EventListener => (event) => handler(event as MouseEvent);
  const onMoveL = asPointer(onMove);
  const onLeaveL = asPointer(onLeave as (event: PointerEvent) => void);
  const onDownL = asPointer(onDown);
  const onUpL = asPointer(onUp);
  const onCardLeaveL = asPointer(onCardLeave);
  const onCardClickL = asMouse(onCardClick);
  surface.addEventListener("pointermove", onMoveL);
  leaveOn.addEventListener("pointerleave", onLeaveL);
  surface.addEventListener("pointerdown", onDownL);
  surface.addEventListener("pointerup", onUpL);
  surface.addEventListener("pointercancel", onLeaveL);
  card.addEventListener("pointerleave", onCardLeaveL);
  card.addEventListener("click", onCardClickL);

  return {
    setFocused,
    flyTo: flyToPin,
    destroy() {
      cancelAnimationFrame(frame);
      flight?.stop();
      flight = null;
      endFocus();
      light(null);
      destroyVisuals();
      surface.removeEventListener("pointermove", onMoveL);
      leaveOn.removeEventListener("pointerleave", onLeaveL);
      surface.removeEventListener("pointerdown", onDownL);
      surface.removeEventListener("pointerup", onUpL);
      surface.removeEventListener("pointercancel", onLeaveL);
      card.removeEventListener("pointerleave", onCardLeaveL);
      card.removeEventListener("click", onCardClickL);
      cursorOn.cursor = "";
    },
  };
}

/**
 * `getCamera` is read twice: when Google is created, and again the moment its mesh is ready, so the
 * story view can keep drifting underneath while tiles load and the crossfade still lines up.
 */
export function Explore({
  getCamera,
  closing,
  minWait = 0,
  onExit,
  sales = [],
  groundAt = () => null,
  backdrop = false,
  follow,
  hazards = null,
  priceHeat = null,
  labels = [],
  routes = [],
  navRoute = null,
  onPickHome,
  focusedSaleId = null,
  picksEnabled = true,
  flyRef,
  zoomRef,
  onUnavailable,
  onFocusSettled,
  addressEntrance,
}: {
  getCamera: () => ViewCamera;
  closing: boolean;
  minWait?: number;
  onExit: (camera: ViewCamera) => void;
  sales?: Sale3D[];
  /** Terrain height under a point (metres, unexaggerated), for placing the hover against Google's pins. */
  groundAt?: (lon: number, lat: number) => number | null;
  /**
   * Story backdrop: Google's mesh sits under the story's own chrome and follows `follow` every frame.
   * It takes no pointer input, so the page keeps scrolling and the chapter camera keeps driving.
   */
  backdrop?: boolean;
  follow?: { current: ViewCamera | null };
  /** Hazard geometry for the backdrop; drawn on the mesh once it mounts. */
  hazards?: HazardGeometry | null;
  /** Dollar-volume heat cells and the neighborhood median, drawn for the Prices chapter. */
  priceHeat?: { cells: PriceHeatCell[]; median: number } | null;
  /** Labels and commute paths for the current story chapter, drawn on the 3D mesh. */
  labels?: Label[];
  routes?: Route[];
  /** The road route from the open home to a destination, drawn on the mesh in 3D. */
  navRoute?: RouteSummary | null;
  /**
   * A price pin picked on the backdrop. The mesh has already flown down to the home by the time this
   * is called, so it only has to open the property panel. Without it a click opens the listing.
   */
  onPickHome?: (sale: Sale3D) => void;
  /**
   * The home the app is showing. While it is set the backdrop leaves the mesh alone instead of
   * writing the story camera over the close-up; when it clears, the story takes the camera back.
   */
  focusedSaleId?: number | null;
  /** Whether the already-rendered price pins receive hover/click hit testing. */
  picksEnabled?: boolean;
  /** Lets the app send the mesh to a named home itself, for an address it searched for. */
  flyRef?: {
    current: ((sale: Sale3D) => void) | null;
    frameLine?: (line: Array<[number, number]>) => void;
    focusPoint?: (point: { lon: number; lat: number }) => void;
  };
  /** Zooms the backdrop mesh one step in (1) or out (-1); the toolbar's + and − buttons use it. */
  zoomRef?: { current: ((direction: 1 | -1) => void) | null };
  /** Tells the owner to reveal its working map when the optional 3D provider fails. */
  onUnavailable?: () => void;
  /** Called once a searched-address camera has visibly settled on its home. */
  onFocusSettled?: () => void;
  /** Starts a searched-address journey high above this point before descending to its pin. */
  addressEntrance?: { lat: number; lon: number } | null;
}) {
  const hazardShapes = useRef<HTMLElement[]>([]);
  const heatShapes = useRef<HTMLElement[]>([]);
  const storyShapes = useRef<HTMLElement[]>([]);
  const navShapes = useRef<HTMLElement[]>([]);
  const host = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map3D | null>(null);
  const libRef = useRef<Record<string, unknown> | null>(null);
  const layer = useRef<PinLayer | null>(null);
  const lots = useRef<ParcelLayer | null>(null);
  const opened = useRef<ViewCamera>(getCamera());
  // The mesh is created and wired once, so the pin layer reads the current pick handler and focus
  // through refs rather than the props it was born with.
  const pick = useRef(onPickHome);
  pick.current = onPickHome;
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;
  const focusSettled = useRef(onFocusSettled);
  focusSettled.current = onFocusSettled;
  const focus = useRef<Focus>({ id: focusedSaleId, flying: false, picked: null });
  // The app's handle on the mesh's own flight, so an address it searched for is approached exactly
  // the way a clicked pin is, instead of the app having to know how the camera is driven.
  // The app's handle on framing a whole route: Google-Maps style, the camera pulls back to the
  // midpoint of the line and rises until both ends are on screen.
  useEffect(() => {
    if (!flyRef) return;
    const frame = (line: Array<[number, number]>) => {
      const map3d = mapRef.current;
      if (!map3d || line.length < 2) return;
      const lons = line.map((p) => p[0]);
      const lats = line.map((p) => p[1]);
      const west = Math.min(...lons), east = Math.max(...lons);
      const south = Math.min(...lats), north = Math.max(...lats);
      const lat = (south + north) / 2;
      const lng = (west + east) / 2;
      // The line's diagonal plus a margin, turned into the range that fits a ~50° field of view.
      const spanM = Math.hypot((east - west) * 111_320 * Math.cos((lat * Math.PI) / 180), (north - south) * 110_540);
      const ground = groundAt(lng, lat);
      const minimumRange = ground === null ? UNVERIFIED_GROUND_RANGE : 500;
      const range = Math.max(minimumRange, Math.min(30_000, spanM / Math.tan((25 * Math.PI) / 180) ));
      map3d.stopCameraAnimation?.();
      flyToHome(
        map3d,
        { center: { lat, lng, altitude: ground ?? 0 }, range, tilt: 45, heading: map3d.heading },
        () => true,
        () => undefined,
      );
    };
    const focusPoint = (point: { lon: number; lat: number }) => {
      const map3d = mapRef.current;
      if (!map3d) return;
      const ground = groundAt(point.lon, point.lat);
      map3d.stopCameraAnimation?.();
      flyToHome(
        map3d,
        {
          center: { lat: point.lat, lng: point.lon, altitude: ground ?? 0 },
          range: ground === null ? UNVERIFIED_GROUND_RANGE : DESTINATION_FOCUS_RANGE,
          tilt: ground === null ? 45 : 48,
          heading: map3d.heading,
        },
        () => Boolean(mapRef.current),
        () => undefined,
        DESTINATION_FOCUS_MS,
        3_500,
      );
    };
    flyRef.frameLine = frame;
    flyRef.focusPoint = focusPoint;
    return () => {
      if (flyRef) {
        flyRef.frameLine = undefined;
        flyRef.focusPoint = undefined;
      }
    };
  }, [flyRef, groundAt]);

  useEffect(() => {
    if (!flyRef) return;
    // The app can ask for a flight before the pin layer has mounted (a searched address arrives
    // while the mesh is still loading). The ask is held here and answered the moment the layer is
    // there, so a flight is never silently dropped. A newer ask replaces an older one.
    let waiting: Sale3D | null = null;
    let timer = 0;
    const request = (sale: Sale3D) => {
      if (layer.current) {
        layer.current.flyTo(sale);
        return;
      }
      waiting = sale;
      window.clearInterval(timer);
      timer = window.setInterval(() => {
        if (!layer.current) return;
        window.clearInterval(timer);
        timer = 0;
        const queued = waiting;
        waiting = null;
        if (queued) layer.current.flyTo(queued);
      }, 100);
    };
    flyRef.current = request;
    return () => {
      window.clearInterval(timer);
      if (flyRef) flyRef.current = null;
    };
  }, [flyRef]);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [lotCount, setLotCount] = useState(0);
  const livePinCount = Math.min(HOME_PIN_LIMIT, sales.filter((sale) => sale.status === "for sale").length);
  const soldPinCount = Math.min(SOLD_CONTEXT_LIMIT, sales.filter((sale) => sale.status === "sold").length);

  // A focus from the app means the mesh is on its way (or has landed) and the story must not write
  // the camera; a cleared one hands the camera back to the story on its next frame.
  useEffect(() => {
    if (focusedSaleId === null) {
      focus.current.id = null;
      focus.current.picked = null;
      focus.current.flying = false;
    } else {
      focus.current.id = focusedSaleId;
    }
    layer.current?.setFocused(focusedSaleId);
  }, [focusedSaleId]);

  // Keep story interaction in Google 3D. Ctrl+wheel (and trackpad pinch, which browsers expose as
  // a ctrl wheel) uses the familiar quick zoom, while an ordinary wheel remains page scroll. A
  // pressed mouse/trackpad temporarily switches Maps3D from cooperative to greedy gesture handling
  // so a one-pointer drag pans immediately; releasing restores the story-friendly mode.
  useEffect(() => {
    if (!backdrop) return;
    let frame = 0;
    let target: number | null = null;
    const step = () => {
      const map3d = mapRef.current;
      if (!map3d || target === null) {
        frame = 0;
        return;
      }
      const gap = target - map3d.range;
      if (Math.abs(gap) < 0.5) {
        map3d.range = target;
        frame = 0;
        return;
      }
      map3d.range += gap * 0.45;
      frame = requestAnimationFrame(step);
    };
    // One zoom path for the wheel and the toolbar's + and − buttons: the range eases toward a target.
    const aim = (factor: number) => {
      const map3d = mapRef.current;
      if (!map3d) return;
      map3d.stopCameraAnimation?.();
      const from = target ?? map3d.range;
      target = Math.max(90, Math.min(60_000, from * factor));
      if (!frame) frame = requestAnimationFrame(step);
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || focus.current.flying || !mapRef.current) return;
      event.preventDefault();
      aim(Math.exp(event.deltaY * 0.0035));
    };
    if (zoomRef) {
      zoomRef.current = (direction) => {
        if (!focus.current.flying) aim(direction > 0 ? 1 / 1.5 : 1.5);
      };
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || focus.current.flying) return;
      const map3d = mapRef.current;
      if (!map3d || !(event.target instanceof Node) || !map3d.contains(event.target)) return;
      map3d.gestureHandling = "GREEDY";
    };
    const endPointer = () => {
      const map3d = mapRef.current;
      if (map3d) map3d.gestureHandling = "COOPERATIVE";
    };
    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", endPointer, true);
    window.addEventListener("pointercancel", endPointer, true);
    window.addEventListener("blur", endPointer);
    return () => {
      window.removeEventListener("wheel", onWheel, true);
      if (zoomRef) zoomRef.current = null;
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", endPointer, true);
      window.removeEventListener("pointercancel", endPointer, true);
      window.removeEventListener("blur", endPointer);
      cancelAnimationFrame(frame);
    };
  }, [backdrop]);

  useEffect(() => {
    let alive = true;
    const mountedAt = performance.now();
    const height = window.innerHeight;
    loadMaps3d()
      .then((lib) => {
        if (!alive || !host.current) return;
        const Map3DElement = lib.Map3DElement as new (options: Record<string, unknown>) => Map3D;
        const MapMode = lib.MapMode as Record<string, string>;
        const start = backdrop && follow?.current ? follow.current : opened.current;
        const initialCamera = addressEntrance
          ? {
              center: { lat: addressEntrance.lat, lng: addressEntrance.lon, altitude: 0 },
              range: ADDRESS_START_RANGE,
              tilt: 46,
              heading: 18,
            }
          : toGoogle(start, height);
        const map3d = new Map3DElement({ ...initialCamera, mode: MapMode.HYBRID, defaultUIDisabled: true, gestureHandling: backdrop ? "COOPERATIVE" : "GREEDY" });
        mapRef.current = map3d;
        libRef.current = lib;
        host.current.append(map3d);
        if (lib.Polyline3DElement && !backdrop) lots.current = parcelLines(map3d, lib, () => alive, (count) => alive && setLotCount(count));
        let shown = false;
        const show = () => {
          if (shown || !alive) return;
          shown = true;
          // Let the story's own move (the dive) finish, catch up with where the camera ended, give the
          // mesh a beat to settle on it, then crossfade.
          const wait = backdrop ? 0 : Math.max(0, mountedAt + minWait - performance.now());
          setTimeout(() => {
            if (!alive) return;
            // An address can land on its home while Google is still completing startup. Once a
            // home owns the backdrop camera, this delayed initial sync must not restore the much
            // wider story pose and pull away from the property a few seconds later.
            if (mayApplyInitialCamera(backdrop, focus.current.id, focus.current.flying)) {
              const now = toGoogle(backdrop && follow?.current ? follow.current : getCamera(), height);
              map3d.center = now.center;
              map3d.range = now.range;
              map3d.tilt = now.tilt;
              map3d.heading = now.heading;
            }
            setTimeout(() => alive && setState("ready"), backdrop ? 0 : 350);
          }, wait);
        };
        map3d.addEventListener("gmp-steadychange", (event) => {
          if ((event as Event & { isSteady?: boolean }).isSteady) show();
        });
        // A slow network still gets the view after a few seconds.
        setTimeout(show, 4500);
      })
      .catch(() => {
        if (!alive) return;
        setState("failed");
        // A failed story backdrop must immediately reveal the MapLibre scene underneath. The
        // backdrop's onExit is intentionally a no-op, so leaving story-3d on here would hide both
        // renderers and strand the reader on a blank page during a Google outage.
        if (backdrop) document.documentElement.classList.remove("story-3d");
        unavailable.current?.();
        // Default 3D must degrade to the working story map instead of trapping the reader on an
        // unavailable provider screen.
        setTimeout(() => alive && onExit(opened.current), 1400);
      });
    // The look-around chrome hides the story; a backdrop leaves the story's own chrome in place.
    if (!backdrop) document.documentElement.classList.add("exploring");
    else document.documentElement.classList.add("story-3d");
    return () => {
      alive = false;
      layer.current?.destroy();
      layer.current = null;
      lots.current?.destroy();
      mapRef.current = null;
      libRef.current = null;
      if (!backdrop) document.documentElement.classList.remove("exploring");
      else document.documentElement.classList.remove("story-3d");
    };
    // Opened once per entry; the camera is the one it opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every chapter gets mesh-anchored Marker3DElements. Start passes picksEnabled=false, which keeps
  // those pre-rendered markers visible but omits their page-wide hover/click projection.
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const mount = () => {
      if (!alive) return;
      const map3d = mapRef.current;
      const lib = libRef.current;
      const hostNode = host.current;
      const cardNode = card.current;
      if (!map3d || !lib || !hostNode || !cardNode) {
        timer = window.setTimeout(mount, 80);
        return;
      }
      void pinSales(map3d, lib, sales, groundAt, hostNode, cardNode, lots.current, () => alive, backdrop, focus.current, () => pick.current, picksEnabled, () => focusSettled.current?.())
        .then((pins) => {
          if (!alive) pins?.destroy();
          else layer.current = pins;
        })
        .catch(() => undefined);
    };
    mount();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      layer.current?.destroy();
      layer.current = null;
    };
  }, [backdrop, groundAt, picksEnabled, sales]);

  // The dollar-volume heat for the Prices chapter. Drawn on the mesh once it exists; cleared when the
  // chapter moves on, so the next chapter starts clean.
  useEffect(() => {
    if (!backdrop) return;
    if (!priceHeat) {
      if (heatShapes.current.length) clearPriceHeat(heatShapes.current);
      heatShapes.current = [];
      return;
    }
    let alive = true;
    let tries = 0;
    const draw = () => {
      if (!alive) return;
      const map3d = mapRef.current;
      if (!map3d) {
        if (tries++ < 120) setTimeout(draw, 100);
        return;
      }
      loadMaps3d()
        .then((lib) => {
          if (!alive) return;
          if (heatShapes.current.length) clearPriceHeat(heatShapes.current);
          const shapes = drawPriceHeat(map3d, lib, priceHeat.cells, priceHeat.median);
          heatShapes.current = shapes;
          console.info(`[backdrop] price heat drawn in ${Math.round(shapes.ms)} ms (${shapes.length} cells)`);
        })
        .catch((reason) => console.warn("[backdrop] price heat failed", String(reason)));
    };
    draw();
    return () => {
      alive = false;
    };
  }, [backdrop, priceHeat]);

  // Chapter labels, POIs and commute paths need their own 3D primitives; their MapLibre copies sit
  // behind the Google mesh. Replace them as the scroll story enters the next chapter.
  useEffect(() => {
    if (!backdrop) return;
    if (storyShapes.current.length) clearStoryOverlays(storyShapes.current);
    storyShapes.current = [];
    if (labels.length === 0 && routes.length === 0) return;
    let alive = true;
    let tries = 0;
    const draw = () => {
      if (!alive) return;
      const map3d = mapRef.current;
      if (!map3d) {
        if (tries++ < 120) setTimeout(draw, 100);
        return;
      }
      loadMaps3d()
        .then((lib) => {
          if (!alive) return;
          if (storyShapes.current.length) clearStoryOverlays(storyShapes.current);
          storyShapes.current = drawStoryOverlays(map3d, lib, labels, routes);
        })
        .catch((reason) => console.warn("[backdrop] story overlays failed", String(reason)));
    };
    draw();
    return () => {
      alive = false;
      if (storyShapes.current.length) clearStoryOverlays(storyShapes.current);
      storyShapes.current = [];
    };
  }, [backdrop, labels, routes]);

  // The road route to a destination, drawn on the mesh whenever the mesh is up and the route changes.
  useEffect(() => {
    const map3d = mapRef.current;
    const lib = libRef.current;
    if (!map3d || !lib) return;
    clearNavigationRoute3d(navShapes.current);
    navShapes.current = [];
    if (navRoute) navShapes.current = drawNavigationRoute3d(map3d, lib, navRoute);
    return () => {
      clearNavigationRoute3d(navShapes.current);
      navShapes.current = [];
    };
  }, [navRoute, state]);

  // Hazards can arrive after the mesh mounts (they load on idle). Draw them as soon as both exist.
  useEffect(() => {
    if (!backdrop) return;
    // Hazards off for this chapter: take down what was drawn, so the next chapter starts clean.
    if (!hazards) {
      for (const shape of hazardShapes.current) shape.remove();
      hazardShapes.current = [];
      return;
    }
    let alive = true;
    // The mesh is created asynchronously, so wait for it rather than skipping the draw when it is not
    // there yet. Polls briefly, then gives up quietly if the mesh never mounts.
    let tries = 0;
    const draw = () => {
      if (!alive) return;
      const map3d = mapRef.current;
      if (!map3d) {
        if (tries++ < 120) setTimeout(draw, 100);
        return;
      }
      loadMaps3d()
        .then((lib) => {
          if (!alive) return;
          for (const shape of hazardShapes.current) shape.remove();
          const started = performance.now();
          const drawn = drawHazards(map3d, lib, hazards);
          hazardShapes.current = drawn.shapes;
          console.info(`[backdrop] hazards drawn in ${Math.round(performance.now() - started)} ms`, drawn.timings);
        })
        .catch((reason) => console.warn("[backdrop] hazard draw failed", String(reason)));
    };
    draw();
    return () => {
      alive = false;
    };
  }, [backdrop, hazards]);

  const exit = () => {
    const map3d = mapRef.current;
    if (map3d && map3d.center && state === "ready") {
      onExit(fromGoogle({ center: map3d.center, range: map3d.range, tilt: map3d.tilt, heading: map3d.heading }, window.innerHeight));
    } else {
      onExit(opened.current);
    }
  };

  // The backdrop follows the story camera. Only changed poses are written, so an idle story costs
  // nothing. While a home is picked the mesh is the flight's, and the story keeps its hands off it;
  // when the pick clears, the story's pose is written again even if it never changed.
  useEffect(() => {
    if (!backdrop || !follow) return;
    let frame = 0;
    let last = "";
    const tick = () => {
      const map3d = mapRef.current;
      const cam = follow.current;
      if (map3d && cam) {
        if (focus.current.id !== null || focus.current.flying) {
          last = "";
        } else {
          const next = toGoogle(cam, window.innerHeight);
          const key = `${next.center.lat.toFixed(7)},${next.center.lng.toFixed(7)},${next.range.toFixed(1)},${next.tilt.toFixed(2)},${next.heading.toFixed(2)}`;
          if (key !== last) {
            map3d.center = next.center;
            map3d.range = next.range;
            map3d.tilt = next.tilt;
            map3d.heading = next.heading;
            last = key;
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [backdrop, follow]);

  useEffect(() => {
    if (backdrop) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") exit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (backdrop) {
    // The card sits beside the backdrop, not inside it: the backdrop is a stacking context at the
    // story's own z-index, so a card within it would open underneath the chapter's text.
    return (
      <>
        <div className={`explore backdrop ${state === "ready" ? "show" : ""}`} aria-hidden="true">
          <div ref={host} className="explore-map" />
        </div>
        <div ref={card} className="sale-tip pin-tip" role="tooltip" />
      </>
    );
  }

  return (
    <div className={`explore ${state === "ready" ? "show" : ""} ${closing ? "closing" : ""}`}>
      <div className="explore-veil" />
      <div ref={host} className="explore-map" />
      <div ref={card} className="sale-tip pin-tip" role="tooltip" />
      <div className="explore-loading" aria-live="polite">
        <div className="explore-loading-label">{state === "failed" ? "Google 3D could not load here" : "Opening Google 3D"}</div>
        {state === "loading" && <div className="explore-loading-bar" />}
      </div>
      <button className="explore-exit" onClick={exit}>
        Back to the story
      </button>
      <div className="explore-hint">
        {sales.length > 0 ? (
          <>
            <span className="explore-hint-pin" aria-hidden="true" /> {soldPinCount} orange · sold · <span className="explore-hint-pin is-sale" aria-hidden="true" /> all {livePinCount} yellow · for sale · hover a price, click it for the listing · esc to return
          </>
        ) : (
          "scroll to zoom · drag to look around · yellow shading marks assessor lots · esc to return"
        )}
      </div>
      {lotCount > 0 && <div className="explore-credit">{PARCEL_CREDIT}</div>}
    </div>
  );
}
