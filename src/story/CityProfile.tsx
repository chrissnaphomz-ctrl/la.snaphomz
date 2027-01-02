/**
 * The city deep-dive hero's profile block: the labelled market facts, the evidence scorecard and
 * the drive times a town's data actually carries, plus the way into the Homes chapter.
 *
 * It sits inside the existing hero chapter (App.tsx), so "Fly in →" on a card and a pick from the
 * bottom TownSelector both land on it without a second drawer. The back link is the same way home
 * as the wordmark: it calls pick("") and returns to the landing list.
 *
 * All the shaping lives in cityProfile.ts (pure, unit-tested); this file only lays the result out.
 */

import { useMemo } from "react";
import type { DiscoveryEntry } from "../discovery/types";
import type { Neighborhood } from "../types";
import { buildCityProfile } from "./cityProfile";

/** "← All neighborhoods": back to the landing list, exactly like the wordmark. */
export function CityBackLink({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="city-back" onClick={onBack} aria-label="Back to all neighborhoods">
      <span aria-hidden="true">←</span> All neighborhoods
    </button>
  );
}

export function CityProfile({
  data,
  entry,
  onBrowseHomes,
}: {
  data: Neighborhood;
  /** The discovery-index entry for this town; null while the index loads or if it is missing. */
  entry: DiscoveryEntry | null;
  /** Scroll the story to the Homes chapter ("What do homes sell for here?"). */
  onBrowseHomes: () => void;
}) {
  const profile = useMemo(() => buildCityProfile(data, entry), [data, entry]);

  return (
    <section className="city-profile" aria-label={`${profile.name} at a glance`}>
      {/* Hero header: Sub-region, Median sale price and Closed sales as labelled figures, with the
          primary action on the same row where there is room. */}
      <div className="cp-head">
        {profile.facts.length > 0 && (
          <dl className="cp-facts">
            {profile.facts.map((fact) => (
              <div key={fact.id} className="cp-fact" data-fact={fact.id}>
                <dt>{fact.label}</dt>
                <dd>
                  {fact.value}
                  {fact.note && <span className="cp-note">{fact.note}</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <button type="button" className="cp-cta" onClick={onBrowseHomes}>
          See what homes sell for in {profile.name} <span aria-hidden="true">→</span>
        </button>
      </div>

      {profile.evidence.length > 0 && (
        <div className="cp-evidence" role="group" aria-label="Evidence: what the data measures">
          <div className="cp-kicker">
            Evidence <span>percentages: share of homes sold, last 12 months</span>
          </div>
          <ul className="cp-chips">
            {profile.evidence.map((item) => (
              <li key={item.id} className="cp-chip" data-evidence={item.id}>
                <span className="cp-chip-label">{item.label}</span>
                <strong className="cp-chip-value">{item.value}</strong>
                {item.note && <span className="cp-note">{item.note}</span>}
              </li>
            ))}
          </ul>
          {profile.evidenceSource && <p className="cp-source">{profile.evidenceSource}</p>}
        </div>
      )}

      {profile.commute.length > 0 && (
        <div className="cp-commute" role="group" aria-label="Drive times from the discovery index">
          <div className="cp-commute-row">
            <div className="cp-kicker">
              Drive times <span>discovery index estimate</span>
            </div>
            <ul className="cp-legs">
              {profile.commute.map((leg) => (
                <li key={leg.id} title={leg.km != null ? `${leg.km} km by road, without traffic` : "without traffic"}>
                  <span className="cp-leg-name">{leg.name}</span>
                  <strong>{leg.minutes} min</strong>
                </li>
              ))}
            </ul>
          </div>
          {profile.commuteSource && <p className="cp-source">{profile.commuteSource}</p>}
        </div>
      )}
    </section>
  );
}
