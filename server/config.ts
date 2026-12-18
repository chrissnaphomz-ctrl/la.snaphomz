/**
 * Environment for the optional SnapHomz server.
 *
 * Nothing here is required for the static app: `src/` runs from the JSON in cities/la/data with
 * no server at all. Each key below turns on exactly one capability, and a missing key is
 * reported by the endpoint that needed it rather than by a crash at boot.
 *
 * Two keys are refused loudly at boot rather than ignored later:
 *
 *   - a key with the VITE_ prefix, because Vite compiles VITE_* variables into the public
 *     bundle; a provider secret there is a leak, not a misconfiguration;
 *   - a wildcard CORS origin, because this server holds a paid listing key.
 */

import fs from "node:fs";
import path from "node:path";

export type Config = {
  port: number;
  host: string;
  corsOrigins: string[];
  /** RealEstateAPI key. Absent means /api/mls/* answers `available: false`. */
  reapiKey: string | null;
  /** Base URL for RealEstateAPI; overridable for a proxy or a test double. */
  reapiBaseUrl: string;
  /** Google key with the Routes API enabled, server-side only. */
  googleMapsKey: string | null;
  /** Where the main SnapHomz site lives, for the `fullListingUrl` the client builds. */
  propertyUiUrl: string;
  /** Upstream call budget, milliseconds. */
  upstreamTimeoutMs: number;
  /** How long a successful MLS response may be reused, milliseconds. */
  cacheTtlMs: number;
};

const DEFAULTS = {
  port: 8787,
  host: "127.0.0.1",
  propertyUiUrl: "https://www.snaphomz.com",
  upstreamTimeoutMs: 12_000,
  cacheTtlMs: 120_000,
} as const;

const warned: string[] = [];

export function warnings(): string[] {
  return [...warned];
}

/**
 * Load `server/.env` into process.env if it exists, then the repository's own `.env` (which
 * `.gitignore` already covers) for local development convenience. Node's own parser is used so
 * quoting behaves the way `node --env-file` does. An already-set environment variable always
 * wins: `loadEnvFile` never overwrites, and these calls do not either.
 */
export function loadEnvFiles(root: string): void {
  const candidates = [path.join(root, "server", ".env"), path.join(root, ".env")];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      process.loadEnvFile(file);
    } catch (error) {
      warned.push(`Could not read ${path.relative(root, file)}: ${(error as Error).message}`);
    }
  }
}

function clean(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? null : trimmed;
}

function fail(message: string): never {
  const lines = ["", "SnapHomz server cannot start:", `  ${message}`, "", "See server/README.md and server/.env.example.", ""];
  process.stderr.write(`${lines.join("\n")}\n`);
  process.exit(1);
}

function parsePort(raw: string | null): number {
  if (raw === null) return DEFAULTS.port;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) fail(`PORT="${raw}" is not a port between 1 and 65535`);
  return value;
}

function parsePositiveInt(raw: string | null, name: string, fallback: number, max: number): number {
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) fail(`${name}="${raw}" must be an integer between 1 and ${max}`);
  return value;
}

/**
 * Anything the browser will send as an Origin must be listed explicitly. A wildcard is refused
 * because the MLS proxy spends money per call and must not answer any page on the internet.
 */
function parseOrigins(raw: string | null): string[] {
  const fallback = ["http://localhost:5190", "http://127.0.0.1:5190"];
  const value = raw === null ? "" : raw.trim();
  if (value === "" || value === "*") {
    if (value === "*") fail('CORS_ORIGINS="*" would let any site spend the MLS key through this server; list origins explicitly');
    return fallback;
  }
  const origins: string[] = [];
  for (const part of value.split(",")) {
    const origin = part.trim().replace(/\/+$/, "");
    if (origin === "") continue;
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      fail(`CORS_ORIGINS entry "${part.trim()}" is not an origin like https://la.snaphomz.com`);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") fail(`CORS_ORIGINS entry "${origin}" must be http or https`);
    if (url.pathname !== "/" && url.pathname !== "") fail(`CORS_ORIGINS entry "${origin}" must not carry a path; give scheme, host and port only`);
    origins.push(url.origin);
  }
  if (origins.length === 0) fail('CORS_ORIGINS was set but lists no usable origin (e.g. "http://localhost:5190")');
  return origins;
}

/** Secrets must never be VITE_-prefixed: Vite inlines those into the public bundle. */
function assertNotViteKey(name: string, raw: string | null): string | null {
  // Checked even when the server-side twin is unset: that combination — the secret present only
  // under a VITE_ name — is the leak, not the absence of the server key.
  const viteTwin = process.env[`VITE_${name}`];
  if (viteTwin !== undefined && viteTwin.trim() !== "") {
    fail(
      `VITE_${name} is set. Vite compiles VITE_* variables into the JavaScript bundle, so that value is public. ` +
        `Remove VITE_${name} and keep the key only as ${name} in the server environment.`,
    );
  }
  if (raw === null) return null;
  if (/^sk[-_]/i.test(raw) && name !== "REAPI_API_KEY") {
    warned.push(`${name} looks like a provider secret; make sure it is scoped to the APIs this app calls`);
  }
  return raw;
}

export function loadConfig(root: string = process.cwd()): Config {
  loadEnvFiles(root);

  const reapiKey = assertNotViteKey("REAPI_API_KEY", clean(process.env.REAPI_API_KEY));
  const googleMapsKey = assertNotViteKey("GOOGLE_MAPS_API_KEY", clean(process.env.GOOGLE_MAPS_API_KEY));

  const config: Config = {
    port: parsePort(clean(process.env.PORT)),
    host: clean(process.env.HOST) ?? DEFAULTS.host,
    corsOrigins: parseOrigins(clean(process.env.CORS_ORIGINS)),
    reapiKey,
    reapiBaseUrl: (clean(process.env.REAPI_BASE_URL) ?? "https://api.realestateapi.com").replace(/\/+$/, ""),
    googleMapsKey,
    propertyUiUrl: (clean(process.env.PROPERTY_UI_URL) ?? DEFAULTS.propertyUiUrl).replace(/\/+$/, ""),
    upstreamTimeoutMs: parsePositiveInt(clean(process.env.UPSTREAM_TIMEOUT_MS), "UPSTREAM_TIMEOUT_MS", DEFAULTS.upstreamTimeoutMs, 60_000),
    cacheTtlMs: parsePositiveInt(clean(process.env.CACHE_TTL_MS), "CACHE_TTL_MS", DEFAULTS.cacheTtlMs, 3_600_000),
  };

  // Startup is deliberately chatty about what is missing: an operator who sees "MLS proxy
  // disabled" here will not wonder why the home panels are quiet in the browser.
  const notes: string[] = [];
  notes.push(reapiKey ? "MLS proxy: enabled (/api/mls/*)" : "MLS proxy: disabled, REAPI_API_KEY is not set");
  notes.push(googleMapsKey ? "Routing: enabled (/api/route)" : "Routing: disabled, GOOGLE_MAPS_API_KEY is not set");
  notes.push(`CORS: ${config.corsOrigins.join(", ")}`);
  process.stdout.write(`${notes.map((note) => `  ${note}`).join("\n")}\n`);
  for (const warning of warned) process.stdout.write(`  warning: ${warning}\n`);

  return config;
}
