import type { Label, Tone } from "../story/chapters";
import type { Route } from "../types";

type Shape = HTMLElement;
type Map3D = HTMLElement;
type Lib = Record<string, unknown>;

const COLOURS: Record<Tone, string> = {
  lime: "#dcf763",
  red: "#fb7185",
  blue: "#60a5fa",
  orange: "#fb923c",
  purple: "#c084fc",
  white: "#ffffff",
  green: "#34d399",
};

function xml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!);
}

function clipped(value: string | undefined, limit: number): string {
  if (!value) return "";
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}

/** A compact, size-preserved label that Google anchors directly to the photorealistic mesh. */
function labelTemplate(label: Label): HTMLTemplateElement {
  const title = clipped(label.title, 34);
  const value = clipped(label.value, 42);
  const longest = Math.max(title.length, value.length);
  const width = Math.max(92, Math.min(300, 30 + longest * 7.1));
  const height = value ? 49 : 31;
  const colour = COLOURS[label.tone ?? "white"];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height + 9}" viewBox="0 0 ${width} ${height + 9}">` +
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="7" fill="#0b0e14e8" stroke="${colour}" stroke-width="1.5"/>` +
    `<path d="M${width / 2 - 5} ${height - 1} L${width / 2} ${height + 8} L${width / 2 + 5} ${height - 1}Z" fill="${colour}"/>` +
    `<text x="12" y="19" font-family="Arial,sans-serif" font-size="12" font-weight="700" fill="${colour}">${xml(title)}</text>` +
    (value ? `<text x="12" y="38" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#fff">${xml(value)}</text>` : "") +
    `</svg>`;
  const template = document.createElement("template");
  const image = document.createElement("img");
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  image.alt = "";
  template.content.append(image);
  return template;
}

/**
 * Draw the current chapter's labels and routed commute lines on Google 3D. The MapLibre versions
 * remain the no-key fallback; these shapes prevent them disappearing behind the photorealistic
 * backdrop when Google 3D is active.
 */
export function drawStoryOverlays(map3d: Map3D, lib: Lib, labels: Label[], routes: Route[]): Shape[] {
  const shapes: Shape[] = [];
  const Marker = lib.Marker3DElement as (new (options: Record<string, unknown>) => Shape) | undefined;
  const Polyline = lib.Polyline3DElement as (new (options: Record<string, unknown>) => Shape) | undefined;
  const AltitudeMode = lib.AltitudeMode as Record<string, string> | undefined;
  const altitudeMode = AltitudeMode?.RELATIVE_TO_MESH ?? AltitudeMode?.CLAMP_TO_GROUND;

  if (Polyline) {
    for (const route of routes) {
      if (route.line.length < 2) continue;
      const path = route.line.map(([lng, lat]) => ({ lat, lng, altitude: 3 }));
      for (const [strokeColor, strokeWidth] of [["#07111ee6", 8], ["#dcf763", 4]] as const) {
        const line = new Polyline({ path, strokeColor, strokeWidth, altitudeMode, drawsOccludedSegments: false });
        map3d.append(line);
        shapes.push(line);
      }
    }
  }

  if (Marker) {
    for (const label of labels) {
      if (!Number.isFinite(label.lat) || !Number.isFinite(label.lon)) continue;
      const marker = new Marker({
        position: { lat: label.lat, lng: label.lon, altitude: 5 },
        altitudeMode,
        extruded: false,
        sizePreserved: true,
        collisionBehavior: "REQUIRED",
      });
      marker.append(labelTemplate(label));
      map3d.append(marker);
      shapes.push(marker);
    }
  }
  return shapes;
}

export function clearStoryOverlays(shapes: Shape[]): void {
  for (const shape of shapes) shape.remove();
}
