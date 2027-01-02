/**
 * "Help me choose": a lightweight prompt popover that opens upward from the actions row, over the
 * filters. Typing a request or picking a starter chip reads it with `parseRequest` on this device
 * (no network, no model), writes the controls the request names, and says in one sentence why the
 * top results were selected. What the request asked for but no filter can answer is listed back;
 * when nothing can be read, the filters are left unchanged and the popover says so.
 */

import { useEffect, useRef, useState } from "react";
import type { DiscoveryEntry } from "./types";
import type { Filters } from "../interaction/types";
import { applyRequest, choiceSummary, CHOOSER_STARTERS, parseRequest } from "./chooser";
import { rank } from "./rank";

export type ChooserPopoverProps = {
  entries: DiscoveryEntry[];
  filters: Filters;
  onFilters: (filters: Filters) => void;
  onClose: () => void;
};

type Outcome = {
  applied: boolean;
  summary: string;
  unsupported: string[];
  caveats: string[];
};

const EXAMPLE = "Beach access under $1.6M within 30 mins of DTLA";

const NOTHING =
  "Nothing in that request matched a filter, so the filters were left as they were. Try a budget (e.g. under $1.3M), a home type (house or condo), a nearby feature (beach, walkable, quiet, parks), or a neighborhood or region.";

/** The id of the button that owns this popover, so Escape can hand focus back to it. */
export const CHOOSER_TRIGGER_ID = "disc-chooser-trigger";

export function ChooserPopover({ entries, filters, onFilters, onClose }: ChooserPopoverProps) {
  const [text, setText] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Opening the popover puts the cursor in the prompt, ready to type.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // A press anywhere else closes it; the trigger is left to its own toggle so one click never
  // closes and reopens the popover.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (rootRef.current?.contains(target as Node)) return;
      if (target?.closest?.(`#${CHOOSER_TRIGGER_ID}`)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [onClose]);

  const returnFocus = () => document.getElementById(CHOOSER_TRIGGER_ID)?.focus();

  const run = (raw: string) => {
    setText(raw);
    const parsed = parseRequest(raw, entries);
    if (!parsed.matched) {
      // Nothing was understood: the filters stay exactly as they were.
      setOutcome({ applied: false, summary: "", unsupported: parsed.unsupported, caveats: parsed.caveats });
      return;
    }
    const next = applyRequest(filters, parsed);
    onFilters(next);
    const summary = entries.length
      ? choiceSummary(next, rank(entries, next))
      : "Neighborhood data is still loading; the filters are set and the list will update when it arrives.";
    setOutcome({ applied: true, summary, unsupported: parsed.unsupported, caveats: parsed.caveats });
  };

  return (
    <div
      className="disc-chooser-pop"
      id="disc-chooser-pop"
      ref={rootRef}
      role="dialog"
      aria-label="Help me choose"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
          returnFocus();
        }
      }}
    >
      <div className="disc-chooser-pop-head">
        <p className="disc-kicker">Help me choose</p>
        <button
          type="button"
          className="disc-icon-btn disc-icon-btn-sm"
          onClick={() => {
            onClose();
            returnFocus();
          }}
          aria-label="Close the prompt"
        >
          ×
        </button>
      </div>

      <form
        className="disc-chooser-form"
        onSubmit={(event) => {
          event.preventDefault();
          run(text);
        }}
      >
        <label className="disc-sr" htmlFor="disc-chooser-input">
          Describe what you want
        </label>
        <input
          id="disc-chooser-input"
          ref={inputRef}
          className="disc-chooser-input"
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={`Describe what you want, e.g., ${EXAMPLE}`}
          autoComplete="off"
          maxLength={240}
        />
        <button type="submit" className="disc-btn disc-btn-primary disc-btn-sm">
          Find areas
        </button>
      </form>

      <div className="disc-chooser-starters" role="group" aria-label="Starter requests">
        <p className="disc-chooser-label">Start with one of these</p>
        {CHOOSER_STARTERS.map((starter) => (
          <button
            key={starter}
            type="button"
            className={`disc-opt ${text === starter ? "is-on" : ""}`}
            aria-pressed={text === starter}
            onClick={() => run(starter)}
          >
            {starter}
          </button>
        ))}
      </div>

      <div className="disc-chooser-result" aria-live="polite">
        {!outcome && (
          <p className="disc-chooser-hint">
            Sets the price limit, home type and nearby priorities from plain words. Read on this device — nothing is sent.
          </p>
        )}
        {outcome && outcome.applied && outcome.summary && <p className="disc-chooser-summary">{outcome.summary}</p>}
        {outcome && !outcome.applied && <p className="disc-chooser-miss">{NOTHING}</p>}
        {outcome && outcome.caveats.length > 0 && (
          <ul className="disc-chooser-notes" aria-label="How the filters were adjusted">
            {outcome.caveats.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        {outcome && outcome.unsupported.length > 0 && (
          <ul className="disc-chooser-notes is-unsupported" aria-label="Not applied">
            {outcome.unsupported.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
