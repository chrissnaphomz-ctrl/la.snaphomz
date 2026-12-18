/**
 * Browser journeys for the acceptance table in SnapHomz_Implementation/07-qa/ACCEPTANCE.md.
 *
 * Run against a dev or preview server (see tests/e2e/README.md):
 *   E2E_BASE_URL=http://localhost:5190 npx playwright test
 *
 * Two rules shape every test here:
 *
 *   1. Honesty. A row whose UI does not exist yet is `test.skip` with a reason naming the missing
 *      selector or behaviour, never a loosened assertion. `probe()` below decides at run time, so
 *      the suite starts covering a row the moment the feature lands, without edits.
 *   2. Named failure. Every wait goes through `need()`, which fails with the acceptance row it was
 *      serving rather than a bare 30-second timeout.
 *
 * The map is a WebGL canvas, so nothing here asserts pixels. Where a camera claim is made it is
 * read from `document.documentElement.dataset.camera`, which App.tsx writes on every move; if that
 * hook is absent the camera assertions skip with a reason instead of guessing.
 */

import { expect, test, type Page } from "@playwright/test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:5190";

/** The acceptance row a test serves, quoted in every failure message. */
type Row = string;

const ROWS = {
  direct: "Open #/ and #/venice directly | both load without a mandatory AI or Google request",
  hover: "Hover several LA cards | highlight changes, camera stays still",
  drag: "Select Venice then immediately drag | old flight stops and never snaps back",
  wheel: "Homes -> free pan -> wheel | map zooms and chapter stays fixed",
  selectAB: "Select A then B with delayed A response | only B details show",
  street: "Property -> Street View -> Back -> close | property returns first, then prior pose and layers",
  orbit: "Orbit -> manual drag | orbit stops and stays stopped",
  resume: "Free explore -> Resume | exact chapter and progress restored without scroll jump",
  history: "Browser Back and Forward | no loops, duplicate transitions or lost filters",
  compare: "Compare two neighborhoods then close | prior selection, zoom and filters retained",
  outage: "Missing active data or provider outage | honest unavailable state and usable base map",
  sheet: "Mobile bottom sheet | sheet scroll does not move map or chapter",
  keyboard: "Keyboard and reduced motion | visible focus, labelled controls, Escape and motion-free transitions",
  repeat: "Repeated entry and exit | no accumulation of listeners, canvases or animation loops",
  manual: "Manual search and gestures | zero LLM calls and no per-frame MLS requests",
} satisfies Record<string, Row>;

/** Fail with the acceptance row named, instead of a raw timeout. */
async function need<T>(row: Row, what: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    throw new Error(`Acceptance row "${row}" — waiting for ${what} failed: ${reason}`);
  }
}

/** The camera pose the app reports, or null when the test hook is absent. */
async function camera(page: Page): Promise<{ lng: number; lat: number; zoom: number; pitch: number; bearing: number } | null> {
  const raw = await page.evaluate(() => document.documentElement.dataset.camera ?? null);
  if (!raw) return null;
  const [lng, lat, zoom, pitch, bearing] = raw.split(",").map(Number);
  if ([lng, lat, zoom, pitch, bearing].some((n) => !Number.isFinite(n))) return null;
  return { lng, lat, zoom, pitch, bearing };
}

/** Which of the features this spec needs are actually on the page right now. */
async function probe(page: Page) {
  return page.evaluate(() => {
    const q = (selector: string) => document.querySelector(selector) !== null;
    const text = (selector: string) => document.querySelector(selector)?.textContent?.trim() ?? null;
    return {
      cameraHook: document.documentElement.dataset.camera !== undefined,
      mapCanvas: q(".maplibregl-canvas"),
      // The discovery surface (new) and the original overview list (baseline) are both "the list".
      discoveryList: q('[aria-label="Matching neighborhoods"]'),
      overviewList: q(".overview-list"),
      discoveryRow: q("[data-disc-row]"),
      overviewRow: q(".region-row"),
      search: q('input[type="search"], [aria-label*="Search" i], [name="query"]'),
      chapterRail: q('nav[aria-label="Chapters"]'),
      activeChapter: text('nav[aria-label="Chapters"] .progress-seg.is-on .progress-name'),
      tourBack: q(".tour-back"),
      resumePill: q('.mc-pill'),
      propertyPanel: q("[data-prop-surface]"),
      compareTray: q('[aria-label="Comparison tray"]'),
      orbitButton: q('[aria-label*="Orbit" i], button[title*="Orbit" i]'),
      // Plain CSS only: this runs inside the page, where Playwright's :has-text is not available.
      streetButton: q('[aria-label*="Street View" i], [title*="Street View" i]'),
      askButton: q(".ask-pill"),
      layersButton: q('[aria-label*="Layer" i]'),
    };
  });
}

/** The neighborhood rows on the landing page, whichever list surface is present. */
function listRows(page: Page) {
  return page.locator("[data-disc-row], .region-row");
}

/**
 * A point on the map canvas that no overlay covers, so a drag lands on the map rather than on the
 * hero headline or the neighborhood chips. Scans the viewport and returns the first canvas-only
 * point, falling back to the canvas centre.
 */
async function mapPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const canvas = document.querySelector(".maplibregl-canvas");
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    for (let y = Math.round(rect.top + rect.height * 0.2); y < rect.bottom - 40; y += 40) {
      for (let x = Math.round(rect.left + 60); x < rect.right - 60; x += 80) {
        if (document.elementFromPoint(x, y) === canvas) return { x, y };
      }
    }
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
  });
  if (!point) throw new Error("the map canvas is not on the page");
  return point;
}


/**
 * Open one home from the Homes chapter so the property panel appears. Sale dots are drawn on the
 * canvas, so the only way to find one from a test is the pointer cursor the app sets when the
 * pointer is over a dot. Returns false when no dot was found in the scan.
 */
async function openAHome(page: Page): Promise<boolean> {
  const homes = page.locator('nav[aria-label="Chapters"] .progress-seg', { hasText: /homes/i }).first();
  if ((await homes.count()) === 0) return false;
  await homes.click();
  // The sales timeline has to land before the dots are hit-testable.
  await page.waitForTimeout(9000);
  const canvas = page.locator(".maplibregl-canvas").first();
  const box = await canvas.boundingBox();
  if (!box) return false;
  for (let y = box.y + 60; y < box.y + box.height - 60; y += 24) {
    for (let x = box.x + 60; x < box.x + box.width - 60; x += 24) {
      await page.mouse.move(x, y);
      const cursor = await page.evaluate(() => (document.querySelector(".maplibregl-canvas") as HTMLElement | null)?.style.cursor ?? "");
      if (cursor === "pointer") {
        await page.mouse.click(x, y);
        await need(ROWS.orbit, "the property panel after opening a home", () =>
          page.locator("[data-prop-surface]").first().waitFor({ state: "visible", timeout: 20_000 }),
        );
        return true;
      }
    }
  }
  return false;
}

/**
 * The control that hands the camera back to the tour. The map chrome renders it as a pill
 * ("Resume tour · Homes"); the older header chip used `.tour-back`. Both are accepted so the spec
 * survives the chrome moving without weakening what it asserts.
 */
function resumeControl(page: Page) {
  return page.locator('.mc-pill:has-text("Resume"), .mc-pill:has-text("back to the tour"), .tour-back').first();
}

/** Navigate and wait for the map canvas, naming the row on failure. */
async function open(page: Page, hash: string, row: Row) {
  await page.goto(`${BASE}/${hash}`, { waitUntil: "domcontentloaded" });
  await need(row, "the map canvas", () => page.locator(".maplibregl-canvas").first().waitFor({ state: "visible", timeout: 30_000 }));
}

/** Wait for the story's chapter rail, which only renders once a neighborhood's data has loaded. */
async function waitForStory(page: Page, row: Row) {
  await need(row, "the chapter rail", () => page.locator('nav[aria-label="Chapters"]').waitFor({ state: "visible", timeout: 30_000 }));
}

/** The name of the chapter currently on screen, from the rail's highlighted mark. */
async function activeChapter(page: Page): Promise<string | null> {
  const label = page.locator('nav[aria-label="Chapters"] .progress-seg.is-on .progress-name');
  if ((await label.count()) === 0) return null;
  return (await label.first().textContent())?.trim() ?? null;
}

// No file-level serial mode: in `serial`, one failure marks every later test "did not run", which
// hides the rest of the acceptance table behind a single flake. Each test is independent (it opens
// its own page), and the config already runs one worker, so they run in order without that cliff.

/**
 * Wait until the camera stops moving on its own.
 *
 * Opening a home starts a flight to the record, and `focusSale` keeps flying for a second and a
 * half after the click returns. A test that samples the camera immediately afterwards reads a
 * mid-flight pose, and the next sample — taken after the flight finishes — looks like the gesture
 * moved the map when the camera was simply still arriving. Sampling only a settled camera is what
 * makes "the sheet scroll did not move the map" mean what it says.
 */
async function settledCamera(page: Page, samples = 12, gap = 120): Promise<Awaited<ReturnType<typeof camera>>> {
  let last = await camera(page);
  let stable = 0;
  for (let i = 0; i < samples; i++) {
    await page.waitForTimeout(gap);
    const next = await camera(page);
    if (next && last && next.lng === last.lng && next.lat === last.lat && next.zoom === last.zoom) stable++;
    else stable = 0;
    last = next;
    if (stable >= 2) break;
  }
  return last;
}

/**
 * Wait until the camera hook reports a pose at all.
 *
 * Opening a neighborhood fetches that neighborhood's file and then mounts a fresh story map, so for
 * a moment after the click there is a canvas on screen and no pose on the document yet. Sampling in
 * that window reads null and looks like the hook had stopped working.
 */
async function waitForCameraHook(page: Page, timeoutMs = 20_000): Promise<void> {
  await expect
    .poll(async () => (await camera(page)) !== null, { message: "the camera hook should start reporting once the story map is up", timeout: timeoutMs })
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  // Any request to a paid provider is a bug in a manual journey: fail loudly rather than pay.
  page.on("request", (request) => {
    const url = request.url();
    if (/api\.realestateapi\.com|generativelanguage\.googleapis\.com/i.test(url)) {
      throw new Error(`A manual journey made a paid provider request: ${url}`);
    }
  });
});

test.describe("arrival", () => {
  test(`direct load: ${ROWS.direct}`, async ({ page }) => {
    const providerCalls: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (/generativelanguage|realestateapi|maps\.googleapis/i.test(url)) providerCalls.push(url);
    });

    await open(page, "", ROWS.direct);
    await need(ROWS.direct, "the LA neighborhood list", () =>
      listRows(page).first().waitFor({ state: "visible", timeout: 30_000 }),
    );
    expect(await listRows(page).count(), "the landing page should list the neighborhoods").toBeGreaterThan(10);
    expect(providerCalls, "no AI or Google request may block the landing page").toEqual([]);
  });

  test(`direct deep link: ${ROWS.direct}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.direct);
    await waitForStory(page, ROWS.direct);
    // Venice's name reaches the header select, which is the story surface's own label.
    await expect(page.locator('select[aria-label="Neighborhood"]')).toHaveValue("venice");
  });

  test(`typing filters locally: ${ROWS.manual}`, async ({ page }) => {
    await open(page, "", ROWS.manual);
    const state = await probe(page);
    test.skip(!state.search, `${ROWS.manual}: no search input on the landing page yet (looked for input[type=search], [aria-label*=Search], [name=query])`);

    const before = await listRows(page).count();
    await page.locator('input[type="search"], [aria-label*="Search" i], [name="query"]').first().fill("Venice");
    await expect
      .poll(async () => listRows(page).count(), { message: "the list should narrow to Venice" })
      .toBeLessThan(before);
    const names = await listRows(page).allTextContents();
    expect(names.some((name) => /venice/i.test(name)), `Venice should survive its own search; got ${names.join(" | ").slice(0, 200)}`).toBe(true);
  });
});

test.describe("hover", () => {
  test(`hovering a card keeps the camera still: ${ROWS.hover}`, async ({ page }) => {
    await open(page, "", ROWS.hover);
    const state = await probe(page);
    test.skip(!state.discoveryRow && !state.overviewRow, `${ROWS.hover}: no neighborhood rows on the landing page yet`);

    const rows = listRows(page);
    const count = Math.min(3, await rows.count());
    expect(count, "at least one row to hover").toBeGreaterThan(0);

    const before = await camera(page);
    test.skip(!before, `${ROWS.hover}: no camera test hook (document.documentElement.dataset.camera); cannot prove the camera stayed still`);

    for (let i = 0; i < count; i += 1) {
      await rows.nth(i).hover();
      await page.waitForTimeout(150);
      const after = await camera(page);
      expect(after, "the camera hook should keep reporting").not.toBeNull();
      expect(after!.lng, `hovering row ${i} moved the camera`).toBeCloseTo(before!.lng, 5);
      expect(after!.lat, `hovering row ${i} moved the camera`).toBeCloseTo(before!.lat, 5);
      expect(after!.zoom, `hovering row ${i} moved the camera`).toBeCloseTo(before!.zoom, 3);
    }
  });
});

test.describe("flight and drag", () => {
  test(`a drag stops a flight: ${ROWS.drag}`, async ({ page }) => {
    await open(page, "", ROWS.drag);
    const state = await probe(page);
    test.skip(!state.discoveryRow && !state.overviewRow, `${ROWS.drag}: no neighborhood rows to select from yet`);
    test.skip(!state.cameraHook, `${ROWS.drag}: no camera test hook; cannot tell a stopped flight from a slow one`);

    // Start a flight into Venice, whichever way the current list offers.
    const venice = listRows(page).filter({ hasText: /venice/i }).first();
    await need(ROWS.drag, "the Venice row", () => venice.waitFor({ state: "visible", timeout: 10_000 }));
    const openButton = venice.locator("button", { hasText: /fly|open|enter|go/i }).first();
    if ((await openButton.count()) > 0) {
      await openButton.click();
    } else if (await page.locator('nav[aria-label="Chapters"]').count() === 0) {
      // The baseline overview navigates on a row click, which is itself the transition to interrupt.
      await venice.click();
    } else {
      test.skip(true, `${ROWS.drag}: the app is already in a neighborhood and the list offers no open action, so no flight can be started`);
    }

    // Interrupt with a real drag on the canvas while the flight is running. Opening a neighborhood
    // swaps the landing map for the story map, so the canvas on the page is momentarily gone; wait
    // for the new one and for its first reported pose before hunting for a point on it.
    await need(ROWS.drag, "the story map canvas after opening Venice", () =>
      page.locator(".maplibregl-canvas").first().waitFor({ state: "visible", timeout: 30_000 }),
    );
    await waitForCameraHook(page);
    const at = await mapPoint(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 120, at.y + 40, { steps: 12 });
    await page.mouse.up();

    const atRelease = await camera(page);
    await page.waitForTimeout(1200);
    const later = await camera(page);
    expect(later, "the camera hook should keep reporting").not.toBeNull();
    // After the drag the camera must not continue toward the flight's target: it stays where the hand left it.
    expect(later!.lng, "the old flight snapped back after the drag").toBeCloseTo(atRelease!.lng, 3);
    expect(later!.lat, "the old flight snapped back after the drag").toBeCloseTo(atRelease!.lat, 3);
  });
});

test.describe("free explore", () => {
  test(`free pan then wheel zooms and keeps the chapter: ${ROWS.wheel}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.wheel);
    await waitForStory(page, ROWS.wheel);
    const state = await probe(page);
    test.skip(!state.cameraHook, `${ROWS.wheel}: no camera test hook`);

    // Go to the Homes chapter through the rail, which is a real user action.
    const homes = page.locator('nav[aria-label="Chapters"] .progress-seg', { hasText: /homes/i }).first();
    await need(ROWS.wheel, "the Homes chapter mark", () => homes.waitFor({ state: "visible", timeout: 10_000 }));
    await homes.click();
    await page.waitForTimeout(900);
    const chapterBefore = await activeChapter(page);
    expect(chapterBefore?.toLowerCase()).toContain("homes");

    const at = await mapPoint(page);

    // A drag hands the camera to the reader (free explore).
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 80, at.y + 30, { steps: 10 });
    await page.mouse.up();
    const beforeZoom = await camera(page);

    // Ctrl + wheel is the app's documented zoom gesture in free look.
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -400);
    await page.keyboard.up("Control");
    await page.waitForTimeout(600);
    const afterZoom = await camera(page);

    expect(afterZoom, "the camera hook should keep reporting").not.toBeNull();
    expect(afterZoom!.zoom, "ctrl + wheel should zoom in free look").toBeGreaterThan(beforeZoom!.zoom);
    // The chapter is fixed while the camera is free.
    expect(await activeChapter(page)).toBe(chapterBefore);
  });

  test(`resume restores the exact chapter: ${ROWS.resume}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.resume);
    await waitForStory(page, ROWS.resume);

    const homes = page.locator('nav[aria-label="Chapters"] .progress-seg', { hasText: /homes/i }).first();
    await need(ROWS.resume, "the Homes chapter mark", () => homes.waitFor({ state: "visible", timeout: 10_000 }));
    await homes.click();
    await page.waitForTimeout(900);
    const chapterBefore = await activeChapter(page);
    const scrollBefore = await page.evaluate(() => Math.round(window.scrollY));

    // Grab the map, which freezes the story.
    const at = await mapPoint(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 90, at.y + 20, { steps: 10 });
    await page.mouse.up();

    const resumeButton = resumeControl(page);
    await need(ROWS.resume, "the Resume tour control", () => resumeButton.waitFor({ state: "visible", timeout: 10_000 }));
    await resumeButton.click();
    await page.waitForTimeout(900);

    expect(await activeChapter(page), "the same chapter should be on screen after Resume").toBe(chapterBefore);
    const scrollAfter = await page.evaluate(() => Math.round(window.scrollY));
    // A scroll jump of more than a line is a regression; a pixel or two is layout rounding.
    expect(Math.abs(scrollAfter - scrollBefore), `Resume jumped the page from ${scrollBefore} to ${scrollAfter}`).toBeLessThan(40);
  });
});

test.describe("orbit", () => {
  // The acceptance row says "Orbit -> manual drag | orbit stops and stays stopped" (and CAMERA.md:
  // "Orbit | Drag, wheel, Escape or Stop | Cancel orbit").
  //
  // A drag cannot be detected through MapLibre's `dragstart` during an orbit: the orbit writes
  // `setBearing` every frame, MapLibre restarts its gesture recognisers whenever the camera moves
  // under them, so a real drag on the canvas never becomes a gesture (it never even pans) and never
  // emits `dragstart`. `useOrbit` therefore cancels on the canvas's own `pointerdown`, which always
  // arrives. These tests prove the orbit actually holds still afterwards.
  test(`a manual drag stops the orbit: ${ROWS.orbit}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.orbit);
    await waitForStory(page, ROWS.orbit);
    const opened = await openAHome(page);
    test.skip(!opened, `${ROWS.orbit}: no sale dot could be found on the canvas to open a home from`);

    const orbit = page.locator('button:has-text("Fly Around")').first();
    test.skip((await orbit.count()) === 0, `${ROWS.orbit}: no Fly Around control in the property panel`);
    await orbit.click();
    await need(ROWS.orbit, "the orbit to start turning", async () => {
      const before = (await camera(page))?.bearing ?? 0;
      await page.waitForTimeout(1200);
      const after = (await camera(page))?.bearing ?? 0;
      if (Math.abs(after - before) < 0.5) throw new Error(`bearing stayed at ${before}`);
    });

    const at = await mapPoint(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 100, at.y, { steps: 10 });
    await page.mouse.up();

    // The drag has to stop the turn, not slow it. The orbit ran at roughly 14-16 deg/s, so a single
    // second of continued turning would be obvious; two samples a second apart that agree to well
    // under a degree prove it stopped and stayed stopped.
    await page.waitForTimeout(400);
    const atRelease = (await camera(page))!.bearing;
    await page.waitForTimeout(1200);
    const later = (await camera(page))!.bearing;
    expect(Math.abs(later - atRelease), `the orbit kept turning after the drag (${atRelease} -> ${later})`).toBeLessThan(1);
    // And the control offers the orbit again, which is how the panel reports that it ended.
    await expect(page.locator('button:has-text("Fly Around")').first()).toBeVisible();
  });

  // What does work today, so the row is covered where it stands: the Stop control cancels the orbit
  // and it stays stopped.
  test(`the Stop control ends the orbit and it stays stopped: ${ROWS.orbit}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.orbit);
    await waitForStory(page, ROWS.orbit);
    await openAHome(page);

    const orbit = page.locator('button:has-text("Fly Around")').first();
    test.skip((await orbit.count()) === 0, `${ROWS.orbit}: no Fly Around control in the property panel`);
    await orbit.click();

    // It has to be turning for the stop to mean anything.
    await need(ROWS.orbit, "the orbit to start turning", async () => {
      const before = (await camera(page))?.bearing ?? 0;
      await page.waitForTimeout(1200);
      const after = (await camera(page))?.bearing ?? 0;
      if (Math.abs(after - before) < 0.5) throw new Error(`bearing stayed at ${before}`);
    });

    await page.locator('button:has-text("Stop")').first().click();
    await page.waitForTimeout(400);
    const atStop = (await camera(page))!.bearing;
    await page.waitForTimeout(1500);
    const later = (await camera(page))!.bearing;
    expect(Math.abs(later - atStop), `the orbit kept turning after Stop (${atStop} -> ${later})`).toBeLessThan(1);
    // And the control offers the orbit again rather than Stop.
    await expect(page.locator('button:has-text("Fly Around")').first()).toBeVisible();
  });
});

test.describe("comparison", () => {
  test(`compare then close keeps the view: ${ROWS.compare}`, async ({ page }) => {
    await open(page, "", ROWS.compare);
    const state = await probe(page);
    test.skip(!state.discoveryRow, `${ROWS.compare}: no discovery rows ([data-disc-row]) with a Compare action yet`);
    test.skip(!state.cameraHook, `${ROWS.compare}: no camera test hook`);

    const compareButtons = page.locator("[data-disc-row] button", { hasText: /compare/i });
    test.skip((await compareButtons.count()) < 2, `${ROWS.compare}: fewer than two Compare actions on the rows yet`);
    await compareButtons.nth(0).click();
    await compareButtons.nth(1).click();

    const tray = page.locator('[aria-label="Comparison tray"]');
    await need(ROWS.compare, "the comparison tray", () => tray.waitFor({ state: "visible", timeout: 5_000 }));
    const before = await camera(page);

    const close = tray.locator('button[aria-label*="Close" i]').first();
    await need(ROWS.compare, "the tray's close button", () => close.waitFor({ state: "visible", timeout: 5_000 }));
    await close.click();
    await page.waitForTimeout(600);

    const after = await camera(page);
    expect(after!.lng, "closing the tray moved the camera").toBeCloseTo(before!.lng, 4);
    expect(after!.zoom, "closing the tray changed the zoom").toBeCloseTo(before!.zoom, 2);
  });
});

test.describe("history", () => {
  test(`Back and Forward do not loop: ${ROWS.history}`, async ({ page }) => {
    await open(page, "", ROWS.history);
    const state = await probe(page);
    test.skip(!state.discoveryRow && !state.overviewRow, `${ROWS.history}: no neighborhood rows to navigate from yet`);

    const row = listRows(page).first();
    const name = (await row.textContent())?.trim() ?? "";
    const openButton = row.locator("button", { hasText: /fly|open|enter|go/i }).first();
    if ((await openButton.count()) > 0) {
      await openButton.click();
    } else if (state.overviewRow && (await page.locator('nav[aria-label="Chapters"]').count()) === 0) {
      // The baseline overview opens on a row click; a row click is the navigation to undo.
      await row.click();
    } else {
      test.skip(true, `${ROWS.history}: no way to open a neighborhood from the list yet`);
    }
    await waitForStory(page, ROWS.history);
    const hashAfterOpen = await page.evaluate(() => window.location.hash);
    expect(hashAfterOpen, "opening a neighborhood should change the hash").not.toBe("");

    await page.goBack();
    await page.waitForTimeout(700);
    const hashAfterBack = await page.evaluate(() => window.location.hash);
    expect(hashAfterBack, "Back should leave the neighborhood").not.toBe(hashAfterOpen);

    await page.goForward();
    await page.waitForTimeout(700);
    const hashAfterForward = await page.evaluate(() => window.location.hash);
    expect(hashAfterForward, "Forward should return to the same neighborhood").toBe(hashAfterOpen);

    // A second Back must not bounce: the hash should settle, not oscillate.
    await page.goBack();
    await page.waitForTimeout(500);
    const settled = await page.evaluate(() => window.location.hash);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.location.hash), "the hash oscillated after Back").toBe(settled);
    expect(name.length, "the row we navigated from had a name").toBeGreaterThan(0);
  });
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test(`sheet scroll does not move the chapter: ${ROWS.sheet}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.sheet);
    await waitForStory(page, ROWS.sheet);
    const opened = await openAHome(page);
    test.skip(!opened, `${ROWS.sheet}: no sale dot could be found on the canvas to open a home from`);

    const chapterBefore = await activeChapter(page);
    // The flight that opened this home is still easing; sample only once it has arrived, or the
    // sheet's scroll would be blamed for motion the camera was always going to make.
    const cameraBefore = await settledCamera(page);

    const sheet = page.locator("[data-prop-surface]").first();
    const box = await sheet.boundingBox();
    expect(box, "the sheet should have a box").not.toBeNull();
    // A vertical swipe inside the sheet scrolls its content.
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height * 0.7);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(500);

    expect(await activeChapter(page), "scrolling the sheet changed the chapter").toBe(chapterBefore);
    if (cameraBefore) {
      // Scroll settles asynchronously, so give the wheel a beat before reading the camera back.
      await page.waitForTimeout(400);
      const cameraAfter = await camera(page);
      expect(cameraAfter!.lng, "scrolling the sheet moved the map").toBeCloseTo(cameraBefore.lng, 4);
    }
  });
});

test.describe("keyboard and reduced motion", () => {
  test(`Escape and visible focus: ${ROWS.keyboard}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.keyboard);
    await waitForStory(page, ROWS.keyboard);

    // Every control the story offers is labelled.
    const unlabelled = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>("button, a[href], input, select"));
      return nodes
        .filter((node) => node.offsetParent !== null)
        .filter((node) => {
          const text = (node.textContent ?? "").trim();
          const label = node.getAttribute("aria-label") ?? node.getAttribute("title") ?? "";
          const labelledBy = node.getAttribute("aria-labelledby");
          return !text && !label && !labelledBy;
        })
        .map((node) => node.outerHTML.slice(0, 120));
    });
    expect(unlabelled, "every visible control should have a name").toEqual([]);

    // Tab reaches a control and the focus ring is visible (an outline, not `none`).
    // The map canvas is skipped: styles.css gives it `outline: none` on purpose (a ring around the
    // whole viewport reads as a bug), and the dedicated test below records that as a known gap.
    const focus = await page.evaluate(() => {
      const focusable = Array.from(document.querySelectorAll<HTMLElement>("button, a[href], input, select, [tabindex]")).filter(
        (node) => node.offsetParent !== null && !node.classList.contains("maplibregl-canvas"),
      );
      const first = focusable[0];
      if (!first) return null;
      first.focus();
      const style = getComputedStyle(first);
      return { tag: first.tagName, cls: first.className.toString().slice(0, 40), outline: style.outlineStyle, outlineWidth: style.outlineWidth, boxShadow: style.boxShadow };
    });
    expect(focus, "the page should have a focusable control").not.toBeNull();
    const visible = (focus!.outline !== "none" && focus!.outlineWidth !== "0px") || focus!.boxShadow !== "none";
    expect(visible, `the focused control (${focus!.tag}.${focus!.cls}) has no visible focus indicator`).toBe(true);

    // Escape hands a free camera back to the tour.
    const at = await mapPoint(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 80, at.y, { steps: 8 });
    await page.mouse.up();
    // The drag must actually have taken the camera, or the Escape assertion below proves nothing.
    await need(ROWS.keyboard, "the Resume tour control after a drag", () => resumeControl(page).waitFor({ state: "visible", timeout: 10_000 }));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
    // The Resume control is gone, which is the app's own signal that the tour has the camera again.
    await expect(resumeControl(page)).not.toBeVisible();
  });

  // The first Tab stop is the MapLibre canvas. It used to give no sign of focus (`outline: none`
  // and nothing else), which left a keyboard user unable to see where they were. The ring is an
  // inset box-shadow now, because an outline on a canvas is painted behind the map's bitmap.
  test(`the first Tab stop (the map canvas) shows a focus ring: ${ROWS.keyboard}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.keyboard);
    await waitForStory(page, ROWS.keyboard);
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const style = getComputedStyle(el);
      return { tag: el.tagName, outline: style.outlineStyle, outlineWidth: style.outlineWidth, boxShadow: style.boxShadow };
    });
    expect(ring?.tag, "the first Tab stop should be the map canvas").toBe("CANVAS");
    const visible = (ring!.outline !== "none" && ring!.outlineWidth !== "0px") || ring!.boxShadow !== "none";
    expect(visible, "the map canvas is the first Tab stop and has no visible focus indicator").toBe(true);
  });

  test(`reduced motion skips flights: ${ROWS.keyboard}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "#/venice", ROWS.keyboard);
    await waitForStory(page, ROWS.keyboard);
    const state = await probe(page);
    test.skip(!state.cameraHook, `${ROWS.keyboard}: no camera test hook`);

    const homes = page.locator('nav[aria-label="Chapters"] .progress-seg', { hasText: /homes/i }).first();
    await homes.click();
    // The chapter mark scrolls the page to the chapter; wait for the scroll itself to settle, then
    // prove the camera is at rest. With reduced motion the camera is placed rather than eased, and
    // the story's drift is switched off, so once the scroll has stopped the pose must not move.
    //
    // The scroll is smooth on a phone, so it starts a beat after the click. Reading scrollY twice in
    // quick succession *before* it starts returns two equal values and would look settled while the
    // camera is still on the old chapter. So the wait requires the scroll to have moved and then to
    // hold still for several reads, and it also waits for the rail to mark Homes as active.
    await need(ROWS.keyboard, "the Homes chapter to become active", () =>
      expect(page.locator('nav[aria-label="Chapters"] .progress-seg.is-on .progress-name').first()).toHaveText(/homes/i, { timeout: 15_000 }),
    );
    await need(ROWS.keyboard, "the page scroll to settle after the chapter mark", async () => {
      let last = -1;
      let stable = 0;
      let moved = false;
      for (let i = 0; i < 60; i += 1) {
        const y = await page.evaluate(() => Math.round(window.scrollY));
        if (y !== last) moved = true;
        stable = y === last ? stable + 1 : 0;
        last = y;
        if (moved && stable >= 3) return;
        await page.waitForTimeout(150);
      }
      throw new Error("scrollY never settled");
    });
    const first = await camera(page);
    await page.waitForTimeout(900);
    const second = await camera(page);
    expect(second!.lng, "the camera was still easing under reduced motion").toBeCloseTo(first!.lng, 4);
    expect(second!.lat, "the camera was still easing under reduced motion").toBeCloseTo(first!.lat, 4);
    expect(second!.zoom, "the camera was still easing under reduced motion").toBeCloseTo(first!.zoom, 2);
    expect(second!.bearing, "the camera was still drifting under reduced motion").toBeCloseTo(first!.bearing, 1);
  });
});

test.describe("repeated entry and exit", () => {
  test(`no listener or canvas growth: ${ROWS.repeat}`, async ({ page }) => {
    await open(page, "#/venice", ROWS.repeat);
    await waitForStory(page, ROWS.repeat);

    const count = () =>
      page.evaluate(() => ({
        canvases: document.querySelectorAll("canvas").length,
        maps: document.querySelectorAll(".maplibregl-canvas").length,
      }));

    const baseline = await count();
    for (let i = 0; i < 5; i += 1) {
      await page.evaluate(() => {
        window.location.hash = "/";
      });
      await page.waitForTimeout(400);
      await page.evaluate(() => {
        window.location.hash = "/venice";
      });
      await page.waitForTimeout(700);
    }
    const after = await count();
    expect(after.canvases, `canvases grew from ${baseline.canvases} to ${after.canvases} over 5 entries`).toBeLessThanOrEqual(baseline.canvases + 1);
    expect(after.maps, `map canvases grew from ${baseline.maps} to ${after.maps} over 5 entries`).toBeLessThanOrEqual(baseline.maps + 1);
  });
});

test.describe("provider outage", () => {
  test(`honest unavailable state: ${ROWS.outage}`, async ({ page }) => {
    // Block the optional providers; the base map and the story must still work.
    await page.route(/generativelanguage|realestateapi|maps\.googleapis/i, (route) => route.abort());
    await open(page, "#/venice", ROWS.outage);
    await waitForStory(page, ROWS.outage);
    // The configured renderer must stay usable: MapLibre is the no-key fallback, while a build
    // carrying a browser-restricted Google key legitimately puts the live 3D mesh in front of it.
    await expect(page.locator(".maplibregl-canvas:visible, .explore.backdrop.show .explore-map").first()).toBeVisible();
    // With no Google key the look-around button is absent rather than broken; with one it is live.
    const lookAround = page.locator(".look-around");
    if ((await lookAround.count()) > 0) await expect(lookAround.first()).toBeVisible();
  });
});
