import { useEffect, useId, useRef, useState } from "react";
import { money } from "../lib/format";
import { canOpenCandidate, searchAddress, type MlsCandidate } from "./client";

export function AddressSearch({ onPick }: { onPick: (candidate: MlsCandidate) => void }) {
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<MlsCandidate[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [message, setMessage] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    request.current?.abort();
    const clean = query.trim();
    if (clean.length < 4) {
      setCandidates([]);
      setState("idle");
      setMessage("");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    const timer = window.setTimeout(() => {
      setState("loading");
      setMessage("");
      void searchAddress(clean, controller.signal).then((result) => {
        if (controller.signal.aborted) return;
        if (result.status === "unavailable") {
          setCandidates([]);
          setState("error");
          setMessage(result.reason);
          return;
        }
        setCandidates(result.candidates);
        setActive(0);
        setState("ready");
        setMessage(result.candidates.length ? "" : "No MLS records matched that address.");
      }).catch(() => undefined);
    }, 450);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const choose = (item: MlsCandidate) => {
    if (!canOpenCandidate(item)) return;
    // The typed text stays as it is. Rewriting it here would re-run the search and reopen the list.
    setCandidates([]);
    setState("idle");
    onPick(item);
  };

  const expanded = candidates.length > 0 || Boolean(message) || state === "loading";
  return (
    <div className="addr-search">
      <label htmlFor={`${listId}-input`}>Search an MLS address</label>
      <div className="addr-search-box">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>
        <input
          id={`${listId}-input`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && candidates.length) { event.preventDefault(); setActive((value) => (value + 1) % candidates.length); }
            else if (event.key === "ArrowUp" && candidates.length) { event.preventDefault(); setActive((value) => (value - 1 + candidates.length) % candidates.length); }
            else if (event.key === "Enter" && candidates[active]) { event.preventDefault(); choose(candidates[active]); }
            else if (event.key === "Escape") { setCandidates([]); setMessage(""); setState("idle"); }
          }}
          role="combobox"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={expanded}
          aria-activedescendant={candidates[active] ? `${listId}-${active}` : undefined}
          autoComplete="street-address"
          placeholder="Enter a street address"
          maxLength={200}
        />
        {state === "loading" && <span className="addr-spinner" aria-label="Searching" />}
      </div>
      {expanded && (
        <div className="addr-results" id={listId} role="listbox" aria-label="Matching MLS records">
          {candidates.map((item, index) => {
            const enabled = canOpenCandidate(item);
            const address = item.addressSuppressed ? "Address withheld by MLS" : item.address.full || "Address unavailable";
            return (
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                id={`${listId}-${index}`}
                key={item.listingId}
                className={index === active ? "is-active" : ""}
                disabled={!enabled}
                onPointerEnter={() => setActive(index)}
                onClick={() => choose(item)}
              >
                <span><strong>{address}</strong><small>{item.statusLabel ?? item.status}{item.mlsNumber ? ` · MLS ${item.mlsNumber}` : ""}</small></span>
                <span><strong>{item.price === null ? "Price unavailable" : money(item.price)}</strong><small>{item.beds === null ? "" : `${item.beds} bd`}{item.sqft === null ? "" : ` · ${item.sqft.toLocaleString()} sqft`}{!enabled ? " · map point unavailable" : ""}</small></span>
              </button>
            );
          })}
          {state === "loading" && <p role="status">Checking the MLS…</p>}
          {message && <p className={state === "error" ? "is-error" : ""} role="status">{message}</p>}
        </div>
      )}
    </div>
  );
}
