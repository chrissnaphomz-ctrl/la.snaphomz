# SnapHomz LA
Use Node 22.12 or newer. Run npm ci, then npm run dev -- --port 8001. If your existing project has a private .env keep it locally. This source archive excludes credentials, node_modules, Git history, temporary recordings and generated builds. The patch updates the preceding SnapHomz-Prices.zip and is unnecessary with this archive.

## Property imagery
Open North Hollywood. The Start map shows up to seven satellite thumbnails (three on narrow screens) and clickable sale points. The previews use existing aerial tiles, not MLS facade photos. Prices opens with a tilted sales-dollar heatmap. Use the Sales volume selector under the headline to switch to median price or population. Select a home for Street View and 3D. The Google browser key must be present when Vite starts or builds. Restart after changing .env. Without it, use the Google panorama embed or external directions to Google Maps and Google Earth, or the satellite orbit. Imagery coverage varies. This archive contains no credentials.

## Demo
Open Torrance. The dashed outline is a convex hull of sales, not a municipal or parcel boundary. Homes displays closed sales and, when supplied, active listings. Hover to inspect an aerial location, click to select. Prices has 500 m median cells, a sales dollar heat layer and population per km² of land from 2020 Census block groups intersecting the view bounds. Blank cells have no data. The footprint and price cells use cached sales. Satellite, aerial tiles and population require network access.

## Travel
Open a property, then choose a category. Travel times and map geometry use the existing route server or Google Maps JavaScript Routes library. Use VITE_GOOGLE_MAPS_KEY with a restricted browser key, or set VITE_PROPERTY_API to the running server and configure GOOGLE_MAPS_API_KEY there per server/README.md. Keep server keys out of the client. Requests can incur provider charges. On localhost, if Google cannot return a road path, selecting a destination sends both coordinates to routing.openstreetmap.de for driving, walking or cycling. This public demo logs requests. Set VITE_OSRM_BASE= in .env to disable it. Deployed builds default to Google only. For production fallback configure VITE_OSRM_BASE with your own compatible service hosting /routed-car, /routed-bike and /routed-foot. Transit requires Google. Missing routes show no connector. Direct distances in the list are for proximity only. The commute field and Google Maps links open external directions with the home coordinate and destination. Schools are by proximity, not assignment.

## Verification
Run npm test with VITE_PROPERTY_API unset and npm run build. Live routing, imagery, Census connectivity and browser interaction require a separate visual check.

## Map checks
Open North Hollywood. Drag during arrival and again over the headline. Check that the overview stays where released. Use Recenter to return to the current chapter. Drag in Prices and check the selected layer stays visible. Select a home and a nearby destination. Pan while directions load. Use Fit route to frame both endpoints. Switch modes quickly and verify only the last selection is shown. Disable providers and verify no straight line appears.

## Rendering
Restart Vite after updating. Local development now compresses neighborhood JSON when the browser accepts gzip. Enable gzip or Brotli on the production host for equivalent compression. For a performance check on the production build, run npm run perf with Playwright Chromium installed. The city overview skips elevation. Neighborhood terrain uses elevation tiles up to zoom 12 and the same satellite imagery as before. Google 3D loads when opened. Test panning, switching homes, Prices, Risks and the layer controls after switching neighborhoods.
