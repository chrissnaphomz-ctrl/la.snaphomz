import type { DiscoveryEntry } from "../discovery/types";
import { money } from "../lib/format";
import { PRICE_TITLE, areaPrice, rampGradient, scaleDomain } from "./overviewLayers";
import "./overview-layers.css";

/**
 * The floating layer bar in the top-right of the map. One real toggle, "Price Heatmap"; the
 * pressed state is carried by aria-pressed so it reads the same to assistive tech as it looks on
 * screen.
 */
export function LayerBar({ heatmap, onHeatmap }: {
  heatmap: boolean;
  onHeatmap: (on: boolean) => void;
}) {
  return (
    <div className="ov-bar" role="group" aria-label="Map layers">
      <button
        type="button"
        className="ov-toggle"
        aria-pressed={heatmap}
        onClick={() => onHeatmap(!heatmap)}
        title="Shade each area's approximate data bounds by its median sale price"
      >
        Price Heatmap
      </button>
    </div>
  );
}

/**
 * The legend for the price heatmap, in the bottom-left of the map. It shows the ramp's low and
 * high median prices, a key for areas without a price (only when some have none), and says plainly
 * that the shaded shapes are data bounds rather than city limits.
 */
export function AreaLegend({ entries }: { entries: DiscoveryEntry[] }) {
  const domain = scaleDomain(entries);
  const missing = entries.filter((entry) => areaPrice(entry) === null).length;
  return (
    <div className="ov-legend" role="group" aria-label={`${PRICE_TITLE} legend`}>
      <div className="ov-kicker">{PRICE_TITLE}</div>
      {domain ? (
        <>
          <div className="ov-ramp" style={{ background: rampGradient() }} aria-hidden="true" />
          <div className="ov-scale">
            <span>{money(domain[0])}</span>
            <span>{money(domain[1])}</span>
          </div>
        </>
      ) : (
        <div className="ov-scale"><span>No data yet</span></div>
      )}
      {missing > 0 && (
        <div className="ov-nodata">
          <span className="ov-nodata-key" aria-hidden="true" />
          No data · {missing} area{missing === 1 ? "" : "s"}
        </div>
      )}
      <div className="ov-note">Approximate data bounds, not city limits</div>
    </div>
  );
}
