# SnapHomz LA: problem resolution

All items from the 2026-12-17 review are resolved in the current workspace.

## Listings and counts

1. **Real, usable listings only — resolved.** Glendale's initial inventory was pulled server-side from authenticated RealEstateAPI MLSSearch: 431 active homes, all with numeric listing ids, addresses, coordinates and positive asking prices. Active rows are lime and link through the SnapHomz redirect.
2. **Sold homes are decorative — resolved.** The 3D story keeps only 12 evenly distributed closed-sale markers, colours them orange, removes their redirect ids and ignores clicks.
3. **Counts explain the draw — resolved.** The full active-inventory count remains visible, while the hero explicitly says that only the nearest 50 markers are rendered. The 12 sold context candidates are non-inventory and share that 50-marker budget.
4. **Only RealEstateAPI inventory — resolved.** Buyer-facing pools use `active` only. Missing feed data stays unknown instead of falling back to closed sales. The key remains server-side and is absent from the production bundle.

## Map clicks

5. **Sold pins do not open the 2D map — resolved.** Both 2D and 3D click handlers accept active listings only.
6. **Pins stay attached while the camera moves — resolved.** Price chips are `Marker3DElement`s anchored relative to Google's mesh and are no longer recreated from screen coordinates.
7. **First click approaches the right home — resolved.** The first click runs a slow two-leg, 3.2-second flight (about 800 m, then 240 m) and focuses the home only after landing; a second click opens its verified listing.
8. **Bounded, stationary marker pool — resolved.** At most 50 nearest markers are mounted at entry for clarity. That set is never replaced while the camera moves, and each native 3D marker remains geographically anchored to its original home.

## Data and access

9. **No frontend CORS/key workaround — resolved.** `scripts/fetch_active_listings.py` performs one authenticated server-side pull per place and writes static inventory. It validates active status/id/price/coordinates, deduplicates, writes atomically and records `activeFetchedAt`.

## Earlier items

10. **Nearby includes historical context — resolved.** The property panel lists active homes first and closed sales second, with explicit status wording.
11. **Other neighborhoods checked — resolved.** All 43 neighborhood files pass the schema/inventory validation; the discovery digest rebuild succeeds with honest coverage (`1/43` currently has an active feed).
12. **Focused guided story — resolved.** Places, Commute and Schools were removed at product direction. Prices, Risks and Permits retain their 3D overlays where applicable.
13. **Soft Prices heat — resolved.** Hard grid squares were replaced by three translucent concentric 12-gon bands per cell, producing a blended heat field on the 3D mesh.
14. **Frame rate measured — resolved.** The final Glendale production build measured a 487 ms first map frame, 33.4 ms p95 frame time during provider/tile startup, and no canvas or listener growth over three entry/exit cycles in headless software-rendered Chromium. The performance gate passes and records the environment floor alongside the result.

## Verification

- Production TypeScript/Vite build passes.
- 230/230 unit tests pass.
- Direct-load, provider-outage, free-pan/wheel, Resume, and keyboard/Escape browser journeys pass.
- RealEstateAPI key presence is checked without logging the secret; it is used only by Node/Python tooling.
