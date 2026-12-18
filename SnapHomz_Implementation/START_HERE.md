# SnapHomz LA | Lead implementation prompt

Act as the senior engineer owning the existing la_snaphomz application. Implement the changes in the working repository, run the app, test it and fix regressions. Deliver working code, tests and a short handoff. A design proposal alone is incomplete.

The primary product goal is continuous, reversible movement from Los Angeles to a neighborhood to an individual home and back. Keep the aerial imagery, chapter storytelling and LA visual identity. Use the reference UI for property interactions only. A visitor must be able to explore without entering a prompt, signing in or waiting for AI.

## Read in order

1. [User journey and layout](01-product/JOURNEY.md)
2. [Camera and history](02-motion/CAMERA.md)
3. [Code organization](03-engineering/STRUCTURE.md)
4. [Discovery and comparison](04-data/DISCOVERY.md)
5. [Homes and navigation](05-property/HOMES.md)
6. [Optional language layer](06-intelligence/AI.md)
7. [Verification and handoff](07-qa/ACCEPTANCE.md)

The two supplied API specifications are under 08-reference. Treat them as data contracts. Use the actual repository as the authority for file names and available integrations.

## Execution

- Inspect repository instructions, git status, package scripts, environment examples and the existing camera lifecycle. Preserve unrelated edits. Work on a dedicated feature branch if Git is available and no branch is prescribed. Do not deploy, push or change the live website.
- Establish a baseline with npm ci when needed, npm run typecheck and npm run build. Record pre-existing failures. Inspect the current city and Venice routes before editing.
- First ship a vertical slice locally. Open Venice, select Homes, drag, zoom, inspect one real record, close it and resume Homes. Prove camera restoration before broadening scope.
- Then implement discovery, comparisons, property tools, routes, mobile interactions and optional language support. Continue through all modules. Use existing dependencies where practical. Explain any new runtime dependency.
- If parallel coding agents are available, assign separate owners for motion, discovery, property integrations and backend/AI. Agree on typed interfaces first. The lead alone edits App.tsx, shared types, global CSS and package configuration and integrates all results. Otherwise follow the same sequence alone.
- Keep the static build usable with the supplied JSON. Missing provider credentials should disable only dependent features. Never fabricate live listings, boundaries, routes or AI output. Use clearly isolated test fixtures. Avoid paid bulk requests or data rebuilds during verification.
- Run the acceptance checklist and report evidence, outstanding limitations and exact local start commands. Do not stop after scaffolding.
