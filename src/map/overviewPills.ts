import type maplibregl from "maplibre-gl";
import { pillParts, type PillTone } from "./overviewLayers";

/**
 * Canvas-drawn pill textures for the overview markers. MapLibre has no text background, so each
 * marker gets its own rounded pill image ("Santa Monica · $1.8M") that the symbol layer places at
 * the neighbourhood's centre. Drawn at 2× so the text stays crisp on retina screens; the focus
 * variant is larger with a lime glow for the hovered/focused pin.
 */

/** Device pixels per CSS pixel in every pill texture. */
const PILL_DPR = 2;
const HEIGHT = 24;
const RADIUS = 12;
const PAD_X = 9;
/** The focused pill is drawn a little larger so it visibly scales up over its neighbours. */
const FOCUS_SCALE = 1.12;
/** Transparent margin around the focused pill so the glow is not clipped. */
const FOCUS_PAD = 12;
const BASE_PAD = 3;

const FONT_NAME = '600 12px "Instrument Sans", "Arimo", system-ui, sans-serif';
const FONT_PRICE = '700 12px "Instrument Sans", "Arimo", system-ui, sans-serif';
const FONT_SEP = '400 12px "Instrument Sans", "Arimo", system-ui, sans-serif';

/** Image id the pill layers look up with ["concat", "nh-pill-", slug, ...]. */
export function pillImageId(slug: string, focus: boolean): string {
  return `nh-pill-${slug}${focus ? "-on" : ""}`;
}

/** Resolves once the app's self-hosted faces are usable in a canvas, so text is not drawn in a fallback. */
export function fontsReady(): Promise<void> {
  const fonts = typeof document !== "undefined" ? document.fonts : undefined;
  if (!fonts) return Promise.resolve();
  const load = Promise.all([fonts.load(FONT_NAME, "Los Angeles"), fonts.load(FONT_PRICE, "$1.8M")]).catch(() => undefined);
  return Promise.race([load, fonts.ready]).then(() => undefined);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draws one pill and returns its pixels. `tone` decides the accent: verified markers get the lime
 * border and price, markers with partial data get neutral slate. `focus` enlarges the pill and
 * adds the lime glow. Returns null outside a browser (or without a 2D canvas).
 */
export function drawPill(name: string, price: number | null, tone: PillTone, focus: boolean): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const parts = pillParts(name, price);

  ctx.font = FONT_NAME;
  const nameWidth = ctx.measureText(parts.name).width;
  ctx.font = FONT_SEP;
  const sep = " · ";
  const sepWidth = parts.price ? ctx.measureText(sep).width : 0;
  ctx.font = FONT_PRICE;
  const priceWidth = parts.price ? ctx.measureText(parts.price).width : 0;

  const scale = focus ? FOCUS_SCALE : 1;
  const pad = focus ? FOCUS_PAD : BASE_PAD;
  const pillWidth = PAD_X * 2 + nameWidth + sepWidth + priceWidth;
  const pillHeight = HEIGHT;
  const cssWidth = pillWidth * scale + pad * 2;
  const cssHeight = pillHeight * scale + pad * 2;
  canvas.width = Math.ceil(cssWidth * PILL_DPR);
  canvas.height = Math.ceil(cssHeight * PILL_DPR);

  ctx.scale(PILL_DPR, PILL_DPR);
  // Centre the pill in the padded canvas so the icon anchor (centre) stays on the point.
  ctx.translate(cssWidth / 2, cssHeight / 2);
  ctx.scale(scale, scale);
  const x = -pillWidth / 2;
  const y = -pillHeight / 2;
  const verified = tone === "verified";

  // Glow for the focused pin, a soft drop shadow for the rest.
  ctx.save();
  if (focus) {
    ctx.shadowColor = "rgba(220, 247, 99, 0.95)";
    ctx.shadowBlur = 11;
  } else {
    ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
  }
  ctx.fillStyle = verified ? "rgba(11, 18, 32, 0.94)" : "rgba(30, 41, 59, 0.94)";
  roundRect(ctx, x, y, pillWidth, pillHeight, RADIUS);
  ctx.fill();
  ctx.restore();

  const lineWidth = verified || focus ? 1.5 : 1;
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = verified ? "#dcf763" : "rgba(148, 163, 184, 0.6)";
  roundRect(ctx, x + lineWidth / 2, y + lineWidth / 2, pillWidth - lineWidth, pillHeight - lineWidth, RADIUS - lineWidth / 2);
  ctx.stroke();

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const baseline = y + pillHeight / 2 + 0.5;
  let cursor = x + PAD_X;
  ctx.font = FONT_NAME;
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(parts.name, cursor, baseline);
  cursor += nameWidth;
  if (parts.price) {
    ctx.font = FONT_SEP;
    ctx.fillStyle = "rgba(203, 213, 225, 0.7)";
    ctx.fillText(sep, cursor, baseline);
    cursor += sepWidth;
    ctx.font = FONT_PRICE;
    ctx.fillStyle = verified ? "#dcf763" : "#cbd5e1";
    ctx.fillText(parts.price, cursor, baseline);
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Adds (or replaces) the pill texture for one area on the map. Replacing via remove + add keeps
 * the image id stable while letting the label width change with the price text.
 */
export function putPillImage(map: maplibregl.Map, slug: string, name: string, price: number | null, tone: PillTone, focus: boolean): boolean {
  const image = drawPill(name, price, tone, focus);
  if (!image) return false;
  const id = pillImageId(slug, focus);
  if (map.hasImage(id)) map.removeImage(id);
  map.addImage(id, image, { pixelRatio: PILL_DPR });
  return true;
}
