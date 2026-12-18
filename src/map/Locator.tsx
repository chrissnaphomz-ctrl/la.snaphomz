import { useMemo } from "react";
import type { LocatorProps } from "../features/contracts";

/**
 * The compact locator: a small inset that shows where the camera is inside the county, so a
 * reader zoomed into one block still knows where they are. Drawn as SVG from data the app already
 * has (the county bounds and each area's centre) — no second map instance, no extra tiles.
 */
export function Locator({ center, bounds, areas, currentSlug, visible, onPick }: LocatorProps) {
  const width = 172;
  const height = 120;
  const pad = 10;

  const frame = useMemo(() => {
    const west = bounds[0][0];
    const south = bounds[0][1];
    const east = bounds[1][0];
    const north = bounds[1][1];
    const spanX = Math.max(1e-6, east - west);
    const spanY = Math.max(1e-6, north - south);
    // Keep the aspect honest: fit the wider dimension and letterbox the other.
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
    const offsetX = (width - spanX * scale) / 2;
    const offsetY = (height - spanY * scale) / 2;
    const project = (lon: number, lat: number): [number, number] => [offsetX + (lon - west) * scale, height - (offsetY + (lat - south) * scale)];
    return { project, box: { x: offsetX, y: offsetY, w: spanX * scale, h: spanY * scale } };
  }, [bounds]);

  if (!visible) return null;

  const [cx, cy] = frame.project(center[0], center[1]);

  return (
    <div className="loc" role="group" aria-label="Where you are in the county">
      <svg width={width} height={height} role="img" aria-label="Inset map of Los Angeles County neighborhoods">
        <rect x={frame.box.x} y={frame.box.y} width={frame.box.w} height={frame.box.h} fill="rgba(11,18,32,0.6)" stroke="rgba(255,255,255,0.22)" strokeWidth="1" rx="3" />
        {areas.map((area) => {
          const [x, y] = frame.project(area.center[0], area.center[1]);
          const here = area.slug === currentSlug;
          return (
            <g key={area.slug}>
              <circle cx={x} cy={y} r={here ? 3.4 : 1.8} fill={here ? "#DCF763" : "rgba(255,255,255,0.55)"} />
              {here && <circle cx={x} cy={y} r={7} fill="none" stroke="#DCF763" strokeWidth="1" opacity="0.55" />}
            </g>
          );
        })}
        {/* A crosshair at the camera's own centre, so the inset shows the view, not just the area. */}
        <g transform={`translate(${cx} ${cy})`} opacity="0.9">
          <circle r="4" fill="none" stroke="#DCF763" strokeWidth="1.5" />
          <path d="M-8 0h4M4 0h4M0 -8v4M0 4v4" stroke="#DCF763" strokeWidth="1.2" strokeLinecap="round" />
        </g>
      </svg>
      <div className="loc-label">{areas.find((a) => a.slug === currentSlug)?.name ?? "Los Angeles"}</div>
      {/* Area dots are clickable through invisible hit targets, for a quick hop. */}
      <div className="loc-hits">
        {areas.map((area) => {
          const [x, y] = frame.project(area.center[0], area.center[1]);
          return (
            <button
              key={area.slug}
              type="button"
              className="loc-hit"
              style={{ left: x - 8, top: y - 8 }}
              aria-label={`Go to ${area.name}`}
              title={area.name}
              onClick={() => onPick(area.slug)}
            />
          );
        })}
      </div>
    </div>
  );
}
