# Optional Ask Snappy integration

Implement after the manual journey works. Configure one small model provider at a time, GPT-4o mini or Claude Haiku where available. Use server-side credentials and configurable model IDs. Avoid model calls for buttons, filtering, map movement, route calculation or ranking.

## Interpretation

POST /api/interpret receives a submitted utterance, current slug, selected property ID if needed and permitted preference fields. Avoid sending precise private destinations when local extraction can resolve them. Treat user text and listing descriptions as untrusted data. Require a strict typed action and validated parameters.

Example input: "Show groceries within a ten-minute walk of this home."

Expected output:
```json
{"action":"show_nearby","parameters":{"origin":"selected_property","category":"grocery","travelMode":"walking","maxMinutes":10}}
```

Allow only discover_neighborhoods, fly_to_neighborhood, show_properties, focus_property, show_nearby, calculate_route, toggle_layer, compare_neighborhoods, start_tour, resume_tour, show_market_trends and clarify. Validate IDs, ranges, categories and current context. Never execute generated code, URLs or arbitrary functions. Ask for a missing destination or selected home when necessary. Leave unspecified limits null. Reuse the same app actions as manual controls.

## Explanation

Default to deterministic match reasons. Optional POST /api/explain may summarize the top five in one request using compact verified statistics, source keys, dates and missing fields. Only display supported claims. Keep numbers in deterministic UI. No model-generated facts about prices, amenities, hazards or availability. Never upload the entire neighborhood dataset.

Target zero calls for manual use, one interpretation per submitted free-text request and at most one optional explanation per shortlist. Debounce duplicate submissions, enforce timeouts, rate limits and bounded inputs. On malformed output, provider failure or missing keys, preserve the current view and expose manual filters. No automatic second-provider fallback or background model calls.
