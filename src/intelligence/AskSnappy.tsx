/**
 * Ask Snappy — the optional sentence box.
 *
 * It is a shortcut, not a gate. The button is absent when the server is not configured, the sheet
 * explains that the manual filters do the same job, and every failure says so plainly and leaves
 * the map exactly where it was. Nothing here runs until the reader presses Send.
 *
 * The model is asked once per submitted sentence. The deterministic pre-pass in interpret.ts
 * answers the common cases ("Venice", "homes under $1.5M") with no request at all.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { AskSnappyProps } from "../features/contracts";
import { PROPERTY_API } from "../lib/config";
import { planCommand } from "./dispatch";
import { interpret, resolveWithoutModel, submitOnce, type KnownArea } from "./interpret";
import type { Command } from "./schema";
// Scoped to `.ask-`, so importing it here cannot affect the story, discovery or property styles.
import "./styles.css";

const displayName = (slug: string): string =>
  slug
    .split("-")
    .map((part) => (part.length <= 2 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ");

/** Examples drawn from the vocabulary the dispatcher actually supports. */
function examplesFor(knownSlugs: string[]): string[] {
  const first = knownSlugs[0];
  const second = knownSlugs[1];
  const list = [
    first ? `Fly to ${displayName(first)}` : "Fly to Venice",
    "Homes under $1.5M",
    "Groceries within a 10-minute walk of this home",
    first && second ? `Compare ${displayName(first)} and ${displayName(second)}` : "Compare two neighborhoods",
    "Show the flood layer",
  ];
  return list;
}

type Phase = "idle" | "working" | "error";

export function AskSnappy({ enabled, slug, selectedListingId, knownSlugs, onCommand, open, onOpenChange }: AskSnappyProps) {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const guard = useRef(submitOnce());
  const baseId = useId();

  const names = useMemo<KnownArea[]>(() => knownSlugs.map((item) => ({ slug: item, name: displayName(item) })), [knownSlugs]);
  const examples = useMemo(() => examplesFor(knownSlugs), [knownSlugs]);

  const close = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    guard.current.reset();
    setPhase("idle");
    setMessage(null);
    setHint(null);
    onOpenChange(false);
    restoreRef.current?.focus();
  }, [onOpenChange]);

  // Open: remember where focus was, move it into the sheet, and trap it there.
  useEffect(() => {
    if (!open) return;
    restoreRef.current = (document.activeElement as HTMLElement | null) ?? null;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== "Tab" || !sheetRef.current) return;
      const focusable = sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, close]);

  // Closing from the parent (a command ran) must also release the abort controller.
  useEffect(() => {
    if (open) return;
    abortRef.current?.abort();
    abortRef.current = null;
  }, [open]);

  const run = useCallback(
    async (utterance: string) => {
      const trimmed = utterance.trim();
      if (!trimmed || phase === "working") return;
      if (!guard.current.accept(trimmed)) return;

      setPhase("working");
      setMessage(null);
      setHint(null);

      const finish = (command: Command | null, error: string | null) => {
        guard.current.reset();
        if (!command) {
          setPhase("error");
          setMessage(error ?? "I could not turn that into a map action.");
          return;
        }
        // Validate against the live index before handing it on. A refusal keeps the view as it is.
        const plan = planCommand(command, { slug, selectedListingId, knownSlugs });
        if (!plan.ok) {
          setPhase("error");
          setMessage(plan.message);
          setHint(plan.needs === "selection" ? "Open a home on the map first." : null);
          return;
        }
        onCommand(command);
        onOpenChange(false);
      };

      // The deterministic pre-pass: no network, no model, no wait.
      const local = resolveWithoutModel(trimmed, knownSlugs, { slug, selectedListingId, names });
      if (local) {
        finish(local, null);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      const response = await interpret(
        {
          utterance: trimmed,
          slug,
          selectedListingId,
          filters: { budgetMax: null, homeType: null, lifestyle: [] },
          knownSlugs,
        },
        { baseUrl: PROPERTY_API, signal: controller.signal },
      );
      abortRef.current = null;
      if (controller.signal.aborted) {
        guard.current.reset();
        setPhase("idle");
        return;
      }
      finish(response.ok ? response.command : null, response.ok ? null : response.error);
    },
    [phase, slug, selectedListingId, knownSlugs, names, onCommand, onOpenChange],
  );

  if (!enabled) return null;

  return (
    <>
      {!open && (
        <button type="button" className="ask-pill" onClick={() => onOpenChange(true)} aria-haspopup="dialog" aria-expanded={false}>
          <span className="ask-pill-dot" aria-hidden="true" />
          Ask Snappy
        </button>
      )}

      {open && (
        <div className="ask-scrim" onPointerDown={(event) => event.target === event.currentTarget && close()}>
          <div
            className="ask-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${baseId}-title`}
            aria-describedby={`${baseId}-note`}
            ref={sheetRef}
          >
            <header className="ask-head">
              <h2 id={`${baseId}-title`} className="ask-title">
                Ask Snappy
              </h2>
              <button type="button" className="ask-close" onClick={close} aria-label="Close Ask Snappy">
                ✕
              </button>
            </header>

            <form
              className="ask-form"
              onSubmit={(event) => {
                event.preventDefault();
                void run(text);
              }}
            >
              <label className="ask-label" htmlFor={`${baseId}-input`}>
                What do you want to see?
              </label>
              <div className="ask-row">
                <input
                  id={`${baseId}-input`}
                  ref={inputRef}
                  className="ask-input"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Venice, or homes under $1.5M"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={280}
                  disabled={phase === "working"}
                />
                {phase === "working" ? (
                  <button type="button" className="ask-send ask-cancel" onClick={() => abortRef.current?.abort()}>
                    Cancel
                  </button>
                ) : (
                  <button type="submit" className="ask-send" disabled={text.trim().length < 2}>
                    Send
                  </button>
                )}
              </div>
            </form>

            <ul className="ask-examples" aria-label="Examples of supported requests">
              {examples.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    className="ask-example"
                    onClick={() => {
                      setText(example);
                      void run(example);
                    }}
                    disabled={phase === "working"}
                  >
                    {example}
                  </button>
                </li>
              ))}
            </ul>

            <p className="ask-note" id={`${baseId}-note`}>
              Runs once, when you press Send. Everything else — search, filters, layers, routes — works without it.
            </p>

            <div className="ask-live" role="status" aria-live="polite">
              {phase === "working" && <span className="ask-working">Reading your request…</span>}
              {phase === "error" && message && (
                <span className="ask-error">
                  {message}
                  {hint ? ` ${hint}` : ""} The filters still work.
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default AskSnappy;
