#!/usr/bin/env node
// Post-process neighborhood JSON files in place. Run after `npm run data`, which writes unsplit files.
//
//   node scripts/postprocess_neighborhoods.mjs cities/la/data
//
// 1. Round coordinates to 5 decimal places (about 1 m). The source carries up to 15 decimals.
// 2. Move hazard geometry (flood, fire, liquefaction, landslide, fault) out of the main file into
//    <slug>.hazards.json, loaded after first paint. The main file keeps an empty FeatureCollection in
//    each slot, so the discovery index still sees which layers exist.
// 3. Store label anchors for the risk chapter in hazards.anchors. These mirror riskLabels() in
//    src/story/chapters.ts, so chapter building needs no geometry.
//
// Idempotent: running it twice gives the same result. An empty stub never overwrites a chunk that has data.

import fs from "node:fs";
import path from "node:path";

const DIR = process.argv[2];
if (!DIR) {
  console.error("usage: node scripts/postprocess_neighborhoods.mjs <dataDir>");
  process.exit(1);
}

const GEOM = ["flood", "fire", "liquefaction", "landslide", "fault"];
const SCALE = 1e5;
const round = (n) => Math.round(n * SCALE) / SCALE;
const COORD_KEYS = new Set(["coordinates", "center", "bounds", "lon", "lat"]);

function roundCoords(node, key = "") {
  if (typeof node === "number") return COORD_KEYS.has(key) ? round(node) : node;
  if (Array.isArray(node)) return node.map((value) => roundCoords(value, key));
  if (node && typeof node === "object") {
    const out = {};
    for (const [k, value] of Object.entries(node)) out[k] = roundCoords(value, k);
    return out;
  }
  return node;
}

// Mirrors featureArea / featureAnchor / largestFeature in src/lib/geo.ts.
function rings(feature) {
  const g = feature.geometry;
  if (!g) return [];
  if (g.type === "Polygon") return g.coordinates.slice(0, 1);
  if (g.type === "MultiPolygon") return g.coordinates.map((polygon) => polygon[0]);
  return [];
}
function ringArea(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) sum += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(sum / 2);
}
function featureArea(feature) {
  return rings(feature).reduce((total, ring) => total + ringArea(ring), 0);
}
function featureAnchor(feature) {
  const outer = rings(feature).sort((a, b) => ringArea(b) - ringArea(a))[0];
  if (!outer || outer.length === 0) return null;
  let lon = 0;
  let lat = 0;
  for (const point of outer) {
    lon += point[0];
    lat += point[1];
  }
  return [lon / outer.length, lat / outer.length];
}
function largestFeature(collection, accept = () => true) {
  if (!collection) return null;
  let best = null;
  let bestArea = 0;
  for (const feature of collection.features) {
    if (!accept(feature)) continue;
    const area = featureArea(feature);
    if (area > bestArea) {
      best = feature;
      bestArea = area;
    }
  }
  return best;
}
function anchorOf(feature, props) {
  if (!feature) return null;
  const at = featureAnchor(feature);
  if (!at) return null;
  return { lon: at[0], lat: at[1], props };
}

function computeAnchors(chunk) {
  const flood = largestFeature(chunk.flood, (f) => f.properties.cls === "sfha");
  const moderate = largestFeature(chunk.flood, (f) => f.properties.cls === "moderate");
  const fire = largestFeature(chunk.fire, (f) => Number(f.properties.severity) >= 2) ?? largestFeature(chunk.fire);
  return {
    flood: anchorOf(flood, { FLD_ZONE: flood?.properties.FLD_ZONE ?? null }),
    floodModerate: anchorOf(moderate, {}),
    fire: anchorOf(fire, { severity: fire?.properties.severity ?? null }),
    liquefaction: anchorOf(largestFeature(chunk.liquefaction), {}),
    landslide: anchorOf(largestFeature(chunk.landslide), {}),
    fault: anchorOf(largestFeature(chunk.fault), {}),
  };
}

let files = 0;
let split = 0;

for (const name of fs.readdirSync(DIR)) {
  if (!name.endsWith(".json") || name.endsWith(".hazards.json") || name === "index.json" || name === "discovery-index.json") continue;
  const mainPath = path.join(DIR, name);
  const chunkPath = path.join(DIR, `${name.replace(/\.json$/, "")}.hazards.json`);
  const main = JSON.parse(fs.readFileSync(mainPath, "utf8"));
  if (!main.hazards) continue;

  const existing = fs.existsSync(chunkPath) ? JSON.parse(fs.readFileSync(chunkPath, "utf8")) : {};
  const chunk = {};
  for (const key of GEOM) {
    const inMain = main.hazards[key];
    const hasGeometry = Boolean(inMain && inMain.features && inMain.features.length > 0);
    // Geometry in the main file wins. A stub with no geometry keeps whatever the chunk already has.
    chunk[key] = hasGeometry ? inMain : existing[key] ?? inMain ?? null;
    // The main file keeps a stub only where the layer exists, so truthiness still means "layer present"
    // for scripts/build_discovery_index.py. The stub has no features.
    main.hazards[key] = chunk[key] && chunk[key].features?.length ? { type: "FeatureCollection", features: [], chunked: true } : null;
  }
  if (!main.hazards.anchors || Object.values(chunk).some(Boolean)) main.hazards.anchors = computeAnchors(chunk);

  const roundedMain = roundCoords(main);
  const roundedChunk = roundCoords(chunk);
  fs.writeFileSync(mainPath, JSON.stringify(roundedMain));
  fs.writeFileSync(chunkPath, JSON.stringify(roundedChunk));
  if (GEOM.some((key) => chunk[key])) split += 1;
  files += 1;
}

console.log(`post-processed ${files} neighborhood files (${split} with hazard geometry) in ${DIR}`);
