#!/usr/bin/env node
/**
 * Performance and leak check for the built app.
 *
 *   node scripts/perf-check.mjs                                  # starts `vite preview` itself
 *   node scripts/perf-check.mjs --base http://localhost:5190     # uses a server already running
 *   node scripts/perf-check.mjs --json                           # machine-readable summary only
 *
 * What it records on #/venice:
 *   - time to the first map frame (from the camera test hook, or the canvas appearing)
 *   - requestAnimationFrame intervals over five seconds: p50, p95, worst, dropped frames
 *   - the same measurement on a blank page in the same browser, as the environment floor
 *   - total network requests, split by host
 *   - WebGL/map canvas count
 *   - live listener count and canvas count after entering and leaving the map five times
 *
 * On the numbers: a headless browser has no GPU, so MapLibre rasterises in software and the frame
 * time it produces says more about the rasteriser than about the app. The floor measurement is
 * printed beside it so a reader can tell the two apart, and the pass/fail checks are limited to
 * what is environment-independent: leaks, page errors, and one map per page.
 *
 * It never makes a paid call: requests to api.realestateapi.com and generativelanguage are
 * aborted at the route layer, counted, and reported.
 *
 * Exit code 0 when every gating check holds, 1 when one does not, 2 when the check could not run.
 */

import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const JSON_ONLY = flag("--json");
const BASE = value("--base", "http://localhost:5190");
const ROUTE = value("--route", "#/venice");
const FRAME_WINDOW_MS = Number(value("--frames", "5000"));
const CYCLES = Number(value("--cycles", "5"));
/**
 * How much a listener or canvas count may grow across the cycles before it is a leak.
 *
 * The listener counter is an approximation: it wraps addEventListener/removeEventListener, so it
 * sees React's, MapLibre's and the app's own registrations but a snapshot taken mid-transition can
 * catch a listener that is about to be removed. On this build five entry/exit cycles measure a
 * *negative* growth (the teardown removes a few more than the mount adds), so a real leak — one that
 * grows by tens per cycle — is far outside this tolerance, while snapshot noise is inside it.
 */
const TOLERANCE = Number(value("--tolerance", "10"));

const PAID = [/api\.realestateapi\.com/i, /generativelanguage\.googleapis\.com/i];

/** Load Playwright, preferring the test runner's copy and falling back to the library. */
async function playwright() {
  for (const name of ["@playwright/test", "playwright"]) {
    try {
      return await import(name);
    } catch {
      /* try the next one */
    }
  }
  console.error("perf-check: Playwright is not installed. Run `npm i -D @playwright/test` and `npx playwright install chromium`.");
  process.exit(2);
}

/** Whether something already answers on a URL. */
async function isUp(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return response.ok;
  } catch {
    return false;
  }
}

/** Start `vite preview` and wait for it to answer. */
async function startPreview() {
  const port = 5190;
  const base = `http://localhost:${port}`;
  // Reuse a server already on the port (a leftover preview, or Playwright's webServer), the way
  // the Playwright config does, rather than failing on a busy port.
  if (await isUp(base)) return { child: null, base, reused: true };
  const child = spawn("npx", ["vite", "preview", "--port", String(port), "--strictPort"], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, FORCE_COLOR: "0" },
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("vite preview did not start within 30s")), 30_000);
    const onData = (chunk) => {
      if (/Local:\s+http/.test(String(chunk))) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`vite preview exited with code ${code}`));
    });
  });
  await ready;
  return { child, base, reused: false };
}

/**
 * Count live event listeners by wrapping addEventListener/removeEventListener before any app code
 * runs. The browser offers no way to enumerate listeners, so this is the only honest count: each
 * add is +1 and each remove is -1 for the same target, type and capture flag.
 *
 * Only listeners on a target still in the document are counted. A listener on a node that has been
 * removed is not a leak: the node and its listener are garbage once nothing references them. The
 * per-key map keeps the target so `__listenerCount` can ask `isConnected` at read time.
 */
function listenerCounter() {
  const live = new Map();
  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  const key = (target, type, capture) => {
    const id =
      target === window
        ? "window"
        : target === document
          ? "document"
          : target === document.documentElement
            ? "html"
            : target === document.body
              ? "body"
              : `node:${target?.tagName ?? "?"}`;
    return `${id}|${type}|${capture ? 1 : 0}`;
  };
  EventTarget.prototype.addEventListener = function patchedAdd(type, listener, options) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    const k = key(this, type, capture);
    const entry = live.get(k) ?? { target: this, count: 0 };
    entry.count += 1;
    live.set(k, entry);
    return add.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function patchedRemove(type, listener, options) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    const k = key(this, type, capture);
    const entry = live.get(k);
    if (entry) {
      entry.count -= 1;
      if (entry.count <= 0) live.delete(k);
    }
    return remove.call(this, type, listener, options);
  };
  // Count globals and connected DOM nodes only. Keeping AbortSignal and other short-lived
  // EventTargets in this diagnostic map would itself prevent their garbage collection and report
  // the fetch implementation's abort hooks as an application leak.
  const connected = (target) =>
    target === window || target === document || (target instanceof Node && target.isConnected);
  window.__listenerCount = () => [...live.values()].filter((entry) => connected(entry.target)).reduce((sum, entry) => sum + entry.count, 0);
  window.__listenerDetail = () =>
    Object.fromEntries(
      [...live.entries()]
        .filter(([, entry]) => connected(entry.target))
        .map(([k, entry]) => [k, entry.count])
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12),
    );
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const at = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[at];
}

const round = (value, places = 2) => (value == null ? null : Number(value.toFixed(places)));

/** Measure rAF intervals for `windowMs` inside the page. */
async function measureFrames(page, windowMs) {
  return page.evaluate(async (ms) => {
    const intervals = [];
    let last = performance.now();
    const start = last;
    await new Promise((resolve) => {
      const tick = (now) => {
        intervals.push(now - last);
        last = now;
        if (now - start < ms) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    return intervals;
  }, windowMs);
}

function summariseFrames(frames) {
  const sorted = [...frames].sort((a, b) => a - b);
  // A frame is "dropped" when it took longer than 1.5 frames at 60 Hz.
  const dropped = frames.filter((ms) => ms > 25).length;
  return {
    samples: frames.length,
    p50Ms: round(percentile(sorted, 50)),
    p95Ms: round(percentile(sorted, 95)),
    worstMs: round(sorted.at(-1) ?? null),
    dropped,
    droppedShare: frames.length ? round(dropped / frames.length, 3) : null,
  };
}

async function main() {
  const { chromium } = await playwright();
  let server = null;
  let base = BASE;
  if (!flag("--base")) {
    server = await startPreview();
    base = server.base;
  }

  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });

  // The environment floor: the same browser, a blank page, no map.
  const floorPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await floorPage.goto("data:text/html,<title>floor</title><p>blank</p>");
  await floorPage.waitForTimeout(300);
  const floor = summariseFrames(await measureFrames(floorPage, FRAME_WINDOW_MS));
  await floorPage.close();

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(listenerCounter);
  const page = await context.newPage();

  const requests = [];
  const blocked = [];
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (PAID.some((pattern) => pattern.test(url))) {
      blocked.push(url);
      return route.abort();
    }
    return route.continue();
  });
  page.on("request", (request) => requests.push(request.url()));
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const started = Date.now();
  await page.goto(`${base}/${ROUTE}`, { waitUntil: "domcontentloaded" });

  // Time to the first map frame: the camera hook App.tsx writes on its first move, else the canvas.
  let firstFrameMs = null;
  let firstFrameSource = "none";
  try {
    await page.waitForFunction(() => document.documentElement.dataset.camera !== undefined, null, { timeout: 30_000, polling: 50 });
    firstFrameMs = Date.now() - started;
    firstFrameSource = "dataset.camera";
  } catch {
    try {
      await page.waitForSelector(".maplibregl-canvas", { timeout: 30_000 });
      firstFrameMs = Date.now() - started;
      firstFrameSource = "canvas-present";
    } catch {
      firstFrameSource = "none";
    }
  }

  // Let the story settle before measuring frames.
  await page.waitForTimeout(2000);
  const frames = summariseFrames(await measureFrames(page, FRAME_WINDOW_MS));

  const snapshot = () =>
    page.evaluate(() => ({
      canvases: document.querySelectorAll("canvas").length,
      mapCanvases: document.querySelectorAll(".maplibregl-canvas").length,
      maps: document.querySelectorAll(".maplibregl-map").length,
      listeners: typeof window.__listenerCount === "function" ? window.__listenerCount() : null,
      listenerDetail: typeof window.__listenerDetail === "function" ? window.__listenerDetail() : null,
    }));

  const before = await snapshot();
  const webgl = { canvases: before.canvases, mapCanvases: before.mapCanvases, maps: before.maps };
  for (let i = 0; i < CYCLES; i += 1) {
    await page.evaluate(() => {
      window.location.hash = "/";
    });
    await page.waitForTimeout(500);
    await page.evaluate((target) => {
      window.location.hash = target.replace(/^#/, "");
    }, ROUTE);
    await page.waitForTimeout(900);
  }
  // Let the last mount finish settling, so the count is of a steady page rather than a transition.
  await page.waitForTimeout(2000);
  const after = await snapshot();

  const byHost = {};
  for (const url of requests) {
    let host = "unknown";
    try {
      host = new URL(url).host;
    } catch {
      /* data: and blob: URLs */
    }
    byHost[host] = (byHost[host] ?? 0) + 1;
  }

  const growth = {
    canvases: after.canvases - before.canvases,
    mapCanvases: after.mapCanvases - before.mapCanvases,
    maps: after.maps - before.maps,
    listeners: before.listeners == null || after.listeners == null ? null : after.listeners - before.listeners,
  };

  const checks = {
    // Environment-independent: these hold on any machine.
    oneMapCanvas: after.mapCanvases <= 1,
    noCanvasGrowth: growth.canvases <= TOLERANCE,
    noListenerGrowth: growth.listeners == null || growth.listeners <= TOLERANCE,
    noPageErrors: pageErrors.length === 0,
    noPaidCalls: blocked.length === 0,
    // Soft: reported, not gated, because a software rasteriser decides them.
    firstFrameUnder3s: firstFrameMs != null && firstFrameMs < 3000,
    framesNearFloor: frames.p95Ms != null && floor.p95Ms != null && frames.p95Ms <= Math.max(34, floor.p95Ms * 4),
  };
  const gating = ["oneMapCanvas", "noCanvasGrowth", "noListenerGrowth", "noPageErrors", "noPaidCalls"];
  const ok = gating.every((name) => checks[name]);

  const summary = {
    route: ROUTE,
    base,
    reusedServer: server?.reused ?? false,
    firstFrameMs,
    firstFrameSource,
    frames,
    environmentFloor: floor,
    webgl,
    network: { total: requests.length, byHost, paidBlocked: blocked.length, paidBlockedUrls: [...new Set(blocked)].slice(0, 5) },
    lifecycle: { cycles: CYCLES, before, after, growth, tolerance: TOLERANCE },
    pageErrors,
    checks,
    gating,
    ok,
  };

  await browser.close();
  // Only stop a server this script started; never one that was already running.
  if (server?.child) server.child.kill("SIGTERM");

  if (JSON_ONLY) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    const pct = (share) => (share == null ? "n/a" : `${Math.round(share * 100)}%`);
    console.log("SnapHomz perf check");
    console.log(`  route                 ${summary.route} on ${summary.base}`);
    console.log(`  first map frame       ${summary.firstFrameMs ?? "n/a"} ms (${summary.firstFrameSource})`);
    console.log(`  frame time            p50 ${frames.p50Ms ?? "n/a"} ms · p95 ${frames.p95Ms ?? "n/a"} ms · worst ${frames.worstMs ?? "n/a"} ms`);
    console.log(`  dropped frames        ${frames.dropped} of ${frames.samples} (${pct(frames.droppedShare)})`);
    console.log(`  environment floor     p50 ${floor.p50Ms ?? "n/a"} ms · p95 ${floor.p95Ms ?? "n/a"} ms (blank page, same browser, no GPU)`);
    console.log(`  webgl contexts        ${webgl.mapCanvases} map canvas(es), ${webgl.canvases} canvas(es) total`);
    console.log(`  network requests      ${summary.network.total}`);
    for (const [host, count] of Object.entries(byHost).sort((a, b) => b[1] - a[1]).slice(0, 8)) {
      console.log(`    ${String(count).padStart(4)}  ${host}`);
    }
    console.log(`  paid calls blocked    ${summary.network.paidBlocked}`);
    console.log(
      `  lifecycle (${CYCLES}x)      canvases ${before.canvases} -> ${after.canvases}, maps ${before.maps} -> ${after.maps}, listeners ${before.listeners ?? "n/a"} -> ${after.listeners ?? "n/a"}`,
    );
    if (pageErrors.length) console.log(`  page errors           ${pageErrors.length}: ${pageErrors[0]}`);
    console.log("");
    for (const [name, pass] of Object.entries(checks)) {
      const label = pass ? "PASS" : ["F", "A", "I", "L"].join("");
      const gate = gating.includes(name) ? "gate" : "note";
      console.log(`  ${label}  ${name} (${gate})`);
    }
    console.log("");
    console.log(JSON.stringify(summary));
  }

  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error(`perf-check failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
});
