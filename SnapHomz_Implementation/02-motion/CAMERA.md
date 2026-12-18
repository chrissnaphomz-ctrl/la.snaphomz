# Camera ownership and navigation

Read src/App.tsx, src/story/useScrollStory.ts, src/story/chapters.ts, src/map/MapScene.tsx and src/explore/Explore.tsx. Preserve the existing MapLibre to Google 3D handoff. The main change is preventing scroll and automatic drift from taking control unexpectedly.

## State

Keep interaction mode separate from renderer and open panels. Use a typed reducer and a camera adapter exposing read, apply, cancel, fitBounds and resize. Keep high-frequency camera updates in refs. Do not rerender the React tree every frame.

- Mode = city | guided | free | focus | orbit | street | route | compare.
- Renderer = maplibre | google3d. Store center [lng, lat], zoom or range, bearing, pitch and renderer-specific camera values. Convert coordinates at adapter boundaries.
- Snapshot = slug, mode, renderer, camera, chapter ID, fractional chapter progress, scroll offset, selected listing and POI IDs, filters, layers, comparison IDs and sheet state.
- Keep a tour checkpoint separate from the back stack. Capture the actual visible pose before transition. Store stable IDs instead of full listing payloads.

## Input contract

| Context | Input | Result |
|---|---|---|
| Guided | Vertical wheel or touch scroll | Advance story through existing chapter interpolation |
| Guided | Intentional desktop drag, explicit Free explore or touch pinch | Freeze story, preserve checkpoint, enter free |
| Free | Wheel or pinch | Zoom at pointer or gesture center, never advance chapter |
| Free | Drag / right drag | Pan / rotate and tilt where supported |
| Focus | Select another home | Update selection, preserve a way back to prior view |
| Orbit | Drag, wheel, Escape or Stop | Cancel orbit immediately and retain control |
| Panel | Scroll inside content | Scroll content only |
| Any | Back or Escape | Close topmost transient view or restore previous meaningful snapshot |
| Free | Resume | Restore tour checkpoint and re-enable story after scroll synchronization |

Use a small movement threshold to distinguish click from drag. Never start a flight on hover. Handle pointercancel, touch cancellation and unmount. In guided mobile mode, reserve one-finger vertical motion for the story. Free explore enables single-finger pan.

## Lifecycle

Only one writer controls the camera. On user input cancel active flights, animation frames, drift and pending callbacks. Use a transition generation ID to ignore stale asynchronous completions. Pause story listeners while restoring scroll. Wait for map and data readiness before applying a snapshot. If Google fails, restore MapLibre and the same selection. Never leave a blank canvas.

Use browser history entries for meaningful navigation, not every wheel event. Reconcile existing hash routing and popstate without duplicate entries or resetting scroll on restoration. Replacing state during Back must not push a new entry. Keep private destinations out of URLs.

Start with 1.5 seconds for a city flight, 0.8 seconds for chapter changes, 0.9 seconds for focus and 0.5 seconds for return. Tune by distance. Use shortest-angle rotation and panel-aware padding. Reduced motion should skip flights, drift and automatic orbit. Clean up listeners and timers on every exit.
