/**
 * Detail for the home the panel has open, and nothing else.
 *
 * The panel opens home A, then home B before A's answer arrives. A's request must be cancelled on
 * the way out, and its answer must be dropped if it lands anyway, so only B's detail can ever be
 * shown. Two guards do that, and both live in `DetailSession` below so they can be tested without a
 * browser:
 *
 *   1. the AbortController — the request is actually cancelled, not just ignored;
 *   2. a request token — an answer that slipped past the abort is compared against the token of the
 *      newest request and dropped when it is stale.
 *
 * The camera `generation` is part of the key too: when the app hands the camera to another view, a
 * detail that arrives afterwards belongs to a home that is no longer open.
 *
 * No request is made on map movement or hover: a session only opens while a home is open, and only
 * when that home carries a listing id.
 */

import { useEffect, useRef, useState } from "react";
import { fetchDetail, type DetailFetch } from "./detail";
import type { DetailState, PropertyRecord } from "./types";

const UNAVAILABLE_NO_ID = "This home has no listing id in the dataset, so there is no MLS detail to load.";

/** What a session asks for: one listing's detail, cancellable. Injectable so tests can delay it. */
export type DetailFetcher = (listingId: string, signal: AbortSignal) => Promise<DetailFetch>;

/**
 * The concurrency policy, free of React.
 *
 * `open` starts a request for one home and returns its cancel function. Opening another home first
 * cancels the previous request and makes its answer inert, whatever order the answers arrive in.
 */
export class DetailSession {
  private token = 0;
  private controller: AbortController | null = null;

  constructor(private readonly fetcher: DetailFetcher = fetchDetail) {}

  /** Cancel whatever is in flight and make every earlier answer inert. */
  cancel(): void {
    this.token += 1;
    this.controller?.abort();
    this.controller = null;
  }

  /**
   * Open `home` (or close when it is null). `report` is called with each state this session owns;
   * it is never called for an answer that belongs to a superseded request.
   */
  open(home: PropertyRecord | null, report: (state: DetailState) => void): void {
    this.cancel();
    const mine = this.token;

    if (!home) {
      report({ status: "idle" });
      return;
    }
    const listingId = home.listingId;
    if (home.detail) {
      report({ status: "ready", listingId, detail: home.detail });
      return;
    }
    if (!listingId) {
      report({ status: "unavailable", listingId: "", reason: UNAVAILABLE_NO_ID });
      return;
    }

    const controller = new AbortController();
    this.controller = controller;
    report({ status: "loading", listingId });

    const settle = (state: DetailState) => {
      // A late answer for a home that is no longer open is dropped, not shown.
      if (this.token !== mine) return;
      report(state);
    };

    this.fetcher(listingId, controller.signal)
      .then((answer) => {
        if (answer.status === "ready") {
          settle({ status: "ready", listingId: answer.listingId, detail: answer.detail });
        } else {
          settle({ status: "unavailable", listingId: answer.listingId, reason: answer.reason });
        }
      })
      .catch((error: unknown) => {
        if ((error as Error)?.name === "AbortError") return;
        settle({
          status: "unavailable",
          listingId,
          reason: error instanceof Error ? error.message : "The listing detail could not be loaded.",
        });
      });
  }
}

export function useProperty(home: PropertyRecord | null, generation: number): DetailState {
  const [state, setState] = useState<DetailState>({ status: "idle" });
  const session = useRef<DetailSession | null>(null);
  if (!session.current) session.current = new DetailSession();

  const listingId = home?.listingId ?? "";
  const recordDetail = home?.detail ?? null;
  const homeId = home?.id ?? null;

  useEffect(() => {
    const live = session.current;
    if (!live) return;
    live.open(home, setState);
    // A new home or camera generation closes the old request; the session makes its answer inert.
    return () => live.cancel();
    // `home` is keyed by id: a new object for the same home must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeId, listingId, generation, recordDetail]);

  return state;
}
