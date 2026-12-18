"""
Build cities/<city>/data/discovery-index.json from the neighborhood files.

The story pages load one neighborhood at a time (`<slug>.json`, up to a few megabytes). The
discovery surface needs every area at once, so this writes a small digest of each: the market
summary, what is within reach, the commute, the hazards, and — critically — which of those
fields are actually present. A field that the source file does not carry is written as null,
never as zero, so a missing active-listing feed can never be read as "no homes for sale".

Usage:
    python -I scripts/build_discovery_index.py            # every city under cities/
    python -I scripts/build_discovery_index.py la         # one city

The output keeps `index.json` untouched; both are served from /data/.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CITIES = ROOT / "cities"

# The categories the discovery cards and the comparison tray may quote by name.
AMENITY_KEYS = ["grocery", "cafe", "restaurant", "bar", "park", "beach", "playground", "dogpark", "rail", "gym", "pharmacy", "library", "hospital"]


def num(value):
    """A finite number, or None. Booleans are not numbers here."""
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return value if value == value and value not in (float("inf"), float("-inf")) else None
    return None


def summary(market: dict | None) -> dict | None:
    if not isinstance(market, dict):
        return None
    return {
        "count": num(market.get("count")),
        "medianPrice": num(market.get("medianPrice")),
        "p25Price": num(market.get("p25Price")),
        "p75Price": num(market.get("p75Price")),
        "medianPpsf": num(market.get("medianPpsf")),
        "medianSqft": num(market.get("medianSqft")),
        "medianDom": num(market.get("medianDom")),
        "medianSaleToList": num(market.get("medianSaleToList")),
        "shareOverList": num(market.get("shareOverList")),
        "medianYearBuilt": num(market.get("medianYearBuilt")),
    }


def digest(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    market = data.get("market") or {}
    pois = data.get("pois") or {}
    stats = pois.get("stats") or {}
    counts = stats.get("counts") or {}
    hazards = data.get("hazards") or {}
    hazard_stats = hazards.get("stats") or {}
    walk = data.get("walkability") or {}
    census = data.get("census") or {}
    permits = data.get("permits") or {}
    noise = data.get("noise") or {}
    routes = data.get("routes") or []
    schools = [s for s in (data.get("schools") or []) if s.get("public")]
    active = data.get("active")

    # Coverage: which hazard layers carry geometry at all. A missing layer is unknown, not safe.
    hazard_layers = {key: bool(hazards.get(key)) for key in ("flood", "fire", "liquefaction", "landslide", "fault")}

    return {
        "slug": data["slug"],
        "name": data["name"],
        "region": data.get("region"),
        "tagline": data.get("tagline"),
        "center": data.get("center"),
        "bounds": data.get("bounds"),
        "zips": data.get("zips") or [],
        "builtAt": data.get("builtAt"),
        "market": {
            "window": market.get("window"),
            "daysSinceLatest": num(market.get("daysSinceLatest")),
            "all": summary(market.get("all")),
            "houses": summary(market.get("houses")),
            "condos": summary(market.get("condos")),
            "rentals": (
                {
                    "count": num((market.get("rentals") or {}).get("count")),
                    "medianRent": num((market.get("rentals") or {}).get("medianRent")),
                }
                if market.get("rentals")
                else None
            ),
            "trend": (
                {
                    "label": (market.get("trend") or {}).get("label"),
                    "change5y": num((market.get("trend") or {}).get("change5y")),
                    "change10y": num((market.get("trend") or {}).get("change10y")),
                    "latestYear": num((market.get("trend") or {}).get("latestYear")),
                }
                if market.get("trend")
                else None
            ),
            "paymentAtMedian": (
                {
                    "rate": num((market.get("paymentAtMedian") or {}).get("rate")),
                    "down": num((market.get("paymentAtMedian") or {}).get("down")),
                    "monthly": num((market.get("paymentAtMedian") or {}).get("monthly")),
                    "week": (market.get("paymentAtMedian") or {}).get("week"),
                }
                if market.get("paymentAtMedian")
                else None
            ),
        },
        # Closed sales are historical. Active inventory is a different thing and is null when the
        # file has never been refreshed by fetch_active_listings.py.
        "inventory": {
            "closedSales": len(data.get("sales") or []),
            "activeListings": len(active) if isinstance(active, list) else None,
            "activeCoverage": "complete" if isinstance(active, list) else "unknown",
        },
        "amenities": {
            "counts": {key: num(counts.get(key)) for key in AMENITY_KEYS},
            "shareNearGrocery800m": num(stats.get("shareNearGrocery800m")),
            "shareNearPark400m": num(stats.get("shareNearPark400m")),
            "shareNearRail800m": num(stats.get("shareNearRail800m")),
            "shareNearCafe400m": num(stats.get("shareNearCafe400m")),
            "shareNearBeach1600m": num(stats.get("shareNearBeach1600m")),
            "source": pois.get("source"),
        }
        if pois
        else None,
        "commute": [
            {
                "to": route.get("to"),
                "label": route.get("label") or route.get("to"),
                "kind": route.get("kind"),
                "minutes": num(route.get("minutes")),
                "km": num(route.get("km")),
            }
            for route in routes
        ]
        if routes
        else None,
        "hazards": {
            "layers": hazard_layers,
            "stats": {key: num(value) for key, value in hazard_stats.items()},
            "sources": hazards.get("source") or {},
        }
        if hazards
        else None,
        "noise": (
            {
                "medianDb": num((noise.get("stats") or {}).get("medianDb")),
                "shareQuiet": num((noise.get("stats") or {}).get("shareQuiet")),
                "shareLoud": num((noise.get("stats") or {}).get("shareLoud")),
                "source": noise.get("source"),
            }
            if noise
            else None
        ),
        "walkability": (
            {
                "medianAtHomes": num(walk.get("medianAtHomes")),
                "shareWalkable": num(walk.get("shareWalkable")),
                "source": walk.get("source"),
            }
            if walk
            else None
        ),
        "census": (
            {
                "population": num(census.get("population")),
                "medianIncome": num(census.get("medianIncome")),
                "ownerShare": num(census.get("ownerShare")),
                "medianAge": num(census.get("medianAge")),
                "medianHomeValue": num(census.get("medianHomeValue")),
                "medianGrossRent": num(census.get("medianGrossRent")),
                "source": census.get("source"),
            }
            if census
            else None
        ),
        "schools": {"publicCount": len(schools)} if data.get("schools") is not None else None,
        "permits": (
            {"count12m": num(permits.get("count12m")), "adu": num(permits.get("adu")), "source": permits.get("source")}
            if permits
            else None
        ),
        "sources": data.get("sources") or {},
    }


def build(city: str) -> None:
    folder = CITIES / city / "data"
    index_path = folder / "index.json"
    if not index_path.exists():
        raise SystemExit(f"{index_path} is missing; run the neighborhood build first")
    index = json.loads(index_path.read_text(encoding="utf-8"))
    listed = {entry["slug"] for entry in index}
    files = sorted(folder.glob("*.json"))
    # <slug>.hazards.json holds hazard geometry split out of the neighborhood file; it is not a neighborhood.
    files = [f for f in files if f.name not in {"index.json", "discovery-index.json"} and not f.name.endswith(".hazards.json")]

    seen: set[str] = set()
    entries: list[dict] = []
    problems: list[str] = []
    for path in files:
        entry = digest(path)
        slug = entry["slug"]
        if slug in seen:
            problems.append(f"duplicate slug {slug!r} in {path.name}")
            continue
        seen.add(slug)
        if slug not in listed:
            problems.append(f"{slug!r} is not in index.json")
        entries.append(entry)

    missing = sorted(listed - seen)
    for slug in missing:
        problems.append(f"index.json lists {slug!r} but cities/{city}/data/{slug}.json is missing")

    entries.sort(key=lambda e: (e["region"] or "", e["name"] or ""))
    out = {
        "city": city,
        "generatedAt": max((e["builtAt"] or "" for e in entries), default=""),
        "count": len(entries),
        "entries": entries,
    }
    target = folder / "discovery-index.json"
    target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"{target.relative_to(ROOT)}: {len(entries)} areas, {target.stat().st_size / 1024:.0f} KB")
    with_active = sum(1 for e in entries if e["inventory"]["activeListings"] is not None)
    print(f"  active-listing coverage: {with_active}/{len(entries)} areas")
    if problems:
        print("  problems:")
        for problem in problems:
            print(f"    - {problem}")
        raise SystemExit(1)


def main() -> None:
    wanted = sys.argv[1:] or [p.name for p in sorted(CITIES.iterdir()) if p.is_dir()]
    for city in wanted:
        build(city)


if __name__ == "__main__":
    main()
