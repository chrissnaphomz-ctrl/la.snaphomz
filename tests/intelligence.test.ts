/**
 * The optional language layer, tested where it can be tested without a network.
 *
 * Three things are asserted, and each maps to a rule in 06-intelligence/AI.md:
 *
 *   1. The deterministic pre-pass resolves the common requests with NO model call, and returns
 *      null (rather than guessing) when a model is genuinely needed.
 *   2. A model answer is validated field by field, and anything unexpected is refused so the
 *      caller keeps the view it already had.
 *   3. A command is validated a second time against the live index before it runs, and a refusal
 *      changes nothing.
 *
 * Nothing here reaches a provider. `interpret` is exercised against a local http server that
 * stands in for it, so the timeout and error paths are real rather than mocked.
 */

import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { dispatchCommand, planCommand, type DispatchContext } from "../src/intelligence/dispatch";
import { interpret, matchArea, parseMinutes, parseMoney, resolveWithoutModel, submitOnce, validateResponse } from "../src/intelligence/interpret";
import { ACTIONS, TOGGLEABLE_LAYERS, type InterpretRequest } from "../src/intelligence/schema";

const SLUGS = ["venice", "marina-del-rey", "santa-monica", "culver-city", "mar-vista", "palos-verdes"];
const NAMES = [
  { slug: "venice", name: "Venice" },
  { slug: "marina-del-rey", name: "Marina del Rey" },
  { slug: "santa-monica", name: "Santa Monica" },
  { slug: "culver-city", name: "Culver City" },
  { slug: "mar-vista", name: "Mar Vista" },
  { slug: "palos-verdes", name: "Palos Verdes Peninsula" },
];

const base = { slug: "venice", selectedListingId: "19-12345", knownSlugs: SLUGS };

const REQUEST: InterpretRequest = {
  utterance: "take me somewhere",
  slug: null,
  selectedListingId: null,
  filters: { budgetMax: null, homeType: null, lifestyle: [] },
  knownSlugs: SLUGS,
};

/** Every callback recorded, so a test can assert both what ran and what did not. */
function recorder(): { context: DispatchContext; calls: string[] } {
  const calls: string[] = [];
  const context: DispatchContext = {
    ...base,
    flyToNeighborhood: (slug) => calls.push(`fly:${slug}`),
    showProperties: (patch) => calls.push(`properties:${JSON.stringify(patch)}`),
    focusProperty: (id) => calls.push(`focus:${id}`),
    showNearby: (category, minutes, mode) => calls.push(`nearby:${category}:${minutes}:${mode}`),
    calculateRoute: (destination, mode) => calls.push(`route:${JSON.stringify(destination)}:${mode}`),
    toggleLayer: (id) => calls.push(`layer:${id}`),
    compareNeighborhoods: (slugs) => calls.push(`compare:${slugs.join(",")}`),
    startTour: (chapter) => calls.push(`tour:${chapter ?? ""}`),
    resumeTour: () => calls.push("resume"),
    showMarketTrends: () => calls.push("trends"),
    clarify: (question) => calls.push(`clarify:${question}`),
  };
  return { context, calls };
}

/* ---------------------------------------------------------------- 1. the pre-pass */

describe("resolveWithoutModel", () => {
  it("resolves a bare neighborhood name to a fly, with no model", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const out = resolveWithoutModel("Venice", SLUGS, { slug: null, selectedListingId: null });
    expect(out).toEqual({ action: "fly_to_neighborhood", parameters: { slug: "venice" }, say: "Flying to venice." });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("ignores filler around the name", () => {
    expect(resolveWithoutModel("show me venice", SLUGS, { slug: null, selectedListingId: null })?.action).toBe("fly_to_neighborhood");
  });

  it("matches a multi-word display name", () => {
    const out = resolveWithoutModel("take me to Marina del Rey", SLUGS, { slug: null, selectedListingId: null, names: NAMES });
    expect(out?.parameters.slug).toBe("marina-del-rey");
  });

  it("prefers the longest area match", () => {
    expect(matchArea("mar vista vs marina del rey", SLUGS, NAMES)).toBe("marina-del-rey");
  });

  it("resolves a reference to the selected home", () => {
    expect(resolveWithoutModel("this home", SLUGS, { slug: "venice", selectedListingId: "19-1" })).toEqual({
      action: "focus_property",
      parameters: { listingId: "19-1" },
      say: "Opening the selected home.",
    });
  });

  it("asks locally when 'this home' names nothing selected, instead of spending a call", () => {
    const out = resolveWithoutModel("this home", SLUGS, { slug: "venice", selectedListingId: null });
    expect(out?.action).toBe("clarify");
    expect(out?.parameters.question).toMatch(/Open a home/);
  });

  it("resolves a budget request without narrowing the home type", () => {
    // "Homes" is generic here: a budget search must not silently become a houses-only search.
    const out = resolveWithoutModel("show homes under $1.5M", SLUGS, { slug: "venice", selectedListingId: null });
    expect(out?.action).toBe("show_properties");
    expect(out?.parameters.budgetMax).toBe(1_500_000);
    expect(out?.parameters.homeType).toBe("any");
  });

  it("narrows only on an unambiguous home type", () => {
    expect(resolveWithoutModel("condos under $900k", SLUGS, { slug: "venice", selectedListingId: null })?.parameters.homeType).toBe("condo");
    expect(resolveWithoutModel("houses under $2M", SLUGS, { slug: "venice", selectedListingId: null })?.parameters.homeType).toBe("house");
  });

  it("resolves the AI.md example sentence deterministically", () => {
    const out = resolveWithoutModel("groceries within a ten-minute walk of this home", SLUGS, { slug: "venice", selectedListingId: "19-1" });
    expect(out).toEqual({
      action: "show_nearby",
      parameters: { origin: "selected_property", category: "grocery", travelMode: "walking", maxMinutes: 10 },
      say: "Finding grocery near this home.",
    });
  });

  it("resolves a comparison of two named areas", () => {
    expect(resolveWithoutModel("compare venice and santa monica", SLUGS, { slug: null, selectedListingId: null })?.parameters.slugs).toEqual([
      "venice",
      "santa-monica",
    ]);
  });

  it("defers a question to the model", () => {
    expect(resolveWithoutModel("which is better for me?", SLUGS, { slug: null, selectedListingId: null })).toBeNull();
  });

  it("defers a compound preference it cannot verify", () => {
    expect(resolveWithoutModel("cheap but quiet and near a good school", SLUGS, { slug: null, selectedListingId: null })).toBeNull();
  });

  it("defers nonsense rather than inventing an action", () => {
    expect(resolveWithoutModel("asdfghjkl", SLUGS, { slug: null, selectedListingId: null })).toBeNull();
  });

  it("never resolves an area that is not in the index", () => {
    expect(resolveWithoutModel("Atlantis", SLUGS, { slug: null, selectedListingId: null })).toBeNull();
  });
});

describe("parsers", () => {
  it("reads money only when a figure is unambiguous", () => {
    expect(parseMoney("$1.5M")).toBe(1_500_000);
    expect(parseMoney("under 900k")).toBe(900_000);
    expect(parseMoney("1,250,000")).toBe(1_250_000);
    expect(parseMoney("within 10 minutes")).toBeNull();
  });

  it("reads minutes from digits and from words", () => {
    expect(parseMinutes("ten-minute walk")).toBe(10);
    expect(parseMinutes("within 20 min")).toBe(20);
    expect(parseMinutes("a while")).toBeNull();
  });
});

/* ---------------------------------------------------------------- 2. validation */

describe("validateResponse", () => {
  it("accepts a command in the vocabulary", () => {
    expect(validateResponse({ ok: true, command: { action: "fly_to_neighborhood", parameters: { slug: "venice" } } }, REQUEST).ok).toBe(true);
  });

  it("refuses an action the app does not have", () => {
    expect(validateResponse({ ok: true, command: { action: "run_shell", parameters: {} } }, REQUEST).ok).toBe(false);
  });

  it("refuses a slug the app cannot fly to", () => {
    expect(validateResponse({ ok: true, command: { action: "fly_to_neighborhood", parameters: { slug: "atlantis" } } }, REQUEST).ok).toBe(false);
  });

  it("refuses a layer the map does not have", () => {
    expect(validateResponse({ ok: true, command: { action: "toggle_layer", parameters: { layer: "nukes" } } }, REQUEST).ok).toBe(false);
  });

  it("refuses a listing the reader has not selected", () => {
    const bad = { ok: true, command: { action: "focus_property", parameters: { listingId: "19-999" } } };
    expect(validateResponse(bad, { ...REQUEST, selectedListingId: "19-1" }).ok).toBe(false);
  });

  it("refuses a non-object answer", () => {
    expect(validateResponse("nope", REQUEST).ok).toBe(false);
    expect(validateResponse({ ok: true, command: null }, REQUEST).ok).toBe(false);
  });
});

describe("submitOnce", () => {
  it("drops a duplicate submission inside the window", () => {
    const guard = submitOnce(4000);
    expect(guard.accept("venice")).toBe(true);
    expect(guard.accept("venice")).toBe(false);
    guard.reset();
    expect(guard.accept("venice")).toBe(false);
  });

  it("drops a second submission while the first is in flight", () => {
    const guard = submitOnce(0);
    expect(guard.accept("one")).toBe(true);
    expect(guard.accept("two")).toBe(false);
  });
});

describe("dispatchCommand", () => {
  it("runs the same action the manual control runs", () => {
    const { context, calls } = recorder();
    const result = dispatchCommand({ action: "fly_to_neighborhood", parameters: { slug: "santa-monica" } }, context);
    expect(result.ok).toBe(true);
    expect(calls).toEqual(["fly:santa-monica"]);
  });

  it("refuses an unknown slug and changes nothing", () => {
    const { context, calls } = recorder();
    const result = dispatchCommand({ action: "fly_to_neighborhood", parameters: { slug: "atlantis" } }, context);
    expect(result.ok).toBe(false);
    expect(result.needs).toBe("destination");
    expect(calls).toEqual([]);
  });

  it("asks for a home when a nearby search needs one", () => {
    const { context } = recorder();
    const plan = planCommand({ action: "show_nearby", parameters: { origin: "selected_property", category: "grocery" } }, { ...context, selectedListingId: null });
    expect(plan.ok).toBe(false);
    expect(plan.needs).toBe("selection");
  });

  it("drops a slug that arrived beside valid ones", () => {
    const { context, calls } = recorder();
    const result = dispatchCommand({ action: "compare_neighborhoods", parameters: { slugs: ["venice", "santa-monica", "atlantis"] } }, context);
    expect(result.ok).toBe(true);
    expect(calls).toEqual(["compare:venice,santa-monica"]);
  });

  it("refuses a comparison with fewer than two real areas", () => {
    const { context, calls } = recorder();
    expect(dispatchCommand({ action: "compare_neighborhoods", parameters: { slugs: ["venice", "atlantis"] } }, context).ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("clamps an out-of-range time rather than trusting it", () => {
    const { context, calls } = recorder();
    dispatchCommand({ action: "show_nearby", parameters: { category: "park", maxMinutes: 5000 } }, context);
    expect(calls).toEqual(["nearby:park:10:walking"]);
  });

  it("passes a clarify question through as a question", () => {
    const { context } = recorder();
    const result = planCommand({ action: "clarify", parameters: { question: "Which neighborhood?" } }, context);
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Which neighborhood?");
  });
});

/* ---------------------------------------------------------------- 3. the wire */

describe("interpret", () => {
  let upstream: Server;
  let baseUrl = "";
  let reply = "";
  let status = 200;

  beforeAll(async () => {
    upstream = createServer(async (req, res) => {
      for await (const _chunk of req) void _chunk;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(reply);
    });
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    const address = upstream.address();
    baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  });

  afterAll(() => upstream.close());

  it("round-trips a valid command", async () => {
    status = 200;
    reply = JSON.stringify({ ok: true, command: { action: "fly_to_neighborhood", parameters: { slug: "venice" } } });
    const out = await interpret(REQUEST, { baseUrl });
    expect(out.ok).toBe(true);
  });

  it("hides the feature on 503", async () => {
    status = 503;
    reply = JSON.stringify({ ok: false, error: "Language features are not configured." });
    expect(await interpret(REQUEST, { baseUrl })).toEqual({ ok: false, error: "Language layer unavailable — the filters still work." });
  });

  it("returns an honest rate-limit message on 429", async () => {
    status = 429;
    reply = JSON.stringify({ ok: false, error: "slow down" });
    const out = await interpret(REQUEST, { baseUrl });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toMatch(/Too many requests/);
  });

  it("refuses a slug the server let through", async () => {
    status = 200;
    reply = JSON.stringify({ ok: true, command: { action: "fly_to_neighborhood", parameters: { slug: "atlantis" } } });
    expect((await interpret(REQUEST, { baseUrl })).ok).toBe(false);
  });

  it("times out and reports the filters still work", async () => {
    status = 200;
    reply = JSON.stringify({ ok: true, command: { action: "resume_tour", parameters: {} } });
    const slow = createServer(async (_req, res) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(reply);
    });
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", resolve));
    const address = slow.address();
    const slowUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
    const out = await interpret(REQUEST, { baseUrl: slowUrl, timeoutMs: 100 });
    expect(out.ok).toBe(false);
    slow.close();
  });

  it("does nothing when no server is configured", async () => {
    expect((await interpret(REQUEST, { baseUrl: "" })).ok).toBe(false);
  });
});

/* ---------------------------------------------------------------- 4. vocabulary parity */

/**
 * server/intelligence.ts copies the vocabulary rather than importing it, so it has no relative
 * import and `node server/index.ts` can load it. This is the check that keeps the copy honest:
 * add an action to one and this fails until the other matches.
 */
describe("schema parity with the server", () => {
  it("lists the same actions in the same order", async () => {
    const server = await import("../server/intelligence.ts");
    expect([...server.ACTIONS]).toEqual([...ACTIONS]);
  });

  it("allows the same layers in the same order", async () => {
    const server = await import("../server/intelligence.ts");
    expect([...server.TOGGLEABLE_LAYERS]).toEqual([...TOGGLEABLE_LAYERS]);
  });
});
