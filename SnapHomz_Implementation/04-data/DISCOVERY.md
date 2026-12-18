# Neighborhood discovery and comparison

Generate cities/la/data/discovery-index.json from existing neighborhood files without requiring the original CMA databases. Retain index.json compatibility. Validate unique slugs and report coverage for all supplied areas. Load full JSON only for selected areas or comparisons.

Include source dates, market period, sample counts, type-specific medians, active coverage, named amenity counts, available commute destinations and hazard coverage. Preserve nulls. An absent active field means unknown, never zero. Keep historical sales separate from current inventory.

Implement deterministic ranking. Apply verified hard constraints first, keep unknown cases visibly separate, then rank by explicit preferences. For a condo search use condo evidence where available. Never exclude a neighborhood solely because its overall median exceeds the budget. Explain the evidence, missing fields and trade-offs for every match. Avoid demographic proxies or assumptions about the buyer. Do not rank on school demographics.

Use existing POIs and polygons before requesting new data. Distinguish geographic proximity from walking time. Use documented neighborhood boundaries if available. A bounding box, school zone and ZIP polygon are not interchangeable with a neighborhood. If only bounds exist, use them for camera fitting and mark coverage as approximate.

Allow two or three areas in the comparison tray. Compare identical periods and home types, inventory, commute origins, amenities and exposure. Explain incompatible metrics. Preserve the original view on close. Store non-sensitive preferences and saved IDs locally with a versioned schema. Provide a clear reset. Share only non-sensitive state.

Test a $1.5M coastal condo search, no matches, missing active data, changed budget and restored comparison. Verify that unknown data never becomes a confident claim.
