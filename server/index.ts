/**
 * The optional SnapHomz server.
 *
 * Mounts three things and nothing else:
 *
 *   /api/health     — what this process can do, without revealing a key.
 *   /api/mls/*      — the RealEstateAPI proxy (server/mls.ts).
 *   /api/route      — routed travel times (server/route.ts).
 *
 * Start it with (Node 24; nothing to install):
 *
 *   node --experimental-strip-types server/index.ts
 *
 * `--experimental-strip-types` is listed explicitly even though Node 24 strips types by
 * default: it makes the intent obvious and the command works on any Node >= 22.18 too. There
 * are no runtime dependencies beyond Node itself.
 *
 * The static app does not need this process. Every browser feature it enables degrades to an
 * honest "unavailable" state when it is absent.
 */

import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.ts";
import { createRouter, healthBody } from "./http.ts";
import type { Route } from "./http.ts";
import { createMlsService } from "./mls.ts";
import { createRouteService } from "./route.ts";
import { serveStatic } from "./static.ts";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const config = loadConfig(ROOT);

const mls = createMlsService({
  apiKey: config.reapiKey,
  baseUrl: config.reapiBaseUrl,
  timeoutMs: config.upstreamTimeoutMs,
  cacheTtlMs: config.cacheTtlMs,
});

const routing = createRouteService({
  googleKey: config.googleMapsKey,
  timeoutMs: config.upstreamTimeoutMs,
  cacheTtlMs: config.cacheTtlMs,
});

const routes: Route[] = [
  {
    method: "GET",
    path: "/api/health",
    handler: () => ({
      ...healthBody({ mls: Boolean(config.reapiKey), routing: Boolean(config.googleMapsKey) }),
      propertyUiUrl: config.propertyUiUrl,
      cacheEntries: mls.cache.size(),
      note: "The static app works without this server; every feature here is optional.",
    }),
  },
  ...mls.routes,
  ...routing.routes,
];

/**
 * An optional module another agent may add later (for example an AI interpreter at
 * server/intelligence.ts). It is imported only if present, its absence is not an error, and a
 * failure inside it is logged rather than allowed to stop the two working proxies above. The
 * dynamic import stays a variable expression so Node does not resolve it at parse time.
 */
async function mountOptionalModules(target: Route[]): Promise<void> {
  const candidates = ["./intelligence.ts", "./intelligence.js"];
  for (const specifier of candidates) {
    try {
      const module = (await import(new URL(specifier, import.meta.url).href)) as {
        routes?: Route[];
        default?: { routes?: Route[] };
      };
      const provided = module.routes ?? module.default?.routes ?? [];
      for (const route of provided) {
        target.push(route);
        process.stdout.write(`  mounted optional route ${route.method} ${route.path}\n`);
      }
      if (provided.length > 0) return;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "ERR_MODULE_NOT_FOUND") return;
      // The module exists and is broken: say so, and carry on serving the proxies.
      process.stderr.write(`  optional module ${specifier} failed to load: ${(error as Error)?.message ?? error}\n`);
      return;
    }
  }
}

await mountOptionalModules(routes);

const handleApi = createRouter({
  corsOrigins: config.corsOrigins,
  routes,
  log: (line) => process.stdout.write(`${line}\n`),
});

const dist = path.join(ROOT, "dist");
const server = createServer((req, res) => {
  let pathname = "/";
  try {
    pathname = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`).pathname;
  } catch {
    // The API router and static server each return their own clear 400 response for malformed URLs.
  }
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    handleApi(req, res);
    return;
  }
  serveStatic(dist, req, res);
});

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    process.stderr.write(`\nPort ${config.port} is already in use. Set PORT to another value and start again.\n\n`);
    process.exit(1);
  }
  throw error;
});

server.listen(config.port, config.host, () => {
  const shown = config.host === "0.0.0.0" ? "localhost" : config.host;
  process.stdout.write(`\nSnapHomz optional server on http://${shown}:${config.port}\n`);
  process.stdout.write("  The static app works without this server.\n\n");
});

const shutdown = (signal: string) => {
  process.stdout.write(`\n${signal}: closing the optional server.\n`);
  server.close(() => process.exit(0));
  // Do not wait forever on a hung socket.
  setTimeout(() => process.exit(0), 2_000).unref();
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
