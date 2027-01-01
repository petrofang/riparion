# Agent guide

Riparion (formerly Project Canopy; the `canopy.*` storage keys and `window.canopy` keep the old name so saves and tests work): a first-person watershed game in TypeScript, Vite and Three.js. This file loads on every agent call, so keep it short; the README's *Layout* and *Ecology model* sections have more detail.

## Where things live

- `src/main.ts`: entry point (title screen, save store, lazy-loads the world).
- `src/sim/`: headless simulation (`WatershedSim`, seasons, disturbances). No Three.js or DOM imports.
- `src/nature/`: pure game logic: field book data, identification, surveys, tracks, trails, weather model, stands and trees.
- `src/world/`: everything rendered. `SceneManager` (frame loop, picking), `Player`, terrain, water, held tools (`held/`), animals (`fauna/`: `FaunaBrain` behaviour, `models/` meshes), clues (`evidence/`), tracks, trails, trees, understory, weather effects, wonders.
- `src/ui/`: HUD (`HudController`), messages (`Notices`), field book (`book/`), sketches (`logbook/`), paper map (`map/`), pack (`pack/`), saves.
- `src/sky/` and `src/sound/`: sky and astronomy; synthesized audio.
- `src/data/`: researched JSON (species, trees, field marks, economy).
- `art/`: offline procedural texture generator (`generate.mjs`, `encode.py`); writes into `public/`.
- `tests/`: `*.test.ts` Vitest unit tests; `*.mjs` browser tours that drive a real build and save screenshots.

## Commands

- One test file: `npm test -- tests/<name>.test.ts`
- Type-check and build: `npm run build`
- Browser smoke test: `npm run test:e2e` (builds first; fails on any console error)

## How to work here

- Start from the files named in the task. Don't survey the whole tree.
- Keep `src/sim/` and `src/nature/` free of Three.js and DOM imports.
- Tell the player things with `notices.say(text, priority)`, never by adding HUD text directly.
- Verify with the narrowest test, then `npm run build`. Run browser tours only when the change is visual or about input.

## Subagents and cost

- Run at most two workers at once. Prefer one worker doing related tasks in sequence; each new worker pays to reload context.
- Give each worker a narrow brief: the files to change, the outcome, and the test that proves it.
- Workers report in a few lines: result, failing test names with `file:line`, files changed. Never paste full logs, full diffs or screenshots back to the coordinator.
- Reduce screenshots and long logs to a short written finding before they reach an expensive model.
- Use cheaper models for test runs, play-test evidence and mechanical edits; keep the strongest model for design decisions and review.

## Local models (GB10)

- Send read-only lookups, "where/how does X work" traces and test-failure triage to the `gb10-flint-reader` agent, or to a read-only subagent with model `customendpoint/GB10 Flint (local)/flint`. This is free and runs on the local GB10.
- Keep edits, design decisions and reviews on the main model. Local readers only read and search.
- If Flint is unreachable (connection refused, reset or 502), say so and stop. Don't retry the same work on a paid model. The user starts it with `bash ~/gb10-models/gb10-pilot-swap.sh keep-flint` on the GB10. Flint starts at GB10 boot and restarts itself after a crash, and a background Windows task keeps the SSH tunnel open.
- Check the local reader's `file:line` citations before relying on them.
