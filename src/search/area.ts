import type { DiscoveryEntry } from "../discovery/types";
import { distanceM } from "../lib/geo";

/**
 * Resolve an MLS point to the discovery area that should host its property view.
 *
 * Discovery bounds are approximate sales extents, not municipal boundaries, so a valid address
 * can sit a few metres outside every box. Prefer a containing box; otherwise use the box whose
 * edge is nearest to the address. The centre distance is a stable tie-break for overlapping boxes.
 */
export function areaForAddress(entries: DiscoveryEntry[], lon: number, lat: number): DiscoveryEntry | null {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || entries.length === 0) return null;

  const scored = entries.map((entry) => {
    const [[west, south], [east, north]] = entry.bounds;
    const edge: [number, number] = [Math.max(west, Math.min(east, lon)), Math.max(south, Math.min(north, lat))];
    return {
      entry,
      edgeDistance: distanceM([lon, lat], edge),
      centerDistance: distanceM([lon, lat], entry.center),
    };
  });

  scored.sort((a, b) => a.edgeDistance - b.edgeDistance || a.centerDistance - b.centerDistance || a.entry.slug.localeCompare(b.entry.slug));
  return scored[0]?.entry ?? null;
}
