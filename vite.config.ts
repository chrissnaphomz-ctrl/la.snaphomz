import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { createGzip } from "node:zlib";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMlsService } from "./server/mls.ts";
import { HttpError } from "./server/http.ts";

/**
 * One codebase, one city per build. `VITE_CITY` (env or .env; default "la") picks a folder under
 * cities/: its city.json becomes the `__CITY__` constant in the bundle and fills index.html, and
 * its data/ folder is served and shipped at /data/. Set VITE_BASE (for example "/neighborhoods/")
 * when the site is served under a sub-path.
 */
const ROOT = path.dirname(fileURLToPath(import.meta.url));

export type CityConfig = {
  slug: string;
  name: string;
  domain: string;
  headline: string;
  sources: { credits: string };
};

function loadCity(slug: string): CityConfig {
  const file = path.join(ROOT, "cities", slug, "city.json");
  if (!fs.existsSync(file)) {
    const known = fs.existsSync(path.join(ROOT, "cities")) ? fs.readdirSync(path.join(ROOT, "cities")).join(", ") : "none";
    throw new Error(`VITE_CITY="${slug}" has no cities/${slug}/city.json (known cities: ${known})`);
  }
  return JSON.parse(fs.readFileSync(file, "utf-8")) as CityConfig;
}

/**
 * Dev and preview only: the MLS detail and exact-address routes run through the same normalized
 * service as the optional production server. The browser calls its own origin, so RealEstateAPI's
 * CORS allowlist is not involved. Without the key both routes answer available:false.
 */
function mlsProxy(apiKey: string | undefined, baseUrl: string): Plugin {
  const service = createMlsService({ apiKey: apiKey ?? null, baseUrl, timeoutMs: 12_000, cacheTtlMs: 60_000 });
  const install = (middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void }) => {
    const send = (res: import("node:http").ServerResponse, payload: unknown, status = 200) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(payload));
    };
    const fail = (res: import("node:http").ServerResponse, error: unknown) => {
      if (error instanceof HttpError) {
        send(res, { ok: false, error: error.code, message: error.message }, error.status);
        return;
      }
      send(res, { ok: false, error: "mls_unreachable", message: error instanceof Error ? error.message : "MLS request failed." }, 502);
    };

    middlewares.use("/api/mls/detail", async (req, res) => {
      const id = new URL(req.url ?? "/", "http://localhost").searchParams.get("id")?.trim() ?? "";
      if (!/^\d{1,12}$/.test(id)) {
        send(res, { ok: false, message: "A numeric listing id is required." }, 400);
        return;
      }
      try {
        send(res, await service.detail(id));
      } catch (error) {
        fail(res, error);
      }
    });

    middlewares.use("/api/mls/address-search", (req, res) => {
      if (req.method !== "POST") {
        send(res, { ok: false, message: "POST is required." }, 405);
        return;
      }
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      req.on("data", (chunk: Uint8Array) => {
        bytes += chunk.byteLength;
        if (bytes <= 8 * 1024) chunks.push(chunk);
      });
      req.on("end", async () => {
        if (bytes > 8 * 1024) {
          send(res, { ok: false, message: "Request body is too large." }, 413);
          return;
        }
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          send(res, await service.addressSearch(body));
        } catch (error) {
          fail(res, error instanceof SyntaxError ? new HttpError(400, "invalid_json", "Request body is not valid JSON.") : error);
        }
      });
      req.on("error", (error) => fail(res, error));
    });
  };
  return {
    name: "snaphomz-mls-proxy",
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

/** The commit a build came from, stamped on the page so anyone can tell which build they are looking at. */
function buildStamp(): string {
  try {
    const hash = execSync("git rev-parse --short HEAD", { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const dirty = execSync("git status --porcelain", { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().trim() !== "";
    return `${hash}${dirty ? "+" : ""} ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
  } catch {
    return new Date().toISOString().slice(0, 16).replace("T", " ");
  }
}

function cityPlugin(slug: string): Plugin {
  const city = loadCity(slug);
  const dataDir = path.join(ROOT, "cities", slug, "data");
  const publicCity = { slug: city.slug, name: city.name, domain: city.domain, headline: city.headline, credits: city.sources.credits };
  let base = "/";
  let outDir = "dist";
  return {
    name: "snaphomz-city",
    config: () => ({ define: { __CITY__: JSON.stringify(publicCity), __BUILD__: JSON.stringify(buildStamp()) } }),
    configResolved(config) {
      base = config.base;
      outDir = config.build.outDir;
    },
    transformIndexHtml: (html) => html.replaceAll("%CITY_NAME%", city.name),
    // Dev and preview: /data/* comes straight from the city folder.
    configureServer(server) {
      const prefix = `${base.replace(/\/$/, "")}/data/`;
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (!url.startsWith(prefix)) return next();
        const file = path.join(dataDir, path.normalize(decodeURIComponent(url.slice(prefix.length))));
        if (!file.startsWith(dataDir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return next();
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Vary","Accept-Encoding");
        const input=fs.createReadStream(file);
        if (/\bgzip\b(?!\s*;\s*q=0(?:\.0*)?\s*(?:,|$))/.test(req.headers["accept-encoding"] ?? "")) {
          res.setHeader("Content-Encoding","gzip");
          input.pipe(createGzip({level:1})).pipe(res);
        } else input.pipe(res);
      });
    },
    // Build: the city's data folder is copied into dist/data, the only non-hashed files in the bundle.
    closeBundle() {
      if (!fs.existsSync(dataDir)) throw new Error(`cities/${slug}/data is missing; run "npm run data" first`);
      fs.cpSync(dataDir, path.join(ROOT, outDir, "data"), { recursive: true });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, ROOT, "VITE_"), ...process.env };
  // REAPI_ keys are read only here, in Node. Vite exposes just VITE_ names to the bundle, so this never ships.
  const secrets = loadEnv(mode, ROOT, "REAPI_");
  const city = env.VITE_CITY || "la";
  return {
    base: env.VITE_BASE ?? "/",
    plugins: [react(), cityPlugin(city), mlsProxy(process.env.REAPI_API_KEY ?? secrets.REAPI_API_KEY, process.env.REAPI_BASE_URL ?? secrets.REAPI_BASE_URL ?? "https://api.realestateapi.com")],
    server: { port: 5190, strictPort: true },
    preview: { port: 5190, strictPort: true },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 1100,
      rollupOptions: {
        output: {
          // MapLibre is most of the bundle; keep it in its own long-cached chunk.
          manualChunks: { maplibre: ["maplibre-gl"], react: ["react", "react-dom"] },
        },
      },
    },
  };
});
