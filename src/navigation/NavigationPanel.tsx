import {Credit} from "./Credit";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { NavigationProps, RouteTarget } from "../features/contracts";
import { searchNearby, searchPlaces, TRAVEL_MODES, routeMatrix, type MatrixEntry, type NearbyPlace, type TravelMode } from "./service";
import "./styles.css";

const CATEGORY_ORDER = ["grocery", "cafe", "restaurant", "park", "beach", "rail", "school"] as const;

const CATEGORY_LABEL: Record<string, string> = {
  grocery: "Groceries",
  cafe: "Cafes",
  restaurant: "Restaurants",
  park: "Parks",
  beach: "Beach",
  rail: "Transit",
  school: "Schools",
  pharmacy: "Pharmacies",
  gym: "Gyms",
  library: "Libraries",
  playground: "Playgrounds",
  dogpark: "Dog parks",
  bar: "Bars",
  market: "Markets",
  hospital: "Hospitals",
  bus: "Bus stops",
};

/** Above this the list stops being a comparison: nobody weighs 275 restaurants by travel time. */
const PER_CATEGORY = 8;
/** Dataset POIs further away than this are not local to the selected property. */
const MAX_LOCAL_DISTANCE_M = 25_000;

type Place = { name: string; lon: number; lat: number; category: string; key: string; distanceM: number };


function labelFor(category: string): string {
  return CATEGORY_LABEL[category] ?? category.charAt(0).toUpperCase() + category.slice(1);
}

/** Distance in metres, for sorting and for the "1.2 km away" line. Mirrors lib/geo's formula. */
function metres(from: { lon: number; lat: number }, to: { lon: number; lat: number }): number {
  const radius = 6_371_000;
  const phi1 = (from.lat * Math.PI) / 180;
  const phi2 = (to.lat * Math.PI) / 180;
  const dPhi = ((to.lat - from.lat) * Math.PI) / 180;
  const dLambda = ((to.lon - from.lon) * Math.PI) / 180;
  const h = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

function formatDistance(distance: number): string {
  if (distance < 1000) return `${Math.round(distance / 10) * 10} m`;
  return `${(distance / 1000).toFixed(distance < 10_000 ? 1 : 0)} km`;
}

function formatTime(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

function timeOf(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function NavigationPanel({ initialCategory, initialQuery, origin, localPlaces, route, routeState,fitRoute, onRoute, onClose, nearbyUnavailable }: NavigationProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<TravelMode>(route?.mode ?? "driving");
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [figures, setFigures] = useState<Record<string, MatrixEntry>>({});
  const [matrixState, setMatrixState] = useState<"idle" | "loading" | "done" | "unavailable">("idle");
  const [category, setCategory] = useState<string>(initialCategory ?? "grocery");
  const [fresh, setFresh] = useState<Record<string, NearbyPlace[]>>({});
  const [placesState, setPlacesState] = useState<"idle" | "loading" | "done" | "unavailable">("idle");
  const [placesReason, setPlacesReason] = useState<string | null>(null);
  const [work,setWork]=useState(initialQuery ?? "");
  const [activeQuery, setActiveQuery] = useState<string | null>(initialQuery?.trim() || null);
  const [textPlaces, setTextPlaces] = useState<NearbyPlace[]>([]);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "done" | "unavailable">(initialQuery ? "loading" : "idle");
  const [searchReason, setSearchReason] = useState<string | null>(null);
  const searchVersion = useRef(0);

  const runPlaceSearch = useCallback((raw: string) => {
    const query = raw.replace(/\s+/g, " ").trim();
    if (!query) return;
    const version = ++searchVersion.current;
    setActiveQuery(query);
    setTextPlaces([]);
    setSearchReason(null);
    setSearchState("loading");
    void searchPlaces(query, origin, 12).then((result) => {
      if (version !== searchVersion.current) return;
      if (!result.available) {
        setSearchState("unavailable");
        setSearchReason(result.reason);
        return;
      }
      setTextPlaces(result.places);
      setSearchState("done");
    }).catch(() => {
      if (version === searchVersion.current) {
        setSearchState("unavailable");
        setSearchReason("Destination search could not be loaded.");
      }
    });
  }, [origin]);

  useEffect(() => {
    if (initialQuery?.trim()) runPlaceSearch(initialQuery);
  }, [initialQuery, runPlaceSearch]);

  const places = useMemo<Place[]>(() => {
    const seen = new Set<string>();
    const out: Place[] = [];
    const inputs = [
      ...localPlaces,
      ...(fresh[category] ?? []).map((place) => ({ name: place.name, lon: place.lon, lat: place.lat, category })),
    ];
    for (const place of inputs) {
      // Some points in the neighborhood files carry a coordinate and no name at all. A blank row
      // cannot be identified, compared or routed to, and inventing a label would be making up
      // geography, so those points are simply left out of the list.
      const name = place.name.trim();
      if (!name) continue;
      const key = `${name.slice(0,34)}|${Math.round(place.lat * 1e5)}|${Math.round(place.lon * 1e5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const distanceM = metres(origin, place);
      // A searched MLS home can be anywhere in the country while `localPlaces` belongs to the LA
      // neighborhood currently loaded behind it. Never describe those stale POIs as nearby.
      if (distanceM > MAX_LOCAL_DISTANCE_M) continue;
      out.push({ ...place, name, key, distanceM });
    }
    // A stable tiebreak on the key keeps React keys and reads in the same order every time.
    return out.sort((a, b) => a.distanceM - b.distanceM || a.key.localeCompare(b.key));
  }, [localPlaces, origin, fresh, category]);

  const searchedPlaces = useMemo<Place[]>(() => textPlaces
    .map((place) => ({
      name: place.name.trim(),
      lon: place.lon,
      lat: place.lat,
      category: "search",
      key: `search:${place.id}`,
      distanceM: metres(origin, place),
    }))
    .filter((place) => Boolean(place.name))
    .sort((a, b) => a.distanceM - b.distanceM || a.key.localeCompare(b.key)), [textPlaces, origin]);

  /** Categories that actually have places here, in the app's canonical order. */
  const categories = useMemo(() => {
    const present = new Set<string>(CATEGORY_ORDER);
    for (const place of places) present.add(place.category);
    if(initialCategory)present.add(initialCategory);
    const ordered = CATEGORY_ORDER.filter((id) => present.has(id));
    const rest = [...present].filter((id) => !(CATEGORY_ORDER as readonly string[]).includes(id)).sort();
    return [...ordered, ...rest];
  }, [places,initialCategory]);

  // The category the reader was looking at may not exist in another neighborhood's file.
  useEffect(() => {
    if (categories.length > 0 && !categories.includes(category)) {
      setCategory(categories[0]);
      setFigures({});
    }
  }, [categories, category]);

  // Dataset POIs are useful immediately, but an MLS address can be outside that dataset. Ask
  // Google Places around the actual property for every selected category and merge those results
  // into the distance-sorted list. The service caches repeat requests by origin and category.
  useEffect(() => {
    if (activeQuery) return;
    let cancelled = false;
    setPlacesState("loading");
    setPlacesReason(null);
    void searchNearby({ category, radiusM: 5_000, max: 20 }, origin).then((result) => {
      if (cancelled) return;
      if (!result.available) {
        setPlacesState("unavailable");
        setPlacesReason(result.reason);
        return;
      }
      setFresh((current) => ({ ...current, [category]: result.places }));
      setPlacesState("done");
    }).catch(() => {
      if (!cancelled) {
        setPlacesState("unavailable");
        setPlacesReason("Nearby places could not be loaded.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [category, origin, activeQuery]);

  const visible = useMemo(
    () => (activeQuery ? searchedPlaces : places.filter((place) => place.category === category)).slice(0, PER_CATEGORY),
    [activeQuery, searchedPlaces, places, category],
  );
  useEffect(() => {
    const shown = visible;
    setFigures({});
    if(!shown.length){setMatrixState("done");return;}
    let cancelled = false;
    setMatrixState("loading");
    const targets: RouteTarget[] = shown.map((place) => ({ id: place.key, name: place.name, address: "", lon: place.lon, lat: place.lat }));
    void routeMatrix(origin, targets, mode).then((result) => {
      if (cancelled) return;
      if (!result.available) {
        setMatrixState("unavailable");
        setFigures({});
        return;
      }
      const next: Record<string, MatrixEntry> = {};
      for (const entry of result.entries) next[entry.id] = entry;
      setFigures(next);
      setMatrixState("done");
    }).catch(()=>{if(!cancelled)setMatrixState("unavailable")});
    return () => {
      cancelled = true;
    };
  }, [mode, origin, visible]);

  // Escape closes; focus starts on Close and goes back to where it came from.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.({preventScroll:true});
    };
    // Runs once per mount: the handlers only call the props they were given.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = [...places, ...searchedPlaces].find((place) => place.key === chosenId) ?? null;

  const pick = (place: Place) => {
    setChosenId(place.key);
    onRoute({ id: place.key, name: place.name, address: "", lon: place.lon, lat: place.lat }, mode);
  };

  // The map's route, when it is for a place in this list, names what the reader last chose.
  const shownRoute = chosen && route?.mode===mode ? route : null;
  const directions=(destination:string)=>"https://www.google.com/maps/dir/?"+new URLSearchParams({api:"1",origin:origin.lat+","+origin.lon,destination,travelmode:mode});

  return (
    <div className="nav-scrim" role="presentation">
      <section className="nav" role="region" aria-labelledby={titleId} ref={panel}>
        <header className="nav-head">
          <div>
            <p className="nav-kicker">Getting around</p>
            <h2 id={titleId} className="nav-title">
              From {origin.label || "this home"}
            </h2>
          </div>
          <button ref={closeButton} type="button" className="nav-close" onClick={onClose} aria-label="Close nearby places">
            Close
          </button>
        </header>

        <div className="nav-modes" role="group" aria-label="Travel mode">
          {TRAVEL_MODES.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`nav-mode${mode === option.id ? " is-on" : ""}`}
              aria-pressed={mode === option.id}
              onClick={() => {
                if(mode===option.id)return;
                setMode(option.id);
                if(chosen)onRoute({id:chosen.key,name:chosen.name,address:"",lon:chosen.lon,lat:chosen.lat},option.id);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>

        <form className="commute-form" onSubmit={event=>{
          event.preventDefault();
          const query=work.trim();
          if(!query)return;
          setChosenId(null);setFigures({});onRoute(null,mode);runPlaceSearch(query);
        }}>
          <input value={work} required aria-label="Search destination" onChange={e=>setWork(e.target.value)} placeholder="Search any place or address" />
          <button>Find</button>
        </form>
        {!activeQuery&&category==="school"&&<small>Nearby schools by distance. Attendance boundaries may differ.</small>}
        {chosen && <div className="nav-summary" aria-live="polite">
          <a className="route-link" target="_blank" rel="noreferrer" href={directions(chosen.lat+","+chosen.lon)}>Google Maps ↗</a>
          <p className="nav-summary-name">{chosen.name}</p>
          {shownRoute ? <>
            <p className="nav-summary-time">{shownRoute.minutes!==null && formatTime(shownRoute.minutes)}
              <span className="nav-summary-km">{shownRoute.km!==null && " · "+shownRoute.km+" km"}</span></p>
            <p className="nav-basis is-routed">{shownRoute.provider} · {timeOf(shownRoute.updatedAt)}</p>
            <button onClick={fitRoute}>Fit route</button>
          </> : routeState==="loading" ? <p>Finding a route…</p> :
          <><p>Route unavailable. Open Google Maps for directions.</p><button onClick={()=>pick(chosen)}>Retry</button></>}
        </div>}

        {categories.length === 0 ? (
          <p className="nav-empty">
            This neighborhood file lists no places to walk or drive to{nearbyUnavailable ? ` (${nearbyUnavailable})` : ""}. The map still works;
            the list is empty because the dataset is.
          </p>
        ) : (
          <>
            <nav className="nav-cats" aria-label="What is nearby">
              {categories.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`nav-cat${!activeQuery && id === category ? " is-on" : ""}`}
                  aria-pressed={!activeQuery && id === category}
                  onClick={() => {
                    if(id===category&&!activeQuery)return;
                    setFigures({});
                    setChosenId(null);onRoute(null,mode);setActiveQuery(null);setTextPlaces([]);setCategory(id);
                  }}
                >
                  {labelFor(id)}
                  <span className="nav-cat-count">{places.filter((place) => place.category === id).length}</span>
                </button>
              ))}
            </nav>

            {activeQuery && <p className="nav-search-heading">Results for “{activeQuery}”</p>}
            {activeQuery && searchState === "loading" && <p className="nav-note" role="status">Finding matching destinations and measuring distance from this home…</p>}
            {activeQuery && searchState === "done" && !visible.length && <p>No matching destinations were found. Try a more specific name or address.</p>}
            {activeQuery && searchState === "unavailable" && searchReason && <p className="nav-note">{searchReason}</p>}
            {!activeQuery && placesState === "loading" && <p className="nav-note" role="status">Finding the nearest {labelFor(category).toLowerCase()} from this property…</p>}
            {!activeQuery && !visible.length && placesState !== "loading" && <p>No nearby {labelFor(category).toLowerCase()} were found. Try another category or enter a destination above.</p>}
            {!activeQuery && placesState === "unavailable" && placesReason && <p className="nav-note">{placesReason}</p>}
            <ul className="nav-list">
              {visible.map((place) => {
                const minutes = chosenId===place.key && shownRoute ? shownRoute.minutes : figures[place.key]?.minutes;
                const isChosen = chosenId === place.key;
                return (
                  <li key={place.key}>
                    <button
                      type="button"
                      className={`nav-place${isChosen ? " is-chosen" : ""}`}
                      onClick={() => pick(place)}
                      aria-pressed={isChosen}
                      title={`${place.name} · ${formatDistance(place.distanceM)} direct`}
                    >
                      <span className="nav-place-main">
                        <span className="nav-place-name">{place.name}</span>
                        <span className="nav-place-meta">{formatDistance(place.distanceM)} direct</span>
                      </span>
                      <span className="nav-place-figure">
                        <span className="nav-figure">{minutes!=null?formatTime(minutes):matrixState==="loading"?"…":"Route →"}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {nearbyUnavailable && <p className="nav-note">{nearbyUnavailable}</p>}
            <Credit/>
          </>
        )}
      </section>
    </div>
  );
}
