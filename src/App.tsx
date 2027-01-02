import {HomeView} from "./property/HomeView";
import {HomePoints} from "./property/HomePoints";
import maplibregl from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppState } from "./app/useAppState";
import { useCamera } from "./app/useCamera";
import { Labels } from "./components/Labels";
import { TownSelector } from "./components/TownSelector";
import { Explore, exploreAvailable, type Sale3D, type ViewCamera } from "./explore/Explore";
import { CityMap } from "./Overview";
import { distanceM } from "./lib/geo";
import { money } from "./lib/format";
import { AreaLayers } from "./map/AreaLayers";
import { MapScene, disableTerrain, enableTerrain, mapAlive, showLayers } from "./map/MapScene";
import { setInteractiveForMode } from "./map/maplibreCamera";
import { prefersReducedMotion } from "./map/camera";
import { applyLayers, groundAt as groundAtPoint, setSelectedHome } from "./map/layers";
import { buildChapters, type Chapter } from "./story/chapters";
import { useScrollStory } from "./story/useScrollStory";
import { Headline, Swatch, saleMonth } from "./story/StoryChrome";
import { DataPanel } from "./story/DataPanel";
import { CityBackLink, CityProfile } from "./story/CityProfile";
import { HAZARD_KEYS, type HazardGeometry, type IndexEntry, type Neighborhood } from "./types";
import { priceHeatCells } from "./explore/priceGrid3d";
import { build, city } from "./city";
import { homesUrl, listingUrl } from "./links";
import { EMPTY_FILTERS, type CameraPose, type Filters } from "./interaction/types";
import { rank, digestFor } from "./discovery/rank";
import type { DiscoveryIndex } from "./discovery/types";
import { Discovery } from "./discovery/Discovery";
import { Comparison } from "./discovery/Comparison";
import { CompareTray } from "./discovery/CompareTray";
import { activeToRecords, salesToRecords } from "./property/records";
import { PropertyPanel } from "./property/PropertyPanel";
import { Aerial } from "./property/Aerial";
import { PropertyPin } from "./property/PropertyPin";
import { PropertyParcel } from "./property/PropertyParcel";
import { useProperty } from "./property/useProperty";
import { useOrbit } from "./property/useOrbit";
import type { PropertyRecord } from "./property/types";
import type { NearbyCategoryId, RouteSummary, RouteTarget } from "./features/contracts";
import { MapControls } from "./map/MapControls";
import { Locator } from "./map/Locator";
import { NavigationPanel } from "./navigation/NavigationPanel";
import {roadRoute} from "./navigation/roads";
import { computeRoute } from "./navigation/service";
import { AskSnappy } from "./intelligence/AskSnappy";
import { dispatchCommand } from "./intelligence/dispatch";
import type { Command } from "./intelligence/schema";
import { propertyApiAvailable } from "./lib/config";
import { clearPrefs, shareUrl } from "./lib/storage";
import { AddressSearch } from "./search/AddressSearch";
import { candidateToRecord, type MlsCandidate } from "./search/client";
import { areaForAddress } from "./search/area";
import { AddressJourney, type AddressJourneyState } from "./search/AddressJourney";
import logoSvg from "./assets/logo.svg?raw";

const DATA_BASE = `${import.meta.env.BASE_URL}data`;

export const DIVE_MS = 520;
export const DIVE_ZOOM = 1.0;
export const DIVE_PITCH = 60;
export const DIVE_BEARING = 14;

/** The pin id reserved for the home an address search found. No dataset index can reach it. */
const SEARCHED_SALE_ID = 9_000_001;

/** A pin for a home found by address, built straight from its record. */
function pinFromRecord(record: PropertyRecord): Sale3D {
  return {
    id: SEARCHED_SALE_ID,
    recordId: record.id,
    lon: record.lon,
    lat: record.lat,
    price: record.price,
    sqft: record.sqft,
    kind: record.kind,
    beds: record.beds,
    baths: record.detail?.baths ?? null,
    when: record.when,
    listing: record.listingId,
    address: record.address,
    status: record.status,
    interactive: true,
  };
}


const CHAPTER_NAMES: Record<string, string> = {
  hero: "Start",
  homes: "Homes",
  trend: "Prices",
  places: "Places",
  commute: "Commute",
  schools: "Schools",
  risks: "Risks",

  closing: "Next",
};

function chapterName(chapter: Chapter): string {
  return CHAPTER_NAMES[chapter.id] ?? chapter.id[0].toUpperCase() + chapter.id.slice(1);
}

let arrival: ViewCamera | null = null;

function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  const delta = ((b - a + 540) % 360) - 180;
  return a + delta * t;
}

const LEGEND: Record<string, Array<{ swatch: string; label: string }>> = {
  sales: [{ swatch: "dot #fb923c", label: "Orange · sold" }],
  active: [{ swatch: "ring #DCF763", label: "Yellow · for sale now" }],
  "home-pointers": [
    { swatch: "pointer #DCF763", label: "Yellow · for sale, click to view" },
    { swatch: "pointer #fb923c", label: "Orange · sold" },
  ],
  "sales-heat": [{ swatch: "heat", label: "Dollar volume of sales, last 12 months: warmer is more" }],
  routes: [
    { swatch: "solid #DCF763", label: "Drive, no traffic" },
    { swatch: "dot #DCF763", label: "Here" },
  ],
  parks: [{ swatch: "fill #34d399", label: "Parks and beaches" }],
  walk: [{ swatch: "fill #DCF763", label: "More walkable blocks" }],
  "pois-grocery": [{ swatch: "dot #DCF763", label: "Grocery" }],
  "pois-rail": [{ swatch: "dot #60a5fa", label: "Rail station" }],
  "pois-cafe": [{ swatch: "dot #ffffff", label: "Cafés and restaurants" }],
  schools: [
    { swatch: "dot #DCF763", label: "Elementary" },
    { swatch: "dot #fbbf24", label: "Middle" },
    { swatch: "dot #fb7185", label: "High" },
  ],
  zones: [{ swatch: "line #ffffff", label: "Attendance zones" }],
  flood: [{ swatch: "fill #3b82f6", label: "FEMA flood zone" }],
  fire: [{ swatch: "fill #f97316", label: "Fire hazard severity" }],
  liquefaction: [{ swatch: "fill #a855f7", label: "Liquefaction" }],
  landslide: [{ swatch: "fill #b45309", label: "Landslide" }],
  fault: [{ swatch: "fill #ef4444", label: "Fault zone" }],
  noise: [{ swatch: "fill #f97316", label: "Noise 55 to 75 dB" }],
  permits: [
    { swatch: "dot #DCF763", label: "New homes" },
    { swatch: "dot #ffffff", label: "Additions" },
    { swatch: "dot #60a5fa", label: "Pools" },
    { swatch: "dot #fbbf24", label: "Solar" },
    { swatch: "dot #9ca3af", label: "Other" },
  ],
};

function addressKey(value: string): string {
  return value.toLowerCase().replace(/\b(street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|court|ct|place|pl)\b\.?/g, " ").replace(/[^a-z0-9#]+/g, " ").trim();
}

export function App() {
  const { state, dispatch } = useAppState();
  const { snapshot } = state;
  const modeRef=useRef(snapshot.mode);
  modeRef.current=snapshot.mode;
  const routeVersion = useRef(0);
  const routeRequest = useRef<AbortController|null>(null);
  const [routeState,setRouteState]=useState<"idle"|"loading"|"failed">("idle");
  const [density,setDensity]=useState("Prices");
  const [index, setIndex] = useState<IndexEntry[]>([]);
  const [discovery, setDiscovery] = useState<DiscoveryIndex | null>(null);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [data, setData] = useState<Neighborhood | null>(null);
  const [hazards, setHazards] = useState<HazardGeometry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const camera = useCamera(map);
  const chapters = useMemo(() => (data ? buildChapters(data) : []), [data]);
  const { position, positionRef } = useScrollStory(chapters);
  // The discovery entry that carries this town's drive-time legs, for the hero's city profile.
  // It is null while the index loads (or if it failed), and the profile then leaves drive times
  // out rather than guessing them.
  const discoveryEntry = useMemo(
    () => (data && discovery ? discovery.entries.find((entry) => entry.slug === data.slug) ?? null : null),
    [data, discovery],
  );

  const overview = snapshot.mode === "city";
  const comparing = snapshot.mode === "compare";

  const [focusedArea, setFocusedArea] = useState<string | null>(null);
  const [selectedArea, setSelectedArea] = useState<string | null>(null);
  const [explore, setExplore] = useState<"off" | "on" | "closing">("off");
  const [story3dUnavailable, setStory3dUnavailable] = useState(false);
  // Provider failure and an address pick can finish in the same effect turn. The ref makes that
  // failure visible immediately, before React has committed the state update and rebuilt callbacks.
  const story3dUnavailableRef = useRef(false);
  // The story's latest camera pose, read by the Google 3D backdrop on Start and Homes.
  const storyCam = useRef<ViewCamera | null>(null);
  // The sale the 3D mesh has flown to. While it is set the backdrop keeps the mesh instead of the
  // story camera, and Explore pauses its own follow loop.
  /** The sale the 3D mesh has flown to, so the backdrop keeps the mesh instead of the story camera. */
  const [focusedSale, setFocusedSale] = useState<number | null>(null);
  /** The backdrop's own camera flight, so an address goes down to the house the way a pin does. */
  const flyRef = useRef<((sale: Sale3D) => void) | null>(null) as {
    current: ((sale: Sale3D) => void) | null;
    frameLine?: (line: Array<[number, number]>) => void;
    focusPoint?: (point: { lon: number; lat: number }) => void;
  };
  /** The backdrop mesh's zoom step, so the toolbar's + and − move the picture the reader sees. */
  const meshZoom = useRef<((direction: 1 | -1) => void) | null>(null);
  const [view,setView]=useState<"street"|"mesh"|null>(null);
  const [saleTip, setSaleTip] = useState<{lat:number;lon:number; price: number; beds: number; baths: number | null; sqft: number; kind: number; address: string; when: string; status: "sold" | "for sale" } | null>(null);
  const tipNode = useRef<HTMLDivElement>(null);
  const tipAt = useRef({ x: 0, y: 0 });
  const tipFor = useRef(-1);
  const freeLook = useRef(false);
  const pressed = useRef(false);
  const manualPose=useRef(false);
  const [panned,setPanned]=useState(false);
  const hovering = useRef<{ id: number } | null>(null);
  const lastCamera = useRef("");
  const resume = useRef<{ from: ViewCamera; at: number; ms?: number } | null>(null);
  const dive = useRef<{ at: number } | null>(null);

  const dataRef = useRef<Neighborhood | null>(null);
  dataRef.current = data;
  const [askOpen, setAskOpen] = useState(false);
  const [nearbyOpen, setNearbyOpen] = useState<NearbyCategoryId | null>(null);
  const [nearbyQuery, setNearbyQuery] = useState("");
  const [route, setRoute] = useState<RouteSummary | null>(null);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [searchedHome, setSearchedHome] = useState<PropertyRecord | null>(null);
  /** An address picked on the landing page, waiting for its area's data to load. */
  const pendingSearch = useRef<{ candidate: MlsCandidate; slug: string } | null>(null);
  /** An early landing-page pick, waiting for the discovery index needed to resolve its area. */
  const pendingLandingAddress = useRef<MlsCandidate | null>(null);
  /** The visible county → neighborhood → home handoff for an address chosen on the landing page. */
  const [addressJourney, setAddressJourney] = useState<AddressJourneyState | null>(null);
  const addressJourneyRef = useRef<AddressJourneyState | null>(null);
  addressJourneyRef.current = addressJourney;
  const addressJourneyId = useRef(0);
  const addressJourneyTimer = useRef(0);
  /**
   * The camera entrance for the current address search. Unlike the short-lived journey banner this
   * stays alive until the property is closed, so clearing the banner cannot remount the landed map.
   * A new id deliberately remounts the 3D surface and gives every later search the same gentle start
   * as the first search from the landing page.
   */
  const [addressFlight, setAddressFlight] = useState<{ id: number; lat: number; lon: number } | null>(null);
  /** A flight to a searched home, waiting for the 3D mesh to mount so there is something to fly. */
  const pendingFlight = useRef<Sale3D | null>(null);
  // Refs do not schedule effects. This counter wakes the flight effect when the landing-page flow
  // queues a request after story3d was already true.
  const [pendingFlightVersion, setPendingFlightVersion] = useState(0);

  // Property records for the current neighborhood, and the selected home.
  const sales = useMemo(() => (data ? salesToRecords(data) : []), [data]);
  const active = useMemo(() => (data ? activeToRecords(data) : []), [data]);
  // Every record, sold included. This is an id-lookup pool only, so a sold home opened by some other
  // path (a sale dot, a story label) still resolves; it is never a listing or navigation pool.
  const datasetHomes = useMemo(() => [...active, ...sales], [active, sales]);
  const allHomes = useMemo(() => searchedHome ? [...datasetHomes, searchedHome] : datasetHomes, [datasetHomes, searchedHome]);
  // Buyer-facing navigation is strictly the authenticated active feed. A missing feed is unknown,
  // not permission to turn a historical sale into a listing.
  const offered = active;
  const baseLayers = useMemo(() => ["active"], []);
  const selectedHome = useMemo<PropertyRecord | null>(() => {
    if (!snapshot.selectedListing) return null;
    return allHomes.find((home) => home.id === snapshot.selectedListing) ?? null;
  }, [allHomes, snapshot.selectedListing]);
  const detail = useProperty(selectedHome, state.generation);
  const orbit = useOrbit(map, selectedHome ? [selectedHome.lon, selectedHome.lat] : null);


  // Stable identity: the nearby panel re-asks for travel times whenever `origin` changes, so a fresh
  // object each render would cancel the request it just made and leave every row "checking".
  const navOrigin = useMemo(
    () => ({ lon: selectedHome?.lon ?? 0, lat: selectedHome?.lat ?? 0, label: selectedHome?.address ?? "This home" }),
    [selectedHome?.lon, selectedHome?.lat, selectedHome?.address],
  );

  // Places already in the neighborhood file. These are the same POIs the map draws, so the nearby
  // panel needs no key, no server and no request; a provider can only add to them.
  const localPlaces = useMemo(() => {
    const out: Array<{ name: string; lon: number; lat: number; category: string }> = [];
    const categories = data?.pois?.categories;
    for(const school of data?.schools??[])out.push({name:school.name,lon:school.lon,lat:school.lat,category:"school"});
    if (!categories) return out;
    for (const [category, list] of Object.entries(categories)) {
      for (const poi of list) out.push({ name: poi.name, lon: poi.lon, lat: poi.lat, category });
    }
    return out;
  }, [data]);

  // Discovery index, loaded once. It is small (≈155 KB) and independent of the story data.
  useEffect(() => {
    fetch(`${DATA_BASE}/discovery-index.json`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((loaded: DiscoveryIndex) => setDiscovery(loaded))
      .catch((reason: Error) => setDiscoveryError(`Could not load the discovery index (${reason.message}). Run "npm run data:discovery" first.`));
  }, []);

  useEffect(() => {
    fetch(`${DATA_BASE}/index.json`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((entries: IndexEntry[]) => setIndex(entries))
      .catch((reason: Error) => setError(`Could not load the neighborhood list (${reason.message}). Run "npm run data" first.`));
  }, []);

  // Load the neighborhood file when the slug changes. The map remounts per slug (keyed), so the
  // scene is rebuilt cleanly and no listener from the old one survives.
  useEffect(() => {
    let alive = true;
    setData(null);
    setHazards(null);
    setMap(null);
    lastCamera.current = "";
    manualPose.current=false; setPanned(false);
    freeLook.current = false;
    setRoute(null);
    if (!snapshot.slug) return;
    const controller=new AbortController();
    fetch(`${DATA_BASE}/${snapshot.slug}.json`,{signal:controller.signal})
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((loaded: Neighborhood) => {
        if (!alive) return;
        setData(loaded);
        // Hazard geometry is not needed for the first chapters. Fetch it once the browser is idle.
        const slug = snapshot.slug;
        const loadHazards = () => {
          if (!alive) return;
          fetch(`${DATA_BASE}/${slug}.hazards.json`, { signal: controller.signal })
            .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
            .then((geometry: HazardGeometry) => {
              if (alive) setHazards(geometry);
            })
            .catch((reason: Error) => console.warn(`Hazard layers not loaded for "${slug}" (${reason.message}).`));
        };
        const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts: { timeout: number }) => number }).requestIdleCallback;
        if (idle) idle(loadHazards, { timeout: 1500 });
        else setTimeout(loadHazards, 300);
      })
      .catch((reason: Error) => {
        if (alive) setError(`No data for "${snapshot.slug}" (${reason.message}).`);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [snapshot.slug]);

  const chapter: Chapter | undefined = chapters[position.active];
  // Start and Homes run on Google 3D; the other chapters stay on the MapLibre story for now.
  // Every guided chapter runs on the Google 3D backdrop. Hazards are drawn only on the chapters that declare them.
  // A home picked on the mesh keeps the backdrop for the same reason the story has it: the mesh flew
  // itself to the home, so unmounting it on focus would throw away the view the click just made.
  const story3d = exploreAvailable && !story3dUnavailable && Boolean(map) && mapAlive(map!) && (snapshot.mode === "guided" || ((snapshot.mode === "focus" || snapshot.mode === "route") && focusedSale !== null)) && explore === "off";
  const story3dRef = useRef(story3d);
  story3dRef.current = story3d;
  // The Prices heat, computed once per neighborhood rather than on every render.
  const heatCells = useMemo(() => (data ? priceHeatCells(data) : []), [data]);
  // A stable object: the backdrop redraws only when the neighborhood changes, not on every App render.
  const heat = useMemo(() => (data ? { cells: heatCells, median: data.market.all.medianPrice } : null), [data, heatCells]);


  // The story camera loop: only while the story owns the camera. In free/focus/orbit/street/route
  // the reader (or the property tools) own it, and this loop must not fight them.
  useEffect(() => {
    if (!map || !data || chapters.length === 0) return;
    if (snapshot.mode !== "guided") return;
    let frame = 0;
    let scheduled=false;
    let extra=false;
    const wake=()=>{
      extra=true;
      if(!scheduled){scheduled=true;frame=requestAnimationFrame(tickFrame)}
    };
    const wakeEvents=["scroll","resize"] as const;
    for(const event of wakeEvents)window.addEventListener(event,wake,{passive:true});
    const widthDegrees = data.bounds[1][0] - data.bounds[0][0];
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tickFrame = (now: number) => {
      if (!mapAlive(map)) return;
      scheduled=false;
      if (pressed.current||manualPose.current||map.dragPan.isActive()) return;
      const cameraT = Math.min(positionRef.current.cameraT, chapters.length-1);
      const from = Math.min(chapters.length - 1, Math.floor(cameraT));
      const to = Math.min(chapters.length - 1, from + 1);
      const t = cameraT - from;
      const a = chapters[from].camera;
      const b = chapters[to].camera;
      const widthPx = map.getContainer().clientWidth;
      const worldPx = (360 * widthPx * 0.8) / Math.max(widthDegrees, 1e-6);
      const fit = Math.log2(worldPx / 512);
      const cam = {
        center: [lerp(a.center[0], b.center[0], t), lerp(a.center[1], b.center[1], t)] as [number, number],
        zoom: Math.min(17.5, Math.max(8.5, fit + lerp(a.zoomDelta, b.zoomDelta, t))),
        pitch: lerp(a.pitch, b.pitch, t),
        bearing: lerpAngle(a.bearing, b.bearing, t),
        elevation: 0,
      };
      const diving = dive.current;
      if (diving) {
        const u = smoothstep((now - diving.at) / DIVE_MS);
        cam.zoom += DIVE_ZOOM * u;
        cam.pitch = lerp(cam.pitch, Math.max(cam.pitch, DIVE_PITCH), u);
        cam.bearing += DIVE_BEARING * u;
      }
      const back = resume.current;
      if (back) {
        const k = Math.min(1, (now - back.at) / (back.ms ?? 420));
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        cam.center = [lerp(back.from.center[0], cam.center[0], e), lerp(back.from.center[1], cam.center[1], e)];
        cam.zoom = lerp(back.from.zoom, cam.zoom, e);
        cam.pitch = lerp(back.from.pitch, cam.pitch, e);
        cam.bearing = lerpAngle(back.from.bearing, cam.bearing, e);
        cam.elevation = lerp(back.from.elevation ?? 0, 0, e);
        if (k >= 1) resume.current = null;
      }
      // The 3D backdrop reads the same pose, so the Google mesh follows the chapter camera.
      storyCam.current = { center: cam.center, zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing, altitude: 0 };
      const key = `${cam.center[0].toFixed(6)},${cam.center[1].toFixed(6)},${cam.zoom.toFixed(4)},${cam.pitch.toFixed(2)},${cam.bearing.toFixed(2)}`;
      if (key !== lastCamera.current) {
        map.jumpTo(cam);
        lastCamera.current = key;
      }
      if(extra||resume.current||(dive.current&&now-dive.current.at<DIVE_MS)){
        extra=false;
        scheduled=true;
        frame=requestAnimationFrame(tickFrame);
      }
    };
    if (arrival) {
      // Reduced motion gets no ease at all: the camera is already where it belongs, and easing it
      // in would be the very movement the reader asked to be spared. Placing it is instant.
      resume.current = still ? null : { from: arrival, at: performance.now(), ms: 460 };
      arrival = null;
    }
    lastCamera.current="";
    wake();
    return () => {
      cancelAnimationFrame(frame);
      for (const event of wakeEvents) window.removeEventListener(event, wake);
    };
  }, [map, data, chapters, positionRef, snapshot.mode,explore]);

  // Relief turns on the first time a story chapter pitches the camera. Flat chapters load without it.
  useEffect(() => {
    if (!map || !mapAlive(map) || snapshot.mode !== "guided") return;
    // The opening chapter sits at pitch 18 and stays flat. Chapters tilted past 30 degrees need relief to read.
    if (chapter && chapter.camera.pitch > 30) enableTerrain(map);
  }, [map, snapshot.mode, chapter]);

  // Story layers follow the chapter; the free map uses the reader's own layer set.
  useEffect(() => {
    if (!map || !mapAlive(map)) return;
    if (snapshot.mode === "guided") {
      showLayers(map, chapter?.id==="trend" && density!=="Sales heat" ? [] : chapter?.layers??[]);
      return;
    }
    applyLayers(map, selectedHome ? [] : snapshot.layers.length > 0 ? snapshot.layers : baseLayers);
  }, [map, snapshot.mode, snapshot.layers, selectedHome,chapter,density,baseLayers]);

  // Who owns the wheel and the single finger. In the guided story they belong to the page, so a
  // plain wheel scrolls the chapter and only ctrl/meta + wheel or a pinch reaches the map. The
  // moment the reader takes the map — free explore, a home, a comparison — the wheel zooms at the
  // pointer instead. Without this the map kept cooperative gestures for the whole session and a
  // plain wheel did nothing in free mode.
  useEffect(() => {
    if (!map || !mapAlive(map)) return;
    setInteractiveForMode(map, snapshot.mode);
  }, [map, snapshot.mode]);

  // The selected home's halo lives above the data layers. Travel routes are deliberately kept
  // off this 2D map; the photorealistic 3D view owns the road line and both endpoint pins.
  useEffect(() => {
    if (!map || !mapAlive(map)) return;
    setSelectedHome(map, selectedHome ? [selectedHome.lon, selectedHome.lat] : null);
  }, [map, selectedHome]);

  // Report the camera to the document so tests and the locator can read it without a React render.
  useEffect(() => {
    if (!map || !mapAlive(map)) return;
    const report = () => {
      const centre = map.getCenter();
      document.documentElement.dataset.camera = `${centre.lng.toFixed(6)},${centre.lat.toFixed(6)},${map.getZoom().toFixed(4)},${map.getPitch().toFixed(2)},${map.getBearing().toFixed(2)}`;
    };
    report();
    map.on("move", report);
    return () => {
      map.off("move", report);
    };
  }, [map]);

  const pick = useCallback(
    (next: string) => {
      if (next === snapshot.slug) {
        if (snapshot.mode === "guided") window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      // Leaving this town: drop its data straight away so no price badge or short summary of the
      // old town lingers on the way to the next, and open the next story at its first chapter.
      setData(null);
      setHazards(null);
      window.scrollTo(0, 0);
      window.location.hash = next ? `/${next}` : "/";
      dispatch(next ? { type: "enter-neighborhood", slug: next } : { type: "city" });
    },
    [snapshot.slug, snapshot.mode, dispatch],
  );

  /**
   * A home found by MLS address on the landing page. The home can sit in any neighbourhood, so the
   * area whose bounds hold it is opened first; the address is held until that area's data loads,
   * then opened there like any other home. Approximate-boundary gaps use the nearest supported area.
   */
  const openAddressFromLanding = useCallback(
    (candidate: MlsCandidate) => {
      const record = candidateToRecord(candidate);
      if (!record) return;
      if (!discovery) {
        pendingLandingAddress.current = candidate;
        return;
      }
      const area = areaForAddress(discovery.entries, record.lon, record.lat);
      if (!area) return;
      pendingSearch.current = { candidate, slug: area.slug };
      const journey: AddressJourneyState = {
        id: ++addressJourneyId.current,
        slug: area.slug,
        lon: record.lon,
        lat: record.lat,
        address: candidate.addressSuppressed ? "Selected property" : (candidate.address.full || "Selected property"),
        areaName: area.name,
        phase: "loading",
      };
      setFocusedArea(area.slug);
      setSelectedArea(area.slug);
      setAddressJourney(journey);
      // Enter the photorealistic surface immediately. The slow movement now belongs to the 3D
      // camera itself, rather than spending the first part of the journey on the county map.
      pick(area.slug);
    },
    [discovery, pick],
  );

  const revealAddressJourney = useCallback(() => {
    const current = addressJourneyRef.current;
    if (!current || current.phase === "reveal") return;
    window.clearTimeout(addressJourneyTimer.current);
    setAddressJourney({ ...current, phase: "reveal" });
    addressJourneyTimer.current = window.setTimeout(() => setAddressJourney(null), 480);
  }, []);

  useEffect(() => () => window.clearTimeout(addressJourneyTimer.current), []);

  // The address box is usable while the small discovery index is loading. If someone chooses a
  // result in that window, resolve it as soon as the index arrives instead of dropping the click.
  useEffect(() => {
    if (!discovery || !pendingLandingAddress.current) return;
    const candidate = pendingLandingAddress.current;
    pendingLandingAddress.current = null;
    openAddressFromLanding(candidate);
  }, [discovery, openAddressFromLanding]);

  const readCamera = useCallback((): ViewCamera => {    const centre = map!.getCenter();
    const exaggeration = map!.getTerrain()?.exaggeration ?? 1;
    const altitude = (map!.queryTerrainElevation(centre) ?? 0) / exaggeration;
    return { center: [centre.lng, centre.lat], zoom: map!.getZoom(), pitch: map!.getPitch(), bearing: map!.getBearing(), altitude, elevation: map!.transform.elevation };
  }, [map]);

  const enterExplore = useCallback(() => {
    if (!map || !exploreAvailable || explore !== "off" || !mapAlive(map)) return;
    dive.current = { at: performance.now() };
    setExplore("on");
  }, [map, explore]);
  const enterExploreRef = useRef(enterExplore);
  enterExploreRef.current = enterExplore;

  const exitExplore = useCallback(
    (cam: ViewCamera) => {
      if (explore !== "on") return;
      const pitch = Math.min(80, Math.max(0, cam.pitch));
      const elevation = cam.altitude * (map?.getTerrain()?.exaggeration ?? 1);
      if (map && mapAlive(map)) {
        map.jumpTo({ center: cam.center, zoom: cam.zoom, pitch, bearing: cam.bearing, elevation });
      }
      dive.current = null;
      setExplore("closing");
      window.setTimeout(() => setExplore("off"), 500);
    },
    [explore, map],
  );

  const sales3d = useMemo<Sale3D[]>(() => {
    if (!data) return [];
    const pin = (s: Neighborhood["sales"][number], id: number, recordId: string, status: Sale3D["status"], interactive: boolean): Sale3D => ({
      id,
      recordId,
      lon: s[0],
      lat: s[1],
      price: s[2],
      sqft: s[3],
      kind: s[4],
      beds: s[5],
      baths: Number.isFinite(s[9]) && Number(s[9]) > 0 ? Number(s[9]) : null,
      when: saleMonth(data.market.window.to, s[6]),
      listing: interactive ? (s[7] ?? "") : "",
      address: s[8] ?? "",
      status,
      interactive,
    });
    const listings = (data.active ?? []).map((s, i) => pin(s, data.sales.length + i, `active-listing:${i}`, "for sale", true));
    // Sold markers establish market context only. Keep a small, evenly distributed sample, strip
    // their redirect ids, and make them non-interactive so nobody can mistake history for inventory.
    const decorativeCount = Math.min(12, data.sales.length);
    const sold = Array.from({ length: decorativeCount }, (_, i) => {
      const id = Math.floor((i * data.sales.length) / decorativeCount);
      return pin(data.sales[id], id, `closed-sale:${id}`, "sold", false);
    });
    // A home found by address is not added here. Adding it would remount the pin layer and cancel the
    // flight to it, so it is mounted by the flight itself (see `pinFromRecord`).
    return [...listings, ...sold];
  }, [data]);

  /** Hand the camera to the reader: freeze the story and keep a checkpoint. */
  const enterFree = useCallback(() => {
    if (freeLook.current || !map || !mapAlive(map)) return;
    freeLook.current = true;
    dispatch({ type: "grab", camera: camera.read() });
  }, [map, dispatch, camera]);

  const leaveFree = useCallback(() => {
    if (!freeLook.current) return;
    freeLook.current = false;
    manualPose.current=false; setPanned(false);
    if (!map || !mapAlive(map)) return;
    camera.cancel();
    // Resuming eases the camera back to the chapter so the return is not a jump cut. Under reduced
    // motion the jump cut is what the reader asked for, so no transition is started at all.
    resume.current = prefersReducedMotion() ? null : { from: readCamera(), at: performance.now() };
    dispatch({ type: "resume-tour" });
  }, [map, camera, readCamera, dispatch]);

  const goToChapter = useCallback(
    (i: number) => {
      if (chapters.length === 0) return;
      manualPose.current=false; setPanned(false);
      lastCamera.current="";
      if(map)setInteractiveForMode(map,"guided");
      const at = Math.min(chapters.length - 1, Math.max(0, i));
      let top = 0;
      for (let k = 0; k < at; k += 1) top += chapters[k].height * window.innerHeight;
      if (at > 0 && at < chapters.length - 1) top += chapters[at].height * window.innerHeight * 0.12;
      window.scrollTo({ top: Math.round(top), behavior: "smooth" });
    },
    [chapters,map],
  );

  /** Hide relief for a property close-up. Closing the home does not bring it back at that zoom. */
  const hideRelief = useCallback(() => {
    if (!map || !mapAlive(map)) return;
    disableTerrain(map);
  }, [map]);

  /** Fly down to a sale and pin its card; a second click on the dot, or the card, opens the listing. */
  const focusSale = useCallback(
    (sale: { id: number; lon: number; lat: number; price: number; beds: number; sqft: number; kind: number; listing: string; address: string; when: string; status: "sold" | "for sale" }) => {
      if (!map || !mapAlive(map)) return;
      enterFree();
      tipFor.current = -1;
      setSaleTip(null);
      // Same close-up as openHome: relief off so the ground stays clean at street-level zoom.
      hideRelief();
      // The one camera writer owns the motion; the zoom only ever goes in, so a dot clicked while
      // already close does not pull back out.
      void camera.flyTo(
        { center: [sale.lon, sale.lat], zoom: Math.max(map.getZoom(), 18.2), pitch: 58, bearing: map.getBearing() + 18, elevation: 0 },
        { ms: 620, padding: {top:0,left:0,right:window.innerWidth>900?440:0,bottom:window.innerWidth<=900?240:0} },
      );
      // The record id is `${source}:${index}`; the map's sale ids match the sales source order.
      const record = sale.id < (data?.sales.length ?? 0) ? `closed-sale:${sale.id}` : `active-listing:${sale.id - (data?.sales.length ?? 0)}`;
      dispatch({ type: "focus-home", listingId: record, camera: camera.read() });
    },
    [map, enterFree, dispatch, camera, data, hideRelief],
  );

  /**
   * A pin picked on the story's 3D mesh. The mesh flies itself to the home, so this only records
   * which sale it went to and selects the matching record; the backdrop stays mounted while the
   * property panel opens over it. Unlike focusSale it never moves the MapLibre camera.
   */
  const pickHome = useCallback(
    (sale: Sale3D) => {
      setFocusedSale(sale.id);
      dispatch({ type: "focus-home", listingId: sale.recordId, camera: camera.read() });
    },
    [dispatch, camera],
  );

  const groundAt = useCallback(
    (lon: number, lat: number): number | null => {
      if (!map || !data) return null;
      const [[west, south], [east, north]] = data.bounds;
      // The loaded DEM belongs to this neighborhood view. Querying it for a nationwide MLS result
      // can return zero or a stale tile, which is not a trustworthy elevation for Google's mesh.
      if (lon < west || lon > east || lat < south || lat > north) return null;
      return groundAtPoint(map, lon, lat);
    },
    [map, data],
  );

  const lookAt = useCallback(
    (at: { lon: number; lat: number }) => {
      if (!map || !mapAlive(map) || explore !== "off") return;
      enterFree();
      const ground = map.queryTerrainElevation([at.lon, at.lat]) ?? 0;
      const ms = 500;
      void camera
        .flyTo({ center: [at.lon, at.lat], zoom: Math.max(map.getZoom(), 16.4), pitch: 60, bearing: map.getBearing(), elevation: ground }, { ms })
        // Under reduced motion the flight lands at once, so the 3D handoff must not wait 1.3 s for it.
        .then((arrived) => {
          if (arrived) enterExploreRef.current();
        });
    },
    [map, explore, camera, enterFree],
  );

  const hop = useCallback(
    (next: string) => {
      const entry = index.find((e) => e.slug === next);
      if (!map || !mapAlive(map) || !entry || next === snapshot.slug || explore !== "off") {
        pick(next);
        return;
      }
      enterFree();
      void camera
        .flyTo(
          { center: entry.center, zoom: Math.max(11, map.getZoom() - 0.9), pitch: Math.min(map.getPitch(), 50), bearing: map.getBearing(), elevation: 0 },
          { ms: 420 },
        )
        .then((arrived) => {
          // Where the camera ended up is where the new story should ease in from. Reduced motion has
          // no ease to make, so it goes straight to the chapter pose.
          if (!arrived || !mapAlive(map)) return;
          if (!prefersReducedMotion()) arrival = readCamera();
          pick(next);
        });
    },
    [map, index, snapshot.slug, explore, camera, readCamera, enterFree, pick],
  );

  const actions = useRef({ enterFree, leaveFree, focusSale, goToChapter });
  actions.current = { enterFree, leaveFree, focusSale, goToChapter };

  /** Open a home from the free map: fly to it, then focus it. */
  const openHome = useCallback(
    (home: PropertyRecord) => {
      if (!map || !mapAlive(map)) return;
      // A selected home is a close oblique look at the lot, not a camera flight over a landscape.
      // Terrain is off here: the DEM's source zoom stops at 12, so relief at 18 tears the ground
      // into wedges, and at this distance it adds nothing over an aerial photo.
      hideRelief();
      const pose: CameraPose = {
        center: [home.lon, home.lat],
        zoom: 18.4,
        pitch: 56,
        bearing: map.getBearing() + 12,
        elevation: 0,
      };
      void camera.flyTo(pose, { ms: 900, padding: { top: 0, bottom: 0, left: 0, right: window.innerWidth > 900 ? 440 : 0 } });
      dispatch({ type: "focus-home", listingId: home.id, camera: camera.read() });
    },
    [map, camera, dispatch, hideRelief],
  );

  /**
   * A picked address opens like a clicked pin: the mesh flies down to it and the property panel comes
   * up with the same nearby and directions tools. A home already in this neighborhood's feed reuses
   * its own pin; anything else is added as one search pin, so the mesh has somewhere to land.
   */
  const openAddressCandidate = useCallback(
    (candidate: MlsCandidate) => {
      const record = candidateToRecord(candidate);
      if (!record) return "map" as const;
      const currentJourney = addressJourneyRef.current;
      const journeyMatches = currentJourney !== null
        && Math.abs(currentJourney.lon - record.lon) < 1e-7
        && Math.abs(currentJourney.lat - record.lat) < 1e-7;
      setAddressFlight({
        id: journeyMatches ? currentJourney.id : ++addressJourneyId.current,
        lat: record.lat,
        lon: record.lon,
      });
      const key = candidate.addressSuppressed ? "" : addressKey(candidate.address.full);
      const existing = datasetHomes.find((home) =>
        home.listingId === candidate.listingId ||
        (key !== "" && addressKey(home.address) === key && distanceM([home.lon, home.lat], [record.lon, record.lat]) < 120),
      );
      const home = existing ?? record;
      // The pin for an existing home is the one this dataset already drew. A new address is turned
      // into a pin from its record here, so the flight never waits for a state update to land.
      const sale = existing ? (sales3d.find((entry) => entry.recordId === existing.id) ?? null) : pinFromRecord(record);
      if (existing) setSearchedHome(null);
      else setSearchedHome(record);
      // Google 3D is optional. Without it, use the same close MapLibre property camera as every
      // other home instead of opening the fact panel over an unchanged neighborhood view.
      if (!exploreAvailable || story3dUnavailableRef.current) {
        pendingFlight.current = null;
        setFocusedSale(null);
        openHome(home);
        return "map" as const;
      }
      if (!sale) {
        // An existing home with no pin (a sold record outside the sample): the camera path still lands on it.
        openHome(home);
        return "map" as const;
      }
      // The same two-step approach a clicked pin uses, so an address reads like any other home.
      setFocusedSale(sale.id);
      // From the landing page the 3D backdrop is not up yet, so nothing is there to fly. The flight
      // is held until the mesh mounts, then run, so the reader lands on the house either way.
      // Keep the request pending until the mesh confirms it by mounting the pin. The imperative
      // handle can briefly belong to a backdrop that is being replaced during the city-to-story
      // transition, so a single successful function call is not yet proof that the flight survived.
      pendingFlight.current = sale;
      setPendingFlightVersion((version) => version + 1);
      flyRef.current?.(sale);
      dispatch({ type: "focus-home", listingId: sale.recordId, camera: camera.read() });
      return "mesh" as const;
    },
    [datasetHomes, sales3d, openHome, dispatch, camera, story3dUnavailable],
  );

  // The optional photorealistic renderer can fail after a searched address has already selected a
  // home. Drop the failed surface and finish on the MapLibre property camera, which is always
  // available with the neighborhood data.
  const onStory3dUnavailable = useCallback(() => {
    story3dUnavailableRef.current = true;
    setStory3dUnavailable(true);
    setAddressFlight(null);
    pendingFlight.current = null;
    if (focusedSale !== null && selectedHome) {
      setFocusedSale(null);
      openHome(selectedHome);
      if (addressJourneyRef.current) {
        window.clearTimeout(addressJourneyTimer.current);
        addressJourneyTimer.current = window.setTimeout(revealAddressJourney, 980);
      }
    }
  }, [focusedSale, selectedHome, openHome, revealAddressJourney]);

  // A flight asked for before the mesh existed runs as soon as the backdrop can take it. The mesh
  // handle deliberately knows how to queue until its pin layer mounts and how to add a searched
  // home's pin. The request is retried until the pin appears; importantly, each retry asks for the
  // flight before checking the pin, because the ask itself is what mounts a searched home's pin.
  useEffect(() => {
    if (!story3d || !pendingFlight.current) return;
    let alive = true;
    let tries = 0;
    const run = () => {
      if (!alive || !pendingFlight.current) return;
      const sale = pendingFlight.current;
      if (flyRef.current) {
        flyRef.current(sale);
        if (document.querySelector(`[data-listing-id="${sale.id}"]`)) {
          pendingFlight.current = null;
          return;
        }
      }
      if (tries++ < 120) window.setTimeout(run, 100);
    };
    run();
    return () => {
      alive = false;
    };
  }, [story3d, pendingFlightVersion]);

  // The landing page's address waits here until its neighbourhood has loaded, then opens like any
  // other home. It is cleared first so a failed load cannot open it twice or on the wrong area.
  useEffect(() => {
    const waiting = pendingSearch.current;
    if (!waiting || !data || !map || data.slug !== waiting.slug) return;
    pendingSearch.current = null;
    const current = addressJourneyRef.current;
    if (current) setAddressJourney({ ...current, phase: "home" });
    const path = openAddressCandidate(waiting.candidate);
    // MapLibre has no mesh-settle event. Its close property flight is 900 ms, so reveal just after.
    if (path === "map") {
      window.clearTimeout(addressJourneyTimer.current);
      addressJourneyTimer.current = window.setTimeout(revealAddressJourney, 980);
    }
  }, [data, map, openAddressCandidate, revealAddressJourney]);

  const closeHome = useCallback(() => {
    orbit.stop();
    setRoute(null);
    setNearbyOpen(null);
    setFocusedSale(null);
    setSearchedHome(null);
    setAddressFlight(null);
    dispatch({ type: "close-home", camera: camera.read() });
  }, [dispatch, camera, orbit, map]);

  // Browser/back or the wordmark can leave a focused property without calling closeHome. Do not
  // carry that address entrance into a later ordinary neighborhood visit.
  useEffect(() => {
    if (snapshot.mode === "city") setAddressFlight(null);
  }, [snapshot.mode]);

  // The mesh focus lasts exactly as long as that same home stays open in focus. Closing it, resuming
  // the story, changing neighborhood, leaving for street view, or opening another home by a path
  // that flies the MapLibre camera (the panel's previous/next, a free-map dot) all drop it: the
  // backdrop unmounts in those modes and would remount at the story pose, so holding the focus
  // would only bring the mesh back at the wrong place.
  useEffect(() => {
    if (focusedSale === null) return;
    // The searched home's pin is not in `sales3d`, so its record comes from the search itself.
    const record = focusedSale === SEARCHED_SALE_ID ? (searchedHome?.id ?? null) : (sales3d.find((entry) => entry.id === focusedSale)?.recordId ?? null);
    if (record === null || (snapshot.mode !== "focus" && snapshot.mode !== "route") || snapshot.selectedListing !== record) setFocusedSale(null);
  }, [focusedSale, sales3d, searchedHome, snapshot.selectedListing, snapshot.mode, snapshot.slug, data]);

  // Only authenticated active listings answer a click. Closed sales remain available as analytical
  // layers but never open a property panel or listing redirect.
  useEffect(() => {
    if (!map || !mapAlive(map) || !data) return;
    type SaleHit = { id: number; lon: number; lat: number; price: number; beds: number; baths: number | null; sqft: number; kind: number; listing: string; address: string; when: string; status: "sold" | "for sale" };
    const salesRows = data.sales;
    const activeRows = data.active ?? [];
    const windowTo = data.market.window.to;
    const saleAt = (point: maplibregl.Point): SaleHit | null => {
      const available=(id:string,opacity:"circle-opacity"|"text-opacity")=>map.getLayer(id)&&map.getLayoutProperty(id,"visibility")!=="none"&&map.getPaintProperty(id,opacity)!==0;
      const activeCircle=available("active","circle-opacity");
      const activePointer=available("active-pointers","text-opacity");
      if(!activeCircle&&!activePointer)return null;
      const layers=[...(activeCircle?["active"]:[]),...(activePointer?["active-pointers"]:[])];
      const hits=map.queryRenderedFeatures([[point.x-5,point.y-5],[point.x+5,point.y+5]],{layers});
      let best=-1,gap=Infinity;
      for(const hit of hits){
        const i=Number(hit.id);
        const row=activeRows[i];
        if(!row)continue;
        const d=map.project([row[0],row[1]]).dist(point);
        if(d<gap){best=i;gap=d}
      }
      if(best<0)return null;
      const s = activeRows[best];
      return { id: salesRows.length + best, lon: s[0], lat: s[1], price: s[2], sqft: s[3], kind: s[4], beds: s[5], baths: Number.isFinite(s[9]) && Number(s[9]) > 0 ? Number(s[9]) : null, listing: s[7] ?? "", address: s[8] ?? "", when: saleMonth(windowTo, s[6]), status: "for sale" };
    };
    const releaseHover = () => {
      const current = hovering.current;
      if (!current) return;
      if(mapAlive(map)&&map.getSource("active"))map.setFeatureState({source:"active",id:current.id-salesRows.length},{hover:-1,ring:1});
      hovering.current = null;
    };
    const holdSaleHover = (id: number) => {
      if (hovering.current?.id === id) return;
      releaseHover();
      hovering.current={id};
      map.setFeatureState({source:"active",id:id-salesRows.length},{hover:.2,ring:.25});
    };
    const onClick = (event: maplibregl.MapMouseEvent) => {
      // The 3D pin layer handles clicks while the transparent MapLibre canvas is serving only as
      // the drag/wheel gesture surface. Letting both answer could select two different projections.
      if (story3dRef.current) return;
      const hit = saleAt(event.point);
      if (hit) {
        actions.current.focusSale(hit);
        return;
      }
    };
    let moveFrame = 0;
    let lastMove: maplibregl.MapMouseEvent | null = null;
    const onMove = (event: maplibregl.MapMouseEvent) => {
      if (story3dRef.current) return;
      if(pressed.current||map.isMoving()||event.originalEvent.buttons)return;
      lastMove = event;
      if (moveFrame) return;
      moveFrame = requestAnimationFrame(() => {
        moveFrame = 0;
        if (lastMove && mapAlive(map)&&!pressed.current&&!map.isMoving()) hitTest(lastMove);
      });
    };
    const clearTip = () => {
      tipFor.current = -1;
      setSaleTip((tip) => (tip ? null : tip));
    };
    const hitTest = (event: maplibregl.MapMouseEvent) => {
      const hit = saleAt(event.point);
      map.getCanvas().style.cursor = hit ? "pointer" : "";
      if (!hit) {
        releaseHover();
        clearTip();
        return;
      }
      holdSaleHover(hit.id);
      const rect = map.getCanvas().getBoundingClientRect();
      const y=rect.top+event.point.y;
      tipAt.current = { x: Math.max(132,Math.min(window.innerWidth-132,rect.left+event.point.x)), y:y<315?y+310:y };
      if (tipNode.current) {
        tipNode.current.style.left = `${tipAt.current.x}px`;
        tipNode.current.style.top = `${tipAt.current.y}px`;
      }
      if (tipFor.current !== hit.id) {
        tipFor.current = hit.id;
        setSaleTip({lat:hit.lat,lon:hit.lon, price: hit.price, beds: hit.beds, baths: hit.baths, sqft: hit.sqft, kind: hit.kind, address: hit.address, when: hit.when, status: hit.status });
      }
    };
    const onLeave = () => {
      releaseHover();
      map.getCanvas().style.cursor = "";
      clearTip();
    };
    const grab = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent) return;
      // A hand on the map ends any flight in progress as well as freezing the story.
      camera.cancel();
      orbit.cancel();
      if (modeRef.current === "guided") actions.current.enterFree();
      manualPose.current=true; setPanned(true);
      if(map.cooperativeGestures.isEnabled())map.cooperativeGestures.disable();
      resume.current=null;
      onLeave();
    };
    const onScroll = () => {
      if(manualPose.current&&!pressed.current&&!map.isMoving()){
        manualPose.current=false; setPanned(false);
        setInteractiveForMode(map,modeRef.current);
      }
    };
    const onPress = () => {
      pressed.current=true;
      camera.cancel();
      orbit.cancel();
      cancelAnimationFrame(moveFrame);
      moveFrame=0;
      onLeave();
    };
    const onRelease = () => { pressed.current=false; };
    const onMapMove = () => {
      if (!freeLook.current) return;
      releaseHover();
      clearTip();
    };
    const gestures = ["dragstart", "zoomstart", "rotatestart", "pitchstart"] as const;
    const canvas = map.getCanvas();
    map.on("click", onClick);
    map.on("mousemove", onMove);
    map.on("mouseout", onLeave);
    map.on("move", onMapMove);
    for (const name of gestures) map.on(name, grab);
    canvas.addEventListener("pointerdown",onPress, {capture:true});
    for(const name of ["pointerup","pointercancel","blur"])window.addEventListener(name,onRelease, {capture:true});
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      releaseHover();
      cancelAnimationFrame(moveFrame);
      if (mapAlive(map)) {
        map.off("click", onClick);
        map.off("mousemove", onMove);
        map.off("mouseout", onLeave);
        map.off("move", onMapMove);
        for (const name of gestures) map.off(name, grab);
      }
      canvas.removeEventListener("pointerdown",onPress, true);
    for(const name of ["pointerup","pointercancel","blur"])window.removeEventListener(name,onRelease, true);
    window.removeEventListener("scroll", onScroll);
      pressed.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, data]);

  // Keys: Escape closes the topmost transient view; arrows move through the chapters in the story.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if(document.querySelector("dialog.hv[open]"))return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
      if (event.key === "Escape") {
        if (askOpen) {
          setAskOpen(false);
          return;
        }
        if (nearbyOpen) {
          setNearbyOpen(null);
          return;
        }
        if (snapshot.mode === "street" || snapshot.mode === "orbit") {
          orbit.stop();
          dispatch({ type: "back", camera: camera.read() });
          return;
        }
        if (snapshot.mode === "focus" || snapshot.mode === "route") {
          closeHome();
          return;
        }
        if (snapshot.mode === "compare") {
          dispatch({ type: "compare-close", camera: camera.read() });
          return;
        }
        if (snapshot.mode === "free") {
          actions.current.leaveFree();
          return;
        }
        if (snapshot.mode === "guided" && explore === "off") {
          window.location.hash = "/";
          dispatch({ type: "city" });
        }
        return;
      }
      if (explore !== "off" || chapters.length === 0 || snapshot.mode !== "guided") return;
      const step = ["ArrowRight", "ArrowDown", "PageDown"].includes(event.key) ? 1 : ["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key) ? -1 : 0;
      if (step === 0) return;
      event.preventDefault();
      actions.current.goToChapter(positionRef.current.active + step);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chapters, explore, positionRef, snapshot.mode, askOpen, nearbyOpen, orbit, dispatch, camera, closeHome]);

  const settled = Boolean(chapter);
  // The sale-tip reset runs whenever the chapter changes; the month animation that once drove the
  // left-hand timeline is gone, since the numbers now live in the right-hand panel.
  useEffect(() => {
    if (!map || !mapAlive(map)) return;
    tipFor.current = -1;
    setSaleTip(null);
  }, [map, chapter?.id, snapshot.mode]);

  const legend = chapter ? chapter.layers.flatMap((layer) => LEGEND[layer] ?? []) : [];

  const filteredMatches = useMemo(() => {
    if (!discovery) return null;
    return rank(discovery.entries, snapshot.filters);
  }, [discovery, snapshot.filters]);

  const markers = useMemo(() => filteredMatches?.map(m => ({
    slug: m.entry.slug,
    price: digestFor(m.entry, snapshot.filters.homeType).digest?.medianPrice ?? null,
    verified: m.confident,
  })) ?? null, [filteredMatches, snapshot.filters.homeType]);

  const onOpenArea = useCallback(
    (slug: string) => {
      pick(slug);
    },
    [pick],
  );

  const onCommand = useCallback(
    (command: Command) => {
      dispatchCommand(command, {
        slug: snapshot.slug || null,
        selectedListingId: selectedHome?.id ?? null,
        knownSlugs: index.map((e) => e.slug),
        chapters: chapters.map((c) => c.id),
        flyToNeighborhood: (slug) => pick(slug),
        showProperties: (patch) =>
          dispatch({
            type: "set-filters",
            filters: {
              ...snapshot.filters,
              ...(patch.budgetMax !== undefined ? { budgetMax: patch.budgetMax } : {}),
              ...(patch.homeType ? { homeType: patch.homeType } : {}),
              ...(patch.lifestyle ? { lifestyle: patch.lifestyle as Filters["lifestyle"] } : {}),
            },
          }),
        focusProperty: (listingId) => {
          const home = allHomes.find((h) => h.id === listingId || h.listingId === listingId);
          if (home) openHome(home);
        },
        showNearby: (category, minutes, mode) => {
          void minutes;
          void mode;
          setNearbyQuery("");
          setNearbyOpen(category as NearbyCategoryId);
        },
        calculateRoute: () => undefined,
        toggleLayer: (id) => dispatch({ type: "toggle-layer", id }),
        compareNeighborhoods: (slugs) => {
          for (const slug of slugs) dispatch({ type: "compare-toggle", slug });
          dispatch({ type: "compare-open" });
        },
        startTour: (chapter) => {
          if (chapter) {
            const at = chapters.findIndex((c) => c.id === chapter);
            if (at >= 0) goToChapter(at);
          }
        },
        resumeTour: () => dispatch({ type: "resume-tour" }),
        showMarketTrends: () => goToChapter(chapters.findIndex((c) => c.id === "trend")),
        clarify: () => undefined,
      });
    },
    [dispatch, snapshot.filters, snapshot.slug, selectedHome, index, allHomes, openHome, chapters, goToChapter, pick],
  );

  const onShare = useCallback(() => {
    const url = shareUrl({ slug: snapshot.slug || null, filters: snapshot.filters });
    if (navigator.share) {
      void navigator.share({ title: "SnapHomz LA", url }).catch(() => undefined);
    } else {
      void navigator.clipboard?.writeText(url).catch(() => undefined);
    }
  }, [snapshot.slug, snapshot.filters]);

  const toggleSave = useCallback((id: string) => {
    setSaved((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // The property panel's "previous/next" walks the listed homes only, in map order: closed sales
  // stay readable if another path opens one, but you cannot step onto a sold home from here.
  const homeIndex = selectedHome ? offered.findIndex((h) => h.id === selectedHome.id) : -1;
  const previousHome = homeIndex > 0 ? offered[homeIndex - 1] : null;
  const nextHome = homeIndex >= 0 && homeIndex < offered.length - 1 ? offered[homeIndex + 1] : null;
  // A home opened from the address search is the reader's one destination, not a row in the list:
  // the panel shows no "Next home" for it.
  const searched = selectedHome !== null && searchedHome !== null && selectedHome.id === searchedHome.id;

  const onNearby = useCallback(
    (category: NearbyCategoryId) => {
      setRoute(null);routeVersion.current++;routeRequest.current?.abort();setRouteState("idle");
      setNearbyQuery("");
      setNearbyOpen(category);
      dispatch({ type: "route-open", camera: camera.read() });
    },
    [dispatch, camera],
  );

  const onNearbySearch = useCallback(
    (query: string) => {
      const clean = query.replace(/\s+/g, " ").trim();
      if (!clean) return;
      setRoute(null);routeVersion.current++;routeRequest.current?.abort();setRouteState("idle");
      setNearbyQuery(clean);
      setNearbyOpen("grocery");
      dispatch({ type: "route-open", camera: camera.read() });
    },
    [dispatch, camera],
  );

  useEffect(()=>{
    // Opening a home no longer forces the Google 3D fly-around dialog. The home opens on the map,
    // and the 3D view is one click away when the reader wants it.
    setView(null);
    setRouteState("idle");
    setRoute(null);
    setNearbyOpen(null);
    setNearbyQuery("");
    return ()=>{routeVersion.current++;routeRequest.current?.abort()};
  },[selectedHome?.id,data?.slug]);

  const frameRoute=(r:RouteSummary)=>{
    orbit.stop();
    // On the 3D backdrop, the mesh is the picture: pull it back so both ends of the route are on
    // screen, the way Google Maps frames a directions request.
    if (flyRef.frameLine) {
      flyRef.frameLine(r.line);
      return;
    }
    const xs=r.line.map(p=>p[0]),ys=r.line.map(p=>p[1]);
    const mobile=window.innerWidth<=900;
    void camera.fitBounds([[Math.min(...xs),Math.min(...ys)],[Math.max(...xs),Math.max(...ys)]],
      {maxZoom:16,ms:550,padding:{left:55,top:Math.min(124,window.innerHeight*.2),right:mobile?55:480,bottom:mobile?Math.round(window.innerHeight*.55):94}});
  };
  /**
   * A nearby-place click is about the destination, not the midpoint of its route. Land on the exact
   * place with a deliberately wider final frame; "Fit route" remains available when both endpoints
   * need to be framed together.
   */
  const focusRouteTarget=(target:RouteTarget)=>{
    orbit.stop();
    if (flyRef.focusPoint) {
      flyRef.focusPoint({ lon: target.lon, lat: target.lat });
      return;
    }
    const pose=camera.read();
    if (!pose) return;
    void camera.flyTo({center:[target.lon,target.lat],zoom:15.4,pitch:48,bearing:pose.bearing,elevation:0},
      {ms:1400,padding:{left:40,top:90,right:window.innerWidth>900?480:40,bottom:80}});
  };
  const onRoute=(target:RouteTarget|null,mode:RouteSummary["mode"]="driving")=>{
    const version=++routeVersion.current;
    routeRequest.current?.abort();
    setRoute(null);
    if(!target||!selectedHome){setRouteState("idle");return;}
    focusRouteTarget(target);
    const request=new AbortController();
    routeRequest.current=request;
    setRouteState("loading");
    void (async()=>{
      let result=await computeRoute(navOrigin,target,mode).catch(()=>null);
      if(request.signal.aborted)return;
      if(!result?.available)result=await roadRoute(navOrigin,target,mode,request.signal);
      if(version!==routeVersion.current||request.signal.aborted)return;
      if(!result.available){setRouteState("failed");return;}
      setRouteState("idle");
      setRoute(result.route);
    })().catch(()=>{if(version===routeVersion.current)setRouteState("failed")});
  };
  const resumeLabel = state.tour ? `Resume tour · ${chapterName(chapters.find((c) => c.id === state.tour?.chapterId) ?? chapters[0] ?? ({ id: "homes" } as Chapter))}` : null;
  const backLabel = snapshot.mode === "focus" || snapshot.mode === "orbit" || snapshot.mode === "route" ? "Back to the map" : snapshot.mode === "compare" ? "Close comparison" : snapshot.mode === "free" ? "Back to the tour" : null;

  return (
    <>
      {overview && index.length > 0 && (
        <CityMap
          index={index}
          areas={discovery?.entries}
          focused={focusedArea}
          selected={selectedArea}
          compareIds={snapshot.comparisonIds}
          markers={markers}
          onFocus={setFocusedArea}
          onSelect={setSelectedArea}
          onOpen={onOpenArea}
        />
      )}
      {data && <MapScene key={data.slug} data={data} hazards={hazards} onReady={setMap} />}
      {addressJourney && <AddressJourney journey={addressJourney} />}
      <div className="spacers">
        {chapters.map((c) => (
          <section key={c.id} style={{ ["--h" as string]: c.height * 100 }} />
        ))}
      </div>

      <header className="top">
        <a className="wordmark" href="#/" aria-label="Snaphomz" onClick={(event) => { event.preventDefault(); pick(""); }} dangerouslySetInnerHTML={{ __html: logoSvg }} />
        <div className="top-right">
          {panned&&snapshot.mode==="guided"&&<button className="map-recenter" onClick={()=>goToChapter(position.active)}>Recenter</button>}
          <span className="poc" title={`build ${build}`}>
            {snapshot.mode === "guided" && explore === "off" ? panned?"scroll to zoom":"drag to look around · ctrl + scroll zooms" : `${city.name} neighborhoods`}
          </span>
          {data && snapshot.mode === "free" && (
            <button type="button" className="tour-back show" onClick={leaveFree}>
              <span aria-hidden="true">↩</span> back to the tour
            </button>
          )}
          {data && exploreAvailable && (
            <button className={`look-around ${explore === "off" ? "show" : ""}`} onClick={()=>selectedHome?setView("mesh"):enterExplore()} title="Open this view in Google 3D and move around freely">
              <span className="look-around-icon" aria-hidden="true">⤢</span>3D map
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="splash">
          <div className="splash-mark" aria-label="Snaphomz" dangerouslySetInnerHTML={{ __html: logoSvg }} />
          <p>{error}</p>
        </div>
      )}
      {!error && !overview && (!data || !map) && (
        <div className="splash">
          <div className="splash-mark" aria-label="Snaphomz" dangerouslySetInnerHTML={{ __html: logoSvg }} />
          <p>Loading {index.find((e) => e.slug === snapshot.slug)?.name ?? "the neighborhood"}…</p>
        </div>
      )}

      {/* The discovery surface: the landing page's list, search and filters. */}
      {overview && (
        <Discovery
          index={discovery}
          error={discoveryError}
          filters={snapshot.filters}
          onFilters={(filters) => dispatch({ type: "set-filters", filters })}
          focused={focusedArea}
          onFocus={setFocusedArea}
          selected={selectedArea}
          onSelect={setSelectedArea}
          onOpen={onOpenArea}
          compareIds={snapshot.comparisonIds}
          onCompareToggle={(slug) => dispatch({ type: "compare-toggle", slug })}
          onCompareOpen={() => dispatch({ type: "compare-open" })}
          onResetFilters={() => { dispatch({ type: "set-filters", filters: EMPTY_FILTERS }); clearPrefs(); }}
          onAddressPick={openAddressFromLanding}
        />
      )}

      {/* The neighborhood story chrome, unchanged in feel. */}
      {!overview && data && chapter && map && (
        <>
          {!story3d && snapshot.mode==="guided" && (chapter.kind==="hero" || (chapter.id==="trend" && density==="Prices")) &&
            <HomePoints map={map} homes={offered} pick={h=>{enterFree();openHome(h)}}/>}
          <Labels map={map} labels={chapter.labels} visible={!story3d && chapter.kind === "story" && settled && snapshot.mode==="guided"} onPick={chapter.id!=="homes"&&exploreAvailable ? lookAt : undefined} />

          <div className={`hero ${chapter.kind === "hero" && snapshot.mode === "guided" ? "show" : ""}`}>
            {/* The city deep-dive header. A town picked on a card ("Fly in →") or in the bottom
                TownSelector lands here; the story below is the rest of the dive. */}
            <CityBackLink onBack={() => pick("")} />
            <h1><em>{data.name}</em></h1>
            <AddressSearch onPick={openAddressCandidate} />
            <p className="area-caption">Dashed line · approximate sales area, not city limits</p>
            <div className="listing-status-key" aria-label="Listing marker key">
              <span className="is-sale"><i aria-hidden="true" />Yellow · for sale now</span>
              <span className="is-sold"><i aria-hidden="true" />Orange · sold</span>
            </div>
            <p className="hero-body">{data.tagline}</p>
            {/* Sub-region, median price and closed sales as labelled figures (the old hero-sub
                sentence, kept as the same three facts), then the evidence scorecard, the drive
                times the discovery index carries, and the way into the Homes chapter. */}
            <CityProfile
              data={data}
              entry={discoveryEntry}
              onBrowseHomes={() => goToChapter(Math.max(0, chapters.findIndex((c) => c.id === "homes")))}
            />
            <div className="sources-strip">
              <span>Built from</span> {city.credits}
            </div>
          </div>

          <div className={`story ${chapter.id==="trend"?"price-story":""} ${chapter.kind === "story" && settled && snapshot.mode === "guided" ? "show" : ""}`}>
            <div className="story-left">
              <Headline text={chapter.headline} accent={chapter.accent} className="story-headline" />
              <AreaLayers map={map} data={data} hero={chapter.id==="hero"&&snapshot.mode==="guided"} trend={chapter.id==="trend"&&snapshot.mode==="guided"} mode={density} setMode={setDensity}/>
              {chapter.id!=="trend" && legend.length > 0 && (
                <div className="legend">
                  {legend.map((item) => (
                    <span key={item.label} className="legend-item">
                      <Swatch spec={item.swatch} />
                      {item.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {chapter.kind === "story" && <DataPanel data={data} headline={chapter.headline} question={chapter.question} stats={chapter.stats} chapterId={chapter.id} />}
          </div>

          <div className={`closing ${chapter.kind === "closing" && snapshot.mode === "guided" ? "show" : ""}`}>
            <Headline text={chapter.headline} accent={chapter.accent} className="closing-headline" />
            <p>{chapter.body}</p>
            <div className="cta-row">
              <a className="cta" href={homesUrl(data.slug)} target="_blank" rel="noreferrer">
                Homes for sale in {data.name} <span aria-hidden="true">→</span>
              </a>
              <button className="cta cta-ghost" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
                Fly over it again
              </button>
            </div>
          </div>


          {/* The chapter rail: a column of named marks against the right edge, each a way to its chapter. */}
          <nav className="progress" aria-label="Chapters">
            {chapters.map((c, i) => (
              <button key={c.id} type="button" className={`progress-seg ${i === position.active ? "is-on" : ""}`} onClick={() => goToChapter(i)} title={chapterName(c)}>
                <span className="progress-name">{chapterName(c)}</span>
                <span className="progress-track">
                  <span className="progress-fill" style={{ ["--p" as string]: i < position.active ? 1 : i === position.active ? position.progress : 0 }} />
                </span>
              </button>
            ))}
          </nav>

          {/* The town selector at the bottom: the only way to another town. It stays with the story
              and the free look so a reader can leave the chosen town only on purpose. */}
          {(snapshot.mode === "guided" || snapshot.mode === "free") && (
            <TownSelector index={index} slug={snapshot.slug} name={data.name} onPick={hop} />
          )}
        </>
      )}

      {/* Map chrome: controls, locator, property panel, comparison, AI. */}
      {map && !overview && (
        <MapControls
          mode={snapshot.mode}
          onZoom={(direction) => {
            // On the story the picture the reader sees is the Google mesh, so the buttons zoom that.
            // The MapLibre camera is hidden behind it and would move nothing visible.
            if (meshZoom.current) {
              meshZoom.current(direction);
              return;
            }
            const pose = camera.read();
            if (pose) camera.apply({ ...pose, zoom: pose.zoom + direction * 0.6 });
          }}
          onResumeTour={state.tour ? leaveFree : null}
          resumeLabel={resumeLabel}
          onFreeExplore={null}
          freeExploreLabel={null}
          onBack={backLabel ? () => (snapshot.mode === "compare" ? dispatch({ type: "compare-close", camera: camera.read() }) : snapshot.mode === "free" ? leaveFree() : closeHome()) : null}
          backLabel={backLabel}
        />
      )}

      {/* The locator answers "where am I?" once the reader has moved the camera themselves. While the
          guided story drives, the hero names the neighborhood and the chapter rail gives the position,
          so the inset would only cover the story's own text. */}
      {map && data && (
        <Locator
          center={camera.read()?.center ?? data.center}
          zoom={camera.read()?.zoom ?? 13}
          bounds={data.bounds}
          areas={index.map((e) => ({ slug: e.slug, name: e.name, center: e.center }))}
          currentSlug={snapshot.slug}
          visible={!selectedHome && snapshot.mode !== "city" && snapshot.mode !== "guided" && (camera.read()?.zoom ?? 0) > 12}
          camera={camera.read()}
          onPick={hop}
        />
      )}

      {saleTip && (
        <div ref={tipNode} className="sale-tip" style={{ left: tipAt.current.x, top: tipAt.current.y }} role="tooltip">
          <Aerial key={saleTip.lon+","+saleTip.lat} lat={saleTip.lat} lon={saleTip.lon}/>
          <div className={`sale-tip-status ${saleTip.status === "sold" ? "is-sold" : "is-sale"}`}>{saleTip.status === "sold" ? "Sold" : "For sale"} · {saleTip.when}</div>
          <div className="sale-tip-price">{money(saleTip.price)}</div>
          {saleTip.address && <div className="sale-tip-address">{saleTip.address}</div>}
          <div className="sale-tip-meta">
            {saleTip.beds > 0 ? `${saleTip.beds} bd · ` : ""}
            {saleTip.baths != null && saleTip.baths > 0 ? `${saleTip.baths} ba · ` : ""}
            {saleTip.sqft > 0 ? `${saleTip.sqft.toLocaleString()} sqft · ` : ""}
            {saleTip.kind === 0 ? "house" : saleTip.kind === 1 ? "condo" : "home"}
          </div>
          <div className="sale-tip-hint">Click to open this home</div>
        </div>
      )}

      {map && <PropertyParcel map={map} home={selectedHome} />}
      {map && !story3d && <PropertyPin map={map} home={selectedHome} />}
      {/* The selected route and its endpoint pins are rendered only on the 3D mesh. */}

      {/* Places near this home, their travel times and the way to route to one of them. */}
      {nearbyOpen && selectedHome && (
        <NavigationPanel
          key={`${selectedHome.id}:${nearbyOpen}:${nearbyQuery}`}
          initialCategory={nearbyOpen}
          initialQuery={nearbyQuery || undefined}
          origin={navOrigin}
          localPlaces={localPlaces}
          route={route}
          routeState={routeState}
          fitRoute={()=>{if(route)frameRoute(route)}}
          onRoute={onRoute}
          onClose={() => {
            onRoute(null);
            setNearbyOpen(null);
            setNearbyQuery("");
            if (snapshot.mode === "route") dispatch({ type: "route-close", camera: camera.read() });
          }}
          nearbyUnavailable={data?.pois ? null : "This neighborhood file carries no places yet"}
        />
      )}

      {selectedHome&&view&&<HomeView key={view+selectedHome.id} home={selectedHome} route={route} street={view==="street"} close={()=>setView(null)} switchView={()=>setView(view==="street"?"mesh":"street")} onUnavailable={()=>{setView(null);orbit.start();}}/>}
      {selectedHome && data && !nearbyOpen && (
        <PropertyPanel
          home={selectedHome}
          neighborhood={{ slug: data.slug, name: data.name, active, sales }}
          detail={detail}
          sheet={snapshot.sheet}
          onSheet={(sheet) => dispatch({ type: "set-sheet", sheet })}
          onClose={closeHome}
          previousLabel={previousHome ? `Previous home` : null}
          onPrevious={() => previousHome && openHome(previousHome)}
          onNext={searched ? undefined : () => nextHome && openHome(nextHome)}
          orbiting={orbit.active}
          onOrbit={() => orbit.active ? orbit.stop() : exploreAvailable ? setView("mesh") : orbit.start()}
          onStreetView={() => {orbit.stop();setView("street")}}
          onNearby={onNearby}
          onNearbySearch={onNearbySearch}
          onRoute={onRoute}
          route={route}
          routeState={routeState}
          fitRoute={()=>{if(route)frameRoute(route)}}
          onSelectHome={openHome}
          saved={saved.has(selectedHome.id)}
          onSave={() => toggleSave(selectedHome.id)}
          onShare={onShare}
          fullListingUrl={selectedHome.listingId ? listingUrl(selectedHome.listingId) : null}
        />
      )}

      {/* Adding an area happens on the landing list, which is the only place that can add one. */}
      {comparing && discovery && (
        <Comparison index={discovery} ids={snapshot.comparisonIds} filters={snapshot.filters} onRemove={(slug) => dispatch({ type: "compare-toggle", slug })} onAdd={() => pick("")} onClose={() => dispatch({ type: "compare-close", camera: camera.read() })} onInspect={(slug) => pick(slug)} />
      )}

      {snapshot.comparisonIds.length > 0 && !comparing && discovery && (
        <CompareTray index={discovery} ids={snapshot.comparisonIds} onRemove={(slug) => dispatch({ type: "compare-toggle", slug })} onAdd={() => pick("")} onExpand={() => dispatch({ type: "compare-open" })} onClose={() => dispatch({ type: "compare-close", camera: camera.read() })} onInspect={(slug) => pick(slug)} />
      )}

      {propertyApiAvailable && (
        <AskSnappy
          enabled={propertyApiAvailable}
          slug={snapshot.slug || null}
          selectedListingId={selectedHome?.listingId || null}
          knownSlugs={index.map((e) => e.slug)}
          onCommand={onCommand}
          open={askOpen}
          onOpenChange={setAskOpen}
        />
      )}

      {explore !== "off" && <Explore getCamera={readCamera} closing={explore === "closing"} minWait={DIVE_MS} onExit={exitExplore} sales={sales3d} groundAt={groundAt} />}
      {story3d && <Explore key={`story-${data?.slug ?? "area"}-address-${addressFlight?.id ?? "none"}`} backdrop follow={storyCam} getCamera={readCamera} closing={false} onExit={() => undefined} onUnavailable={onStory3dUnavailable} onFocusSettled={revealAddressJourney} addressEntrance={addressFlight ? { lat: addressFlight.lat, lon: addressFlight.lon } : null} sales={sales3d} groundAt={groundAt} hazards={chapter?.layers.some((id) => HAZARD_KEYS.includes(id as never)) ? hazards : null} priceHeat={chapter?.id === "trend" ? heat : null} labels={chapter?.labels ?? []} routes={chapter?.layers.includes("routes") ? (data?.routes ?? []) : []} navRoute={route} onPickHome={pickHome} focusedSaleId={focusedSale} picksEnabled={chapter?.id !== "hero"} flyRef={flyRef} zoomRef={meshZoom} />}
    </>
  );
}
