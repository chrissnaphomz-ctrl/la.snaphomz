# Acceptance and delivery

Run npm run typecheck and npm run build. Add focused tests using the existing toolchain where possible. Run browser checks at desktop and 390 x 844. Identify emulated versus real-device tests. Use test fixtures for paid services unless live verification is authorized.

| Scenario | Expected result |
|---|---|
| Open #/ and #/venice directly | Both load without a mandatory AI or Google request blocking the application |
| Hover several LA cards | Highlight changes, camera stays still |
| Select Venice then immediately drag | Old flight stops and never snaps back |
| Homes → free pan → wheel | Map zooms and chapter stays fixed |
| Select A then B with delayed A response | Only B details show |
| Property → Street View → Back → close | Property returns first, then prior map pose and layers |
| Orbit → manual drag | Orbit stops and stays stopped |
| Free explore → Resume | Exact chapter and progress restored without scroll jump |
| Browser Back and Forward | No loops, duplicate transitions or lost filters |
| Compare two neighborhoods then close | Prior selection, zoom and filters retained |
| Missing active data or provider outage | Honest unavailable state and usable base map |
| Mobile bottom sheet | Sheet scroll does not move map or chapter |
| Keyboard and reduced motion | Visible focus, labelled controls, Escape and motion-free transitions |
| Repeated entry and exit | No accumulation of listeners, canvases or animation loops |
| Manual search and gestures | Zero LLM calls and no per-frame MLS requests |

Compare saved and restored coordinates, zoom, pitch and bearing within renderer tolerance. Verify same-renderer restoration after zoom and rotation. Record deviations for cross-renderer conversion. Check touch cancellation, narrow screens, map credits, popup overlap and focus restoration.

Deliver a changed-file summary by folder, architecture decisions, exact commands, required versus optional keys, tests with pass/fail/blocked status, outstanding provider dependencies and a short demonstration script. Include screenshots or a recording when tooling permits. Never mark untested behavior as verified.
