import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { IndexEntry } from "../types";

/**
 * The town chooser at the bottom of the story: the one deliberate way to another town.
 *
 * It shows the chosen town's name. Tapping it opens the list of towns; choosing one hands its slug
 * to the owner, which flies there and opens the story from its Start chapter. The list carries
 * names only, no prices or summaries: those belong to the chosen town alone.
 */

export type TownGroup = { region: string; towns: IndexEntry[] };

/** The towns in `index` grouped by region in the order the index first names each region. */
export function townGroups(index: IndexEntry[], query: string): TownGroup[] {
  const needle = query.trim().toLowerCase();
  const groups: TownGroup[] = [];
  for (const entry of index) {
    if (needle && !entry.name.toLowerCase().includes(needle) && !entry.region.toLowerCase().includes(needle)) continue;
    let group = groups.find((g) => g.region === entry.region);
    if (!group) {
      group = { region: entry.region, towns: [] };
      groups.push(group);
    }
    group.towns.push(entry);
  }
  return groups;
}

export function TownSelector({
  index,
  slug,
  name,
  onPick,
}: {
  index: IndexEntry[];
  slug: string;
  name: string;
  onPick: (slug: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const baseId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => townGroups(index, query), [index, query]);

  const close = () => {
    setOpen(false);
    setQuery("");
    trigger.current?.focus();
  };

  // A town change from anywhere closes the list; the trigger then reads the new name.
  useEffect(() => {
    setOpen(false);
    setQuery("");
  }, [slug]);

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Close the list only: the story's own Escape returns to the county overview.
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== "Tab" || !sheet.current) return;
      // Keep keyboard focus inside the open sheet.
      const inside = Array.from(sheet.current.querySelectorAll<HTMLElement>('button, input, [tabindex]:not([tabindex="-1"])')).filter(
        (node) => !node.hasAttribute("disabled"),
      );
      if (inside.length === 0) return;
      const first = inside[0];
      const last = inside[inside.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !sheet.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const choose = (entry: IndexEntry) => {
    setOpen(false);
    setQuery("");
    if (entry.slug === slug) {
      trigger.current?.focus();
      return;
    }
    onPick(entry.slug);
  };

  return (
    <div className="town-selector">
      <button
        ref={trigger}
        type="button"
        className="town-selector-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Town: ${name}. Choose another town`}
        onClick={() => setOpen(true)}
      >
        <span className="town-selector-label" aria-hidden="true">Town</span>
        <span className="town-selector-name">{name}</span>
        <span className="town-selector-caret" aria-hidden="true">▴</span>
      </button>

      {open &&
        createPortal(
          <div
            className="town-sheet-scrim"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) close();
            }}
          >
            <div className="town-sheet" role="dialog" aria-modal="true" aria-labelledby={`${baseId}-title`} ref={sheet}>
              <header className="town-sheet-head">
                <h2 id={`${baseId}-title`} className="town-sheet-title">
                  Choose a town
                </h2>
                <button type="button" className="town-sheet-close" onClick={close} aria-label="Close the town list">
                  ✕
                </button>
              </header>
              <input
                ref={search}
                type="search"
                className="town-sheet-search"
                placeholder="Search towns"
                aria-label="Search towns"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="town-sheet-list">
                {groups.length === 0 && <p className="town-sheet-empty">No town matches “{query.trim()}”.</p>}
                {groups.map((group) => (
                  <section key={group.region} className="town-sheet-group" aria-label={group.region}>
                    <h3 className="town-sheet-region">{group.region}</h3>
                    <ul>
                      {group.towns.map((entry) => (
                        <li key={entry.slug}>
                          <button
                            type="button"
                            className={`town-sheet-town ${entry.slug === slug ? "is-current" : ""}`}
                            aria-current={entry.slug === slug ? "true" : undefined}
                            onClick={() => choose(entry)}
                          >
                            <span className="town-sheet-town-name">{entry.name}</span>
                            {entry.slug === slug && <span className="town-sheet-here">You are here</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
