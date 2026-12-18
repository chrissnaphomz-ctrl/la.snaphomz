/**
 * The comparison tray: a compact dock along the bottom of the discovery surface, holding up to
 * three areas and the handful of figures that are safe to put side by side at a glance.
 *
 * It is deliberately small. The full table lives in Comparison.tsx, opened from here with
 * "Compare side by side". The tray shows the same four market figures — median, $/sqft, days on
 * market, sale-to-list — plus the one honest line about inventory, because the active feed has
 * only run for some areas, and the drive time to a destination every area measured.
 *
 * Nothing is invented. A missing figure is "—" with its reason. If the areas' sales windows
 * differ, the tray says so above the columns instead of implying one shared period.
 *
 * On phones the figures start folded away, so the dock is one line tall and never covers the
 * results list; the toggle opens it.
 */

import { useMemo, useState } from "react";
import type { ComparisonProps } from "../features/contracts";
import type { DiscoveryEntry } from "./types";
import { MAX_COMPARISON } from "../interaction/types";
import { days, money, percent } from "../lib/format";
import { comparisonPeriod, sharedCommute } from "./Comparison";

type TrayMetric = {
  id: string;
  label: string;
  /** The figure for one area, or "—" with the reason it is missing. */
  read: (entry: DiscoveryEntry) => { text: string; reason: string | null };
};

const missing = (reason: string) => ({ text: "—", reason });

function metrics(destination: string | null): TrayMetric[] {
  return [
    {
      id: "median",
      label: "Median",
      read: (entry) => {
        const value = entry.market.all?.medianPrice;
        return value == null ? missing("No closed sales") : { text: money(value), reason: null };
      },
    },
    {
      id: "ppsf",
      label: "$/sqft",
      read: (entry) => {
        const value = entry.market.all?.medianPpsf;
        return value == null ? missing("Not recorded") : { text: money(value, false), reason: null };
      },
    },
    {
      id: "dom",
      label: "Days on market",
      read: (entry) => {
        const value = entry.market.all?.medianDom;
        return value == null ? missing("Not recorded") : { text: days(value), reason: null };
      },
    },
    {
      id: "sale-to-list",
      label: "Sale-to-list",
      read: (entry) => {
        const value = entry.market.all?.medianSaleToList;
        return value == null ? missing("Not recorded") : { text: percent(value, 1), reason: null };
      },
    },
    {
      id: "active",
      label: "For sale now",
      read: (entry) => {
        const value = entry.inventory.activeListings;
        if (value == null) return missing(entry.inventory.activeCoverage === "unknown" ? "Not tracked here" : "None reported");
        return { text: value.toLocaleString("en-US"), reason: null };
      },
    },
    {
      id: "commute",
      label: destination ? `To ${destination}` : "Drive time",
      read: (entry) => {
        if (!destination) return missing("No shared destination");
        const leg = (entry.commute ?? []).find((item) => item.to === destination);
        if (!leg || leg.minutes == null) return missing("Not measured");
        return { text: `${Math.round(leg.minutes)} min`, reason: null };
      },
    },
  ];
}

export type CompareTrayProps = ComparisonProps & {
  /** Opens the full comparison surface. Without it the tray offers no dead button. */
  onExpand?: () => void;
};

export function CompareTray({ index, ids, onRemove, onAdd, onClose, onInspect, onExpand }: CompareTrayProps) {
  const entries = useMemo(
    () => ids.map((id) => index.entries.find((entry) => entry.slug === id)).filter((entry): entry is DiscoveryEntry => Boolean(entry)),
    [index, ids],
  );
  const period = useMemo(() => comparisonPeriod(entries), [entries]);
  const destination = useMemo(() => sharedCommute(entries), [entries]);
  const rows = useMemo(() => metrics(destination), [destination]);
  // Wide screens have room for the figures; a phone starts with the dock folded to one line.
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 901px)").matches);

  if (entries.length === 0) return null;

  return (
    <aside className={`disc-tray ${open ? "is-open" : ""}`} aria-label="Comparison tray">
      <div className="disc-tray-head">
        <div className="disc-tray-heading">
          <p className="disc-kicker">
            Comparing {entries.length} of {MAX_COMPARISON}
          </p>
          <p className="disc-tray-names">{entries.map((entry) => entry.name).join(" · ")}</p>
        </div>
        <div className="disc-tray-head-actions">
          <button
            type="button"
            className="disc-btn disc-btn-ghost disc-btn-sm"
            aria-expanded={open}
            aria-controls="disc-tray-figures"
            aria-label={open ? "Hide the comparison figures" : "Show the comparison figures"}
            onClick={() => setOpen((value) => !value)}
          >
            Figures
            <span className={`disc-caret ${open ? "is-up" : ""}`} aria-hidden="true" />
          </button>
          {onExpand && (
            <button
              type="button"
              className="disc-btn disc-btn-primary disc-btn-sm"
              onClick={onExpand}
              aria-label="Compare the areas side by side"
            >
              <span className="disc-label-full">Compare side by side</span>
              <span className="disc-label-short" aria-hidden="true">
                Side by side
              </span>
            </button>
          )}
          <button type="button" className="disc-icon-btn disc-icon-btn-sm" onClick={onClose} aria-label="Close the comparison tray">
            ×
          </button>
        </div>
      </div>

      <div id="disc-tray-figures" className="disc-tray-figures" hidden={!open}>
        <p className={`disc-tray-period ${period.identical ? "" : "is-mixed"}`}>{period.text}</p>
        <div className="disc-tray-scroll">
          <table className="disc-tray-table">
            <caption className="disc-sr">Quick comparison of the areas in the tray</caption>
            <thead>
              <tr>
                <td className="disc-tray-corner" />
                {entries.map((entry) => (
                  <th key={entry.slug} scope="col" className="disc-tray-area">
                    <span className="disc-tray-name">{entry.name}</span>
                    <span className="disc-tray-region">{entry.region ?? "Los Angeles"}</span>
                    <span className="disc-tray-area-actions">
                      <button
                        type="button"
                        className="disc-mini"
                        onClick={() => onInspect(entry.slug)}
                        title={`Fly to ${entry.name}; the comparison stays open`}
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        className="disc-mini disc-mini-quiet"
                        onClick={() => onRemove(entry.slug)}
                        aria-label={`Remove ${entry.name} from the comparison`}
                      >
                        Remove
                      </button>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="disc-tray-label">
                    {row.label}
                  </th>
                  {entries.map((entry) => {
                    const cell = row.read(entry);
                    return (
                      <td key={entry.slug} className={`disc-tray-cell ${cell.reason ? "is-missing" : ""}`}>
                        <span className="disc-tray-value">{cell.text}</span>
                        {cell.reason && <span className="disc-tray-reason">{cell.reason}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="disc-tray-foot">
          <p className="disc-tray-note">All home types together. Amenities, hazards and walkability are in the full comparison.</p>
          <button type="button" className="disc-btn disc-btn-ghost disc-btn-sm" onClick={onAdd} disabled={entries.length >= MAX_COMPARISON}>
            Add area
          </button>
        </div>
      </div>
    </aside>
  );
}
