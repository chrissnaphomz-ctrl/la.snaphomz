# Repository organization

Use feature folders so another engineer can follow a user action from UI to data. Suggested paths are adaptable to the actual source. Avoid creating empty modules.

| Folder | Responsibility |
|---|---|
| src/interaction/ | reducer, gesture policy, checkpoints, history and selectors |
| src/map/ | existing MapScene and style, camera adapters, layers and locator |
| src/story/ | existing narrative, scroll progress and chapter definitions |
| src/explore/ | existing Google 3D handoff, parcel geometry and fallback |
| src/discovery/ | preferences, search, neighborhood cards and ranking |
| src/property/ | panel, gallery, marker selection, orbit and nearby actions |
| src/navigation/ | place search, route matrix, route overlay and transport mode |
| src/panorama/ | Street View and recovery |
| src/comparison/ | comparison tray, normalized metrics and saved areas |
| src/intelligence/ | command schema, validation, dispatcher and Ask Snappy UI |
| server/ | optional protected API routes, provider adapters, validation and configuration |
| scripts/ | discovery index builder and optional offline summaries |
| tests/ | reducer, ranking, provider contract and browser journeys |

App.tsx should coordinate features. Keep existing Overview.tsx, city.ts, types.ts and links.ts as integration points. Avoid a giant replacement App component. Keep feature styles scoped. Do not copy a second Google loader or duplicate map instances unnecessarily.

Use referances/MCP_UI-main/src/ as a reference. Inspect App.tsx, components/ListingPanel.tsx, map/Google3D.tsx, navigation/service.ts and panorama/StreetView.tsx. Adapt to LA types and lifecycle. Do not import the reference app wholesale, its unrelated services, databases, credentials or marketing project.

Keep npm run build and the current static deployment viable. If backend work is needed, document its separate start command, local proxy and environment example. Never put provider secrets in VITE variables. Restrict browser map keys to permitted origins and APIs. Validate provider responses and handle missing, partial, stale and failed data independently.
