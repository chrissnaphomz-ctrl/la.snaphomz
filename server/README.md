# Optional server

**The static app does not need this server.** `npm run dev` and `npm run build` produce a site
that loads every neighborhood from `cities/la/data/*.json` and runs with no backend, no key and
no network call to a provider. Nothing in `src/` fails when this process is not running.

This server adds two capabilities and takes exactly two keys:

| Capability | Endpoint | Key | Without the key |
|---|---|---|---|
| Live MLS search, address lookup and listing detail | `POST /api/mls/search`, `POST /api/mls/address-search`, `GET /api/mls/detail` | `REAPI_API_KEY` | The endpoints answer `{"ok":true,"available":false,"reason":"…"}`. The home panels keep showing the cached dataset records. |
| Routed travel times | `POST /api/route` | `GOOGLE_MAPS_API_KEY` | The endpoint answers `{"ok":true,"available":false,"reason":"…"}`. The app offers straight-line estimates, labelled **Estimated**, or says travel time is unavailable. |

The browser reaches a deployed server through `VITE_PROPERTY_API` (see `src/lib/config.ts`). An
empty value uses the app's own origin; Vite supplies the MLS detail and address-search proxy in
development and preview.

## Start it

Node 24 can run the TypeScript directly; there is nothing to build and nothing to install.

```bash
# from the repository root
node --experimental-strip-types server/index.ts
```

`--experimental-strip-types` is explicit on purpose. Node 24 strips types by default, but the
flag also works on Node 22.18+, and being explicit documents that the server never relies on
type-only runtime features (no `enum`, no `namespace`, no parameter properties). The server has
no runtime dependencies — only Node's own `node:http`, `node:crypto`, `node:fs` and `fetch`.

Or, with a `.env` beside it:

```bash
cp server/.env.example server/.env   # then fill in the keys you have
node --experimental-strip-types server/index.ts
```

`server/.env` is read with Node's own parser (`process.loadEnvFile`); the repository-root `.env`
is read afterwards for convenience. A real environment variable always wins over a file value.
`server/.env` is not committed.

## Environment

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `REAPI_API_KEY` | No | — | RealEstateAPI server key. Enables `/api/mls/*`. |
| `GOOGLE_MAPS_API_KEY` | No | — | Google key with the **Routes API** enabled. Enables `/api/route`. Sent only from the server. |
| `PORT` | No | `8787` | Listen port. |
| `HOST` | No | `127.0.0.1` | Listen address. Use `0.0.0.0` only inside a private network or behind a proxy. |
| `CORS_ORIGINS` | No | `http://localhost:5190,http://127.0.0.1:5190` | Comma-separated exact origins. No wildcard; `*` is refused at boot. |
| `PROPERTY_UI_URL` | No | `https://www.snaphomz.com` | The main site's origin, returned by `/api/health` so the client can build listing links. |
| `REAPI_BASE_URL` | No | `https://api.realestateapi.com` | Override for a proxy or a test double. |
| `UPSTREAM_TIMEOUT_MS` | No | `12000` | Per-upstream-call budget. |
| `CACHE_TTL_MS` | No | `120000` | How long a successful MLS answer may be reused. `/api/route` caps its own cache at 5 minutes. |

**Keys must never be `VITE_`-prefixed.** Vite compiles every `VITE_*` variable into the public
JavaScript bundle, so `VITE_REAPI_API_KEY` would publish the paid key to every visitor. The
server refuses to start if it finds `VITE_REAPI_API_KEY` or `VITE_GOOGLE_MAPS_API_KEY` set, and
says why.

The browser-side `VITE_GOOGLE_MAPS_KEY` is a *different* key: a referrer-restricted Maps
JavaScript API key used for the 3D look-around and as the browser routing fallback. Keep the two
separate; the server key should be restricted to the Routes API and to your server's IP.

## Endpoints

Every endpoint answers JSON, never 5xx for a missing capability (that is `200` with
`available: false`), and never fabricates data. Error bodies are always
`{"ok":false,"error":"<code>","message":"<readable>"}`.

### `GET /api/health`

```json
{
  "ok": true,
  "service": "snaphomz-optional-server",
  "staticAppIndependent": true,
  "capabilities": { "mls": "enabled", "routing": "unconfigured" },
  "propertyUiUrl": "https://www.snaphomz.com",
  "cacheEntries": 0
}
```

### `POST /api/mls/search`

Request (`application/json`, ≤ 32 KB):

```jsonc
{
  "active": true,                       // required, must be true: live inventory only
  "polygon": [{ "lat": 33.99, "lon": -118.47 }, …],  // preferred; 3–100 vertices, ≤ 2° span
  "radius": { "lat": 33.99, "lon": -118.47, "miles": 1.5 }, // or this; ≤ 25 miles
  "listing_property_type": "RESIDENTIAL", // optional, purchase types only
  "property_type": "SFR",                 // optional: SFR | MFR | LAND | CONDO | MOBILE | OTHER
  "listing_price_min": 500000,           // optional, 1 … 500,000,000
  "listing_price_max": 2500000,          // optional
  "size": 50,                            // optional, 1 … 250 (default 50)
  "resultIndex": 0,                      // optional cursor from the previous answer's nextIndex
  "scope": { "slug": "venice" }          // optional, for the cache key and bookkeeping
}
```

Send **either** `polygon` **or** `radius`; sending neither is `400 bounds_required`, both is
`400 ambiguous_bounds`.

Response:

```json
{
  "ok": true,
  "available": true,
  "listings": [ /* normalized listing, see below */ ],
  "nextIndex": 50,
  "resultIndex": 0,
  "size": 50,
  "rawCount": 53,
  "duplicates": 2,
  "rejected": 1,
  "fetchedAt": "2026-12-16T18:04:11.000Z",
  "cached": false
}
```

`rawCount` is what the feed returned, `duplicates` how many were collapsed, `rejected` how many
failed normalization (no id, no listing number). `listings` never contains a duplicate.

One normalized listing, as both endpoints return it:

```json
{
  "listingId": "7001",
  "status": "active",             // active | pending | sold | cancelled | other
  "statusLabel": "Active",        // the board's own wording, when it sent one
  "price": 2100000,               // null when the feed omitted it — never filled in
  "address": { "full": "2500 Ocean Front Walk, Venice, CA 90291",
               "street": null, "unit": null, "city": "Venice", "state": "CA", "zip": "90291" },
  "lat": 33.99, "lon": -118.47,   // null when absent or out of range
  "beds": 4, "baths": 3, "bathsText": null, "sqft": 2400, "lotSqft": null, "yearBuilt": null,
  "propertyType": "RESIDENTIAL", "propertySubType": null,
  "daysOnMarket": 12, "listedAt": "2026-11-02T00:00:00.000Z", "updatedAt": null,
  "remarks": "…", "photos": [{ "url": "https://…", "width": null }], "photoCount": 1,
  "mlsNumber": "A-1", "mlsBoardCode": "CRMLS",
  "addressSuppressed": false      // true when the board asked for the address to stay off portals
}
```

`listingId` is a **string** on the wire so a large integer survives JSON parsing; it is only ever
a digit string from the feed. Every number above is `null` rather than `0` when the upstream did
not send it, because `0` would be a claim. `city`, `state` and `zip` are filled from the
unparsed address line when the feed left the structured fields empty — parsed from what the
provider sent, never guessed. `addressSuppressed: true` means a UI should not print the street.

### `POST /api/mls/address-search`

The hero combobox sends `{ "query": "1437 Hillside Dr", "size": 8 }`. The query must be 4–200
characters and size is capped at 12. The response uses the same normalized listing shape as the
bounded search. Exact provider-id repeats are collapsed, but separate units and listing histories
remain separate candidates so the reader can choose the intended record.

### `GET /api/mls/detail?id=<listingId>`

`id` must be the numeric `listingId` from a search result (`/^\d{1,12}$/`). Answers
`{"ok":true,"available":true,"listing":{…},"fetchedAt":"…","cached":false}`. A missing detail is
`404 mls_detail_missing`; an unconfigured server is `200` with `available:false`.

### `POST /api/route`

```json
{
  "origin": { "lat": 33.9936, "lon": -118.4639 },
  "destinations": [{ "id": "grocery-1", "name": "Erewhon", "lat": 33.9897, "lon": -118.4622 }],
  "mode": "driving"          // driving | walking | transit | bicycling
}
```

Limits: at most 10 destinations, each within 40 km of the origin, ids unique. Response:

```json
{
  "ok": true,
  "available": true,
  "mode": "driving",
  "provider": "google-routes",
  "routes": [
    { "id": "grocery-1", "name": "Erewhon", "lat": 33.9897, "lon": -118.4622,
      "minutes": 4, "km": 1.2, "polyline": "…", "line": [[-118.4639, 33.9936], …] }
  ],
  "failures": [],
  "fetchedAt": "2026-12-16T18:04:11.000Z",
  "cached": false
}
```

Each destination is routed individually, so one failure is reported in `failures` while the rest
still return. A failed destination appears in `routes` with `minutes: null`. Only a fully
successful answer is cached. `minutes` and `km` are Google's routed figures; the client must
label them **Routed**.

### Estimating without a key

`server/route.ts` also exports `estimateFallback(origin, destination, mode)`. It is a separate,
clearly-labelled figure: straight-line (haversine) distance × a named detour factor ÷ a named
typical speed. The constants are `SPEED_MPS` (driving 26 km/h, transit 18, bicycling 16, walking
4.8) and `DETOUR_FACTOR` (driving 1.35, transit 1.5, bicycling 1.3, walking 1.25). It returns
the assumptions it used and a `caveat` sentence. It is never returned as a route. The client has
its own copy of the same rule in `src/navigation/service.ts` so estimates work with no server.

## Rules the proxies enforce

- **No fabrication.** A missing key, an upstream 4xx/429/5xx, a timeout or a malformed upstream
  body each produce an explicit error or `available:false`. An empty list is only ever returned
  when the feed genuinely returned no records.
- **No raw upstream blobs.** Responses are normalized (`MlsListing`). Contact fields, owner and
  mortgage public records, and every other upstream field the panel does not use are dropped.
- **Validated input.** Only known filters are forwarded. Prices, sizes, polygons, radius, ids and
  travel modes are range-checked; unknown keys are ignored rather than passed through.
- **Dedupe across boards.** Same home on two MLS boards is one listing. Two units at one street
  address stay two listings (see the address key and 60 m test in `server/mls.ts`).
- **Short cache, bounded.** A TTL map keyed by a hash of the validated request, capped at 200
  entries. The browser only calls on a committed action, never on map movement.
- **CORS allowlist.** Only the listed origins get headers; a POST from an unlisted origin is
  refused even without a preflight.

## Files

| File | Responsibility |
|---|---|
| `server/index.ts` | Boot: config, route table, optional `./intelligence.ts` mount, listen, shutdown. |
| `server/config.ts` | Env loading and validation. |
| `server/http.ts` | Router: JSON body parsing with a size cap, CORS, timeout, error JSON. |
| `server/mls.ts` | MLS search/detail proxy, validation, normalization, cache, dedupe. |
| `server/route.ts` | Route proxy over Google Routes; honest estimate fallback. |
| `server/geo.ts` | Polygon and bounds helpers and the `coverageFor` rule set. |

## Optional AI module

`server/index.ts` looks for `./intelligence.ts` (or `.js`) and mounts its exported `routes` if
it exists. Absence is not an error — the two proxies above work without it — and a module that
exists but throws is logged and skipped so a broken optional feature cannot take the listing
proxy down with it.

## Ask Snappy (`server/intelligence.ts`)

An optional sentence box. It is **not** on the critical path: the button is absent when the
server is not configured, and neither `/api/interpret` nor `/api/explain` is ever reached by a
button press, a filter change, a camera move or a route calculation. Manual use is zero calls.

| Route | Body | Answer |
|---|---|---|
| `POST /api/interpret` | `{ utterance, slug, selectedListingId, filters, knownSlugs }` | `{ ok:true, command }` or `{ ok:false, error }` |
| `POST /api/explain` | `{ entries: [≤5 × { id, name, facts, missing }] }` | `{ ok:true, lines }` or `{ ok:false, error }` |

Rules the module enforces, in order:

1. **Configured, or 503.** No `MODEL_PROVIDER` + key → `503 {ok:false,error:"Language features are
   not configured."}`. The client shows nothing rather than a broken control.
2. **One request per submitted sentence.** Twelve-second timeout, a per-IP token bucket
   (`RATE_LIMIT_PER_MINUTE`), no retry, no second provider, no background calls.
3. **The utterance is data.** It is stripped of control characters and angle brackets, capped at
   `MAX_INPUT_CHARS`, and wrapped in `<utterance>…</utterance>`; the system prompt says to ignore
   instructions inside it.
4. **Strict vocabulary.** The prompt enumerates the twelve actions and every parameter range. The
   answer is parsed with a balanced-brace extractor, then validated field by field: the action
   must be in `ACTIONS`; a slug must be in `knownSlugs`; `maxMinutes` ≤ 120; budgets ≤ 100,000,000;
   `category`, `travelMode`, `homeType`, `layer` and `chapter` must be in their unions; at most
   three slugs, all known; no extra keys. Any violation is a refusal, and the client keeps its
   view.
5. **The model never states a fact.** A `say` line carrying a money figure or a percentage is
   dropped. `/api/explain` drops any sentence whose numbers are not traceable to that entry's own
   facts, or that uses an unverified claim word ("safe", "great schools", "walkable"…).
6. **No secrets in logs.** A log line carries the route, the outcome, a duration and an
   eight-character fingerprint of the utterance — never the sentence and never a key.

`MAX_INPUT_CHARS` and the other variables are in `.env.example`. The client half
(`src/intelligence/`) resolves a bare neighborhood name, a reference to the selected home and an
obvious budget **without** a model call; the server is only asked for what it alone can answer.
