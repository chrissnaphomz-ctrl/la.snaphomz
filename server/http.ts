/**
 * A small router over node:http — no framework, no dependencies.
 *
 * Responsibilities are deliberately narrow: parse a JSON body with a size cap, apply the CORS
 * allowlist, enforce a per-request timeout so a slow handler cannot pin a socket, and turn both
 * thrown errors and `HttpError`s into the same JSON error shape. Route handlers only ever see
 * `RequestContext`; they never touch `req`/`res`.
 */

import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export const MAX_BODY_BYTES = 32 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

/** Every error response is shaped like this; `error` is a stable code, `message` is readable. */
export type ErrorBody = {
  ok: false;
  error: string;
  message: string;
  /** True when the failure is a missing capability rather than a fault. */
  available?: false;
  reason?: string;
};

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type Handler = (context: RequestContext) => Promise<unknown> | unknown;

export type RequestContext = {
  method: string;
  url: URL;
  /** Parsed JSON body, or null when the request had no body. */
  body: unknown;
  headers: IncomingMessage["headers"];
  /** The caller's Origin when it was on the allowlist; null otherwise. */
  origin: string | null;
  requestId: string;
};

export type Route = {
  method: "GET" | "POST";
  path: string;
  handler: Handler;
  /** Defaults to true. The client only ever POSTs JSON, so a wrong content type is a bug. */
  requireJson?: boolean;
};

export type RouterOptions = {
  corsOrigins: string[];
  /** GET endpoints that are cheap and side-effect free may skip the origin check (health). */
  routes: Route[];
  /** Called for every request with the outcome, for one log line each. */
  log?: (line: string) => void;
};

export type Router = (req: IncomingMessage, res: ServerResponse) => void;

function json(res: ServerResponse, status: number, payload: unknown, origin: string | null, requestId: string): void {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-request-id", requestId);
  if (origin) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "origin");
    res.setHeader("access-control-expose-headers", "x-request-id");
  }
  res.setHeader("content-length", Buffer.byteLength(body).toString());
  res.end(body);
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      reject(new HttpError(413, "body_too_large", `Request body is larger than ${MAX_BODY_BYTES} bytes`));
      req.resume();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        finish(() => reject(new HttpError(413, "body_too_large", `Request body is larger than ${MAX_BODY_BYTES} bytes`)));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      finish(() => {
        if (chunks.length === 0) return resolve(null);
        const text = Buffer.concat(chunks).toString("utf8");
        if (text.trim() === "") return resolve(null);
        try {
          resolve(JSON.parse(text));
        } catch {
          reject(new HttpError(400, "invalid_json", "Request body is not valid JSON"));
        }
      });
    });
    req.on("error", (error) => finish(() => reject(new HttpError(400, "body_read_failed", (error as Error).message))));
  });
}

/**
 * The allowlist is the only access rule: a browser page that did not come from one of the
 * configured origins gets no CORS headers, and the request is refused rather than served. The
 * server also refuses a mutating request from a page with an unlisted Origin even when the
 * request carried no preflight (a plain `fetch` with `content-type: text/plain` skips it).
 */
export function createRouter(options: RouterOptions): Router {
  const allowed = new Set(options.corsOrigins.map((origin) => origin.replace(/\/+$/, "")));
  const byPath = new Map<string, Map<string, Route>>();
  for (const route of options.routes) {
    const methods = byPath.get(route.path) ?? new Map<string, Route>();
    methods.set(route.method, route);
    byPath.set(route.path, methods);
  }

  return (req, res) => {
    const started = Date.now();
    const requestId = randomUUID().slice(0, 8);
    const rawOrigin = req.headers.origin;
    const origin = typeof rawOrigin === "string" && allowed.has(rawOrigin.replace(/\/+$/, "")) ? rawOrigin : null;
    const log = (status: number, note: string) => {
      if (options.log) options.log(`${status} ${req.method ?? "?"} ${(req.url ?? "").split("?")[0]} ${Date.now() - started}ms ${requestId}${note ? ` ${note}` : ""}`);
    };

    let url: URL;
    try {
      url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    } catch {
      json(res, 400, { ok: false, error: "bad_url", message: "Request URL could not be parsed" }, origin, requestId);
      log(400, "bad_url");
      return;
    }

    const preflightOrigin = typeof rawOrigin === "string" ? rawOrigin : null;
    if (req.method === "OPTIONS") {
      if (!preflightOrigin || !allowed.has(preflightOrigin.replace(/\/+$/, ""))) {
        json(res, 403, { ok: false, error: "origin_not_allowed", message: "This origin is not on the CORS allowlist" }, null, requestId);
        log(403, "origin_not_allowed");
        return;
      }
      res.statusCode = 204;
      res.setHeader("access-control-allow-origin", preflightOrigin);
      res.setHeader("vary", "origin");
      res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
      res.setHeader("access-control-allow-headers", "content-type");
      res.setHeader("access-control-max-age", "600");
      res.end();
      log(204, "preflight");
      return;
    }

    const methods = byPath.get(url.pathname);
    const route = methods?.get(req.method ?? "GET");
    if (!methods) {
      json(res, 404, { ok: false, error: "not_found", message: `No route for ${url.pathname}` }, origin, requestId);
      log(404, "not_found");
      return;
    }
    if (!route) {
      json(res, 405, { ok: false, error: "method_not_allowed", message: `${url.pathname} accepts ${[...methods.keys()].join(", ")}` }, origin, requestId);
      log(405, "method_not_allowed");
      return;
    }

    // A mutating call from an unlisted page is refused even if it dodged the preflight.
    const mutating = req.method === "POST";
    if (mutating && rawOrigin && !origin) {
      json(res, 403, { ok: false, error: "origin_not_allowed", message: "This origin is not on the CORS allowlist" }, null, requestId);
      log(403, "origin_not_allowed");
      return;
    }

    const timer = setTimeout(() => {
      if (!res.headersSent) {
        json(res, 504, { ok: false, error: "server_timeout", message: `The request took longer than ${REQUEST_TIMEOUT_MS} ms` }, origin, requestId);
        log(504, "server_timeout");
      }
    }, REQUEST_TIMEOUT_MS);
    timer.unref();

    void (async () => {
      try {
        if (mutating && route.requireJson !== false) {
          const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
          if (!contentType.startsWith("application/json")) {
            throw new HttpError(415, "content_type_required", "Send application/json", { expected: "application/json" });
          }
        }
        const body = mutating ? await readBody(req) : null;
        const context: RequestContext = { method: req.method ?? "GET", url, body, headers: req.headers, origin, requestId };
        const result = await route.handler(context);
        if (res.writableEnded) return;
        json(res, 200, result, origin, requestId);
        log(200, "");
      } catch (error) {
        if (res.writableEnded) return;
        if (error instanceof HttpError) {
          json(res, error.status, { ok: false, error: error.code, message: error.message, ...(error.details ?? {}) }, origin, requestId);
          log(error.status, error.code);
          return;
        }
        if (options.log) options.log(`handler failed in ${url.pathname}: ${(error as Error)?.stack ?? error}`);
        json(res, 500, { ok: false, error: "internal_error", message: "The server failed while handling this request" }, origin, requestId);
        log(500, "internal_error");
      } finally {
        clearTimeout(timer);
      }
    })();
  };
}

/** A single GET endpoint that reports what is configured, without revealing any key. */
export function healthBody(capabilities: { mls: boolean; routing: boolean }): Record<string, unknown> {
  return {
    ok: true,
    service: "snaphomz-optional-server",
    staticAppIndependent: true,
    capabilities: {
      mls: capabilities.mls ? "enabled" : "unconfigured",
      routing: capabilities.routing ? "enabled" : "unconfigured",
    },
  };
}
