# Listings, nearby places and property movement

Reuse the existing RealEstateAPI V2 integration and SnapHomz redirect logic. Inspect scripts/fetch_active_listings.py, src/links.ts and the user-provided adapter if present. Both attached contracts carry a legacy label. Check their actual /v2 paths and response shapes. Do not assume a live backend exists in the static LA app.

## Listing lifecycle

- Use current cached records where possible. Fetch /v2/MLSSearch only on committed search or explicit refresh when necessary. Validate property type, active status, purchase versus rental, listing_price_max, pagination and geographic filters against 08-reference/mls_search.md. Use verified polygons when available. Deduplicate across boards conservatively.
- Normalize sales and active records separately. Keep listing IDs as strings. Show status, sale or asking price, relevant date and source. Never infer availability from historical sales.
- Fetch /v2/MLSDetail by listing_id only when opening a home that needs additional data. See 08-reference/mls_legacy.md. Reuse permitted photo handling. A slow detail response for home A must not overwrite home B. Cache by ID and cancel stale requests.
- First marker click opens a panel. Keep photos, price, address, basic facts, Save, Share, Fly Around, Street View, Nearby and View full listing available when supported. Explicitly use the existing verified URL resolver. Never construct an unverified destination from an address. Preserve exploration state on return.

## Map tools

- Keep selected pin visible beside the panel. Highlight actual parcel geometry when available. Avoid drawing invented property lines. Recenter on the home without resetting the neighborhood.
- Fly Around is opt-in. Orbit the selected coordinates over roughly 25 seconds, with Stop always visible. Cancel on manual interaction. Check renderer compatibility.
- Street View opens only on request. Handle unavailable imagery and restore the previous pose. Do not imply the closest panorama shows the exact front door.
- Start Nearby with existing POIs. Use the reference searchNearbyPlaces for missing or fresh results when configured. Route from the selected home, not the neighborhood center. Use RouteMatrix for a bounded shortlist and computeRoutes for the selected destination. Extend driving-only code for supported travel modes. Label estimates and timestamps. A radius circle is not a travel-time boundary.
- For risks, expose selectable layers and source dates. Separate neighborhood statistics from mapped point or parcel intersections. Never classify missing coverage as safe. Distinguish nearby schools from confirmed assignment.

No MLS, route or model request on every map movement. Keep providers optional and display useful retry or unavailable states.
