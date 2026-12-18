import type { RouteSummary } from "../features/contracts";

type Shape = HTMLElement;

export type NavigationRouteEnd = { kind: "origin" | "target"; position: { lat: number; lng: number; altitude: number }; label: string; detail: string };

/** The two pins shared by the 3D renderer and its tests. */
export function navigationRouteEnds(route: RouteSummary): [NavigationRouteEnd, NavigationRouteEnd] | null {
  if (route.basis !== "provider") return null;
  const path = route.line
    .filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat))
    .map(([lng, lat]) => ({ lat, lng, altitude: 8 }));
  if (path.length < 2) return null;
  return [
    { kind: "origin", position: path[0], label: "A", detail: "This home" },
    {
      kind: "target",
      position: path[path.length - 1],
      label: "B",
      detail: `${route.label}${route.minutes === null ? "" : ` · ${Math.round(route.minutes)} min`}`,
    },
  ];
}

function endpointTemplate(end: NavigationRouteEnd): HTMLTemplateElement {
  const template = document.createElement("template");
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "display:flex;align-items:center;gap:7px;padding:6px 9px 6px 6px;border:1px solid #ffffff66;border-radius:999px;background:#0b1220ed;color:#fff;font:700 12px Arial,sans-serif;white-space:nowrap;box-shadow:0 5px 18px #0008";
  const badge = document.createElement("strong");
  badge.style.cssText = `display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:${end.kind === "origin" ? "#dcf763" : "#63e7ff"};color:#0b1220;font:800 13px Arial,sans-serif`;
  badge.textContent = end.label;
  const copy = document.createElement("span");
  copy.textContent = end.detail;
  wrapper.append(badge, copy);
  template.content.append(wrapper);
  return template;
}

/** Draw a verified road route directly on Google's photorealistic mesh. */
export function drawNavigationRoute3d(map3d: HTMLElement, lib: Record<string, unknown>, route: RouteSummary | null): Shape[] {
  if (!route) return [];
  const ends = navigationRouteEnds(route);
  if (!ends) return [];
  const Polyline = lib.Polyline3DElement as (new (options: Record<string, unknown>) => Shape) | undefined;
  const Marker = lib.Marker3DElement as (new (options: Record<string, unknown>) => Shape) | undefined;
  const AltitudeMode = lib.AltitudeMode as Record<string, string> | undefined;
  const altitudeMode = AltitudeMode?.RELATIVE_TO_MESH ?? AltitudeMode?.CLAMP_TO_GROUND;
  const path = route.line
    .filter(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat))
    .map(([lng, lat]) => ({ lat, lng, altitude: 4 }));
  if (path.length < 2) return [];
  const shapes: Shape[] = [];
  if (Polyline) {
    for (const [strokeColor, strokeWidth] of [["#07111ef2", 10], ["#dcf763", 5]] as const) {
      const line = new Polyline({ path, strokeColor, strokeWidth, altitudeMode, drawsOccludedSegments: false });
      map3d.append(line);
      shapes.push(line);
    }
  }
  if (Marker) {
    for (const end of ends) {
      const marker = new Marker({ position: end.position, altitudeMode, extruded: false, sizePreserved: true, collisionBehavior: "REQUIRED" });
      marker.dataset.routeEnd = end.kind;
      marker.setAttribute("aria-label", end.kind === "origin" ? "Route starts at this home" : `Route ends at ${route.label}`);
      marker.append(endpointTemplate(end));
      map3d.append(marker);
      shapes.push(marker);
    }
  }
  return shapes;
}

export function clearNavigationRoute3d(shapes: Shape[]): void {
  for (const shape of shapes) shape.remove();
}
