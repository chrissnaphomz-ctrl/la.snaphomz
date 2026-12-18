# Browser journeys (Playwright)

The acceptance table in `SnapHomz_Implementation/07-qa/ACCEPTANCE.md`, run against a real browser.

## Prerequisites

```bash
npm ci
npx playwright install chromium      # browsers are cached in ~/.cache/ms-playwright
```

`@playwright/test` is the runner. If it is not in `package.json` (it is installed with
`--no-save` in this branch so the app's dependency list is unchanged), install it once:

```bash
npm i -D @playwright/test@1.66.0
```

## Run it

```bash
# 1. Build the bundle the suite will test
npm run build

# 2. Run the journeys. The config starts `vite preview` on port 5190 itself, and reuses one
#    already running on that port.
npx playwright test --config tests/e2e/playwright.config.ts
```

Against a server you started yourself (a dev server, or a preview on another port):

```bash
npm run dev                          # http://localhost:5190
E2E_BASE_URL=http://localhost:5190 npx playwright test --config tests/e2e/playwright.config.ts
```

When `E2E_BASE_URL` is set the config starts nothing, so you always know which build you tested.
When it is not set, the config starts `vite preview`, which serves `dist/` — so `npm run build` must
have run since the last source change, or the suite tests a stale bundle.

Useful variations:

```bash
# One journey, headed, so you can watch it
npx playwright test --config tests/e2e/playwright.config.ts -g "drag stops a flight" --headed

# The phone viewport project only (the whole suite at Pixel 7 size)
npx playwright test --config tests/e2e/playwright.config.ts --project=mobile-chromium

# Open the last failure's trace
npx playwright show-trace test-results/<test>/trace.zip
```

`E2E_BASE_URL` defaults to `http://localhost:5190`, the port `vite.config.ts` pins for both dev and
preview.

## Viewport: 1024 x 640, on purpose

The desktop project runs at 1024 x 640 rather than 1440 x 900. With no GPU, MapLibre rasterises
every tile in software: at 1440 x 900 a single drag took 20 seconds and the frame loop stalled at
about 2 fps, while the same page at 1024 x 640 ran at 60 fps in the same browser. The smaller
viewport measures app behaviour instead of rasteriser speed. A real GPU has no trouble at
1440 x 900; the layout itself is checked at both sizes by the mobile project and by hand.

## What is emulated and what is real

| Thing | How it is exercised | Real or emulated |
|---|---|---|
| Chromium | Playwright's bundled Chromium 1259 | Real browser |
| GPU / WebGL | `--use-gl=swiftshader` software rasteriser | **Emulated** — no GPU, so frame timing is not representative |
| Map tiles | Live Esri imagery, AWS terrain, OpenFreeMap vectors | Real network, real tiles |
| Phone viewport (390 x 844) | `viewport`, `hasTouch`, `isMobile` in the mobile project | **Emulated** — no real touch digitiser, no safe-area insets |
| Phone viewport (Pixel 7, 412 x 915) | The `mobile-chromium` project runs the whole suite at this size | **Emulated** |
| Reduced motion | `page.emulateMedia({ reducedMotion: "reduce" })` | **Emulated** media query |
| Google Maps, property API, AI | Not configured; requests to them are aborted | **Absent by design** — the app must work without them |
| Paid providers | Every request to `api.realestateapi.com` or `generativelanguage` fails the test | Blocked, never called |

Real-device checks still needed: iOS Safari and Android Chrome touch gestures, safe-area insets on a
notched phone, and frame rate on a real GPU.

## Known limitation: the map is a canvas

The map is a WebGL canvas. Nothing here asserts pixels, and a screenshot diff would be meaningless:
the camera drifts, tiles stream in, and the software rasteriser draws differently from a GPU.

Camera claims are made instead through a small test hook that `App.tsx` writes on every move:

```ts
document.documentElement.dataset.camera = `${centre.lng.toFixed(6)},${centre.lat.toFixed(6)},${map.getZoom().toFixed(4)},${map.getPitch().toFixed(2)},${map.getBearing().toFixed(2)}`;
```

Read it in a test with `document.documentElement.dataset.camera`. If the hook is absent, every test
that needs it **skips with a reason naming it** rather than passing on a guess. That is deliberate:
a camera assertion without the hook would be a lie.

## How a missing feature is reported

Two mechanisms, both honest:

- **`test.skip` with a reason** — the UI for a row does not exist yet. The reason names the selector
  that was looked for, e.g. `no discovery rows ([data-disc-row]) on the landing page yet`. The test
  starts running the moment the feature lands; nothing needs editing.
- **`test.fixme` with a `DEFECT:` prefix** — the feature exists but does not meet the row. These are
  counted separately in the report so a real defect is never mistaken for an unfinished feature.

A failed wait goes through `need()`, which names the acceptance row and what it was waiting for,
instead of surfacing a bare 30-second timeout.

## The rows

| Acceptance row | Spec | Runs when |
|---|---|---|
| Open `#/` and `#/venice` directly | `arrival` | Always |
| Typing filters locally | `arrival` | A search input exists |
| Hover cards, camera still | `hover` | Rows and the camera hook exist |
| Select then drag stops the flight | `flight and drag` | Rows, an open action and the city map's camera hook exist |
| Homes → free pan → wheel | `free explore` | The chapter rail and camera hook exist |
| Free explore → Resume | `free explore` | The chapter rail exists |
| Orbit → manual drag | `orbit` | **Defect** (`fixme`): a drag does not cancel the orbit. Stop is covered by a passing test. |
| Compare then close | `comparison` | Discovery rows with a Compare action and the city map's camera hook exist |
| Back and Forward | `history` | Rows and an open action exist |
| Mobile bottom sheet | `mobile` | A home can be opened from the canvas |
| Keyboard, Escape, reduced motion | `keyboard and reduced motion` | Always (the canvas focus gap is `fixme`) |
| Repeated entry and exit | `repeated entry and exit` | Always |
| Provider outage | `provider outage` | Always |

## The camera hook, and where it is missing

Camera claims need `document.documentElement.dataset.camera`, which `App.tsx` writes on every map
move. It is written by the **neighborhood** map only. The **city** map (`CityMap` in `Overview.tsx`)
does not write it, so two rows skip:

- *Hover several LA cards* — the camera is a county map the reader cannot move, so the row cannot be
  proved without the hook.
- *Select Venice then immediately drag* — the flight to interrupt belongs to the city map.

To light both up, `Overview.tsx` needs the same two lines that `App.tsx` uses:

```ts
const report = () => {
  const centre = map.getCenter();
  document.documentElement.dataset.camera = `${centre.lng.toFixed(6)},${centre.lat.toFixed(6)},${map.getZoom().toFixed(4)},${map.getPitch().toFixed(2)},${map.getBearing().toFixed(2)}`;
};
report();
map.on("move", report);
```

with `map.off("move", report)` in the cleanup. Both tests then run with no edit to the spec.

## Performance

`scripts/perf-check.mjs` is the companion check: frame intervals, first frame, network requests,
WebGL context count and listener growth across five entries and exits. See the header of that file
for its flags. It prints a machine-readable JSON summary as its last line.
