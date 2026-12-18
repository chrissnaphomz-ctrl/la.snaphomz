/**
 * Where the money went, drawn on Google's 3D mesh for the Prices chapter.
 *
 * The MapLibre story shows "dollar volume of sales, last 12 months: warmer is more" as a heatmap
 * layer over the satellite map. Google's mesh cannot read MapLibre layers, so the same field is
 * rebuilt here as soft concentric Polygon3D blobs at each price cell, coloured by the cell's median
 * price against the neighborhood's median: cyan where sales ran cold and pink-red where they ran
 * hot. The cell grid is the one src/map/area.ts already builds for the rest of the story, so the
 * heat and the price chips never disagree about where a cell is.
 */

import { priceGrid } from "../map/area";
import type { Neighborhood } from "../types";

type Shape = HTMLElement;
type Lib = Record<string, unknown>;
type Map3D = HTMLElement;

/** One price cell as the mesh needs it: its centre, what it sold for, and how big it is. */
export type PriceHeatCell = {
  lon: number;
  lat: number;
  /** Median sale price in the cell, dollars. */
  value: number;
  /** Sales behind that median. */
  n: number;
  /**
   * Half the cell's width in degrees of longitude, taken from the grid's own cell polygon. The
   * latitude half is this times cos(lat): the grid widens its cells by that factor so each is about
   * 500 metres square on the ground.
   */
  half: number;
};

/**
 * The shapes a draw created. It is an ordinary array, so clearPriceHeat takes it directly, and it
 * carries the milliseconds the draw cost on `.ms` so the caller can log it.
 */
export type PriceHeatShapes = Shape[] & { ms: number };

/** Cold, warm, hot: the MapLibre sales-heat palette, opaque here and given alpha when drawn. */
export const HEAT_LOW = "#0ea5e9";
export const HEAT_MID = "#facc15";
export const HEAT_HIGH = "#e11d48";
/** The price ratio a cell needs to reach the ends of the ramp. */
const LOW_RATIO = 0.7;
const HIGH_RATIO = 1.45;
/** Opaque colours become translucent fills, so the mesh and the streets still read through. */
const FILL_ALPHA = "f2";
/** Cells drawn at most: a whole neighborhood at once would stall the frame. */
export const PRICE_HEAT_CAP = 1200;
/** Lift each patch a little above the mesh so it isn't swallowed by the ground. */
const LIFT = 2;
/** Three translucent rings read as a soft heat field instead of a quilt of hard square cells. */
const SOFT_BANDS = [
  { scale: 1.6, alpha: "7a" },
  { scale: 1.0, alpha: "b8" },
  { scale: 0.58, alpha: "ff" },
] as const;
const CIRCLE_STEPS = 12;

type Rgb = [number, number, number];

function rgb(hex: string): Rgb {
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

function channel(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

function blend(from: Rgb, to: Rgb, t: number): string {
  const exact = (a: number, b: number) => a + (b - a) * t;
  return `#${channel(exact(from[0], to[0]))}${channel(exact(from[1], to[1]))}${channel(exact(from[2], to[2]))}${FILL_ALPHA}`;
}

/**
 * The colour of a cell's price on the ramp: low prices cyan, the neighborhood's median yellow, high
 * prices pink-red, interpolated in RGB and returned with alpha so the ground shows through.
 */
export function heatColour(value: number, median: number): string {
  if (!Number.isFinite(value) || !Number.isFinite(median) || !(median > 0)) return `${HEAT_MID}${FILL_ALPHA}`;
  const ratio = value / median;
  if (ratio <= LOW_RATIO) return `${HEAT_LOW}${FILL_ALPHA}`;
  if (ratio >= HIGH_RATIO) return `${HEAT_HIGH}${FILL_ALPHA}`;
  const low = rgb(HEAT_LOW);
  const mid = rgb(HEAT_MID);
  const high = rgb(HEAT_HIGH);
  if (ratio <= 1) return blend(low, mid, (ratio - LOW_RATIO) / (1 - LOW_RATIO));
  return blend(mid, high, (ratio - 1) / (HIGH_RATIO - 1));
}

/**
 * Half a cell's width in degrees, read from the cell polygon the grid built. The cell is
 * [x, y] to [x + dx, y + dy], so the first two vertices give dx. A hand-built feature without
 * geometry falls back to the same 500 m spacing the grid itself used at the neighborhood's latitude.
 */
function halfWidth(geometry: { type: string; coordinates: unknown } | null | undefined, centerLat: number): number {
  const ring = geometry?.type === "Polygon" ? (geometry.coordinates as number[][][])[0] : undefined;
  const dx = ring && ring.length >= 2 ? ring[1][0] - ring[0][0] : 0;
  if (Number.isFinite(dx) && dx > 0) return dx / 2;
  const dy = 0.5 / 111.32;
  return dy / Math.cos((centerLat * Math.PI) / 180) / 2;
}

/** The grid's cells as heat patches: centre, median price, sale count and footprint. */
/**
 * Every grid cell that has sales becomes a heat patch. The grid only produces a cell where at least
 * one closed sale landed, so the shading follows the homes by construction: no clamping is needed, and
 * the whole neighbourhood the sales cover is shaded.
 */
export function priceHeatCells(data: Neighborhood): PriceHeatCell[] {
  const out: PriceHeatCell[] = [];
  for (const feature of priceGrid(data).features) {
    const props = feature.properties as { value?: unknown; n?: unknown; lon?: unknown; lat?: unknown } | null;
    const lon = Number(props?.lon);
    const lat = Number(props?.lat);
    const value = Number(props?.value);
    const n = Number(props?.n);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(value) || !Number.isFinite(n)) continue;
    out.push({ lon, lat, value, n, half: halfWidth(feature.geometry, data.center[1]) });
  }
  return out;
}

/**
 * The cells worth drawing: those with at least one sale and a usable place, and past PRICE_HEAT_CAP
 * only the busiest, so a large neighborhood does not stall the frame.
 */
export function priceHeatDrawn(cells: PriceHeatCell[]): PriceHeatCell[] {
  const usable = cells.filter(
    (cell) =>
      cell.n >= 1 &&
      Number.isFinite(cell.value) &&
      Number.isFinite(cell.lon) &&
      Number.isFinite(cell.lat) &&
      Number.isFinite(cell.half) &&
      cell.half > 0,
  );
  return usable.length > PRICE_HEAT_CAP ? [...usable].sort((a, b) => b.n - a.n).slice(0, PRICE_HEAT_CAP) : usable;
}

/**
 * Draw the price field. Three flat, concentric polygons per cell feather the colour into the mesh;
 * the caller can remove every band with clearPriceHeat. Cells with no sales or no usable price are
 * skipped, and past PRICE_HEAT_CAP only the busiest cells are drawn.
 */
export function drawPriceHeat(map3d: Map3D, lib: Lib, cells: PriceHeatCell[], median: number): PriceHeatShapes {
  const started = performance.now();
  const Polygon3D = lib.Polygon3DElement as (new (options: Record<string, unknown>) => Shape) | undefined;
  const AltitudeMode = lib.AltitudeMode as Record<string, string> | undefined;
  const drawn = priceHeatDrawn(cells);
  const shapes = [] as unknown as PriceHeatShapes;
  shapes.ms = 0;
  if (!Polygon3D || drawn.length === 0) {
    shapes.ms = Math.round(performance.now() - started);
    return shapes;
  }
  const altitudeMode = AltitudeMode?.RELATIVE_TO_MESH ?? AltitudeMode?.CLAMP_TO_GROUND;
  for (const cell of drawn) {
    const colour = heatColour(cell.value, median).slice(0, 7);
    // The grid widens longitude by 1/cos(lat), so the latitude half is the longitude half scaled back.
    const latHalf = cell.half * Math.cos((cell.lat * Math.PI) / 180);
    // Outer first, then denser inner bands. A 12-gon has no grid seams and is cheap enough for the
    // chapter's capped cell count; overlapping neighbours blend into one continuous field.
    for (const band of SOFT_BANDS) {
      const fillColor = `${colour}${band.alpha}`;
      const path = Array.from({ length: CIRCLE_STEPS }, (_, index) => {
        const angle = (index / CIRCLE_STEPS) * Math.PI * 2;
        return {
          lat: cell.lat + Math.sin(angle) * latHalf * band.scale,
          lng: cell.lon + Math.cos(angle) * cell.half * band.scale,
          altitude: LIFT,
        };
      });
      const shape = new Polygon3D({
        path,
        fillColor,
        strokeColor: fillColor,
        strokeWidth: 0,
        altitudeMode,
        extruded: false,
        drawsOccludedSegments: false,
      });
      map3d.append(shape);
      shapes.push(shape);
    }
  }
  shapes.ms = Math.round(performance.now() - started);
  return shapes;
}

/** Remove every shape a price field drew. */
export function clearPriceHeat(shapes: Shape[]): void {
  for (const shape of shapes) shape.remove();
}
