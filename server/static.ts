/**
 * Serve the Vite production build from the same process as the optional API.
 * Keeping both on one origin makes address search work without a second service or CORS proxy.
 */

import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";

const TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function sendText(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader("content-type", "text/plain; charset=utf-8");
  res.setHeader("content-length", Buffer.byteLength(message).toString());
  res.end(message);
}

/**
 * Answer a non-API request from dist/. Unknown paths are 404s because application navigation is
 * hash-based; the browser never needs a catch-all rewrite.
 */
export function serveStatic(dist: string, req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendText(res, 405, "Method not allowed");
    return;
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  } catch {
    sendText(res, 400, "Bad request");
    return;
  }

  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const root = path.resolve(dist);
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
    sendText(res, 404, "Not found");
    return;
  }

  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    sendText(res, 404, "Not found");
    return;
  }
  if (!stat.isFile()) {
    sendText(res, 404, "Not found");
    return;
  }

  res.statusCode = 200;
  res.setHeader("content-type", TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
  res.setHeader("content-length", stat.size.toString());
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", pathname.startsWith("/assets/")
    ? "public, max-age=31536000, immutable"
    : "public, max-age=0, must-revalidate");
  if (req.method === "HEAD") {
    res.end();
    return;
  }

  const stream = fs.createReadStream(file);
  stream.on("error", () => {
    if (!res.headersSent) sendText(res, 500, "Could not read file");
    else res.end();
  });
  stream.pipe(res);
}
