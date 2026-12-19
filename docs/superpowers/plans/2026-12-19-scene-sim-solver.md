# Scene, Simulation and Solver Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the existing data model into a working browser app: an editable 3D scene, a Rapier simulation that says whether the bell rings, real-run recording on elements, calibration, and a search solver.

**Architecture:** Pure TypeScript modules with no browser dependency (editor rules, simulation, solver) sit under the existing `web/src/model/`; they are unit-tested in Node with Vitest. The three.js view and the app shell are thin layers on top. Calibration and solving run in a Web Worker that calls the same `simulate()` used everywhere else. All modules meet at one shared contracts file, written first, so the four main tracks can be built in parallel.

**Tech Stack:** TypeScript, Vite, Vitest, Zod 4 (already in place), three.js 0.187 with `OrbitControls`, `@dimforge/rapier3d-compat` 0.21. Node 22 (`web/.nvmrc`).

**Spec:** `spec.md` (repo root). Data model already built: `web/src/model/{schema,geometry,defaults,serialize}.ts`.

## Global Constraints

- Units SI throughout; Z up; ground z = 0; yaw counter-clockwise from +X (spec §4.1). The view converts to three.js Y-up in exactly one place (`view/frame.ts`).
- Physics: Rapier, fixed timestep 1/240 s, continuous collision detection on the ball, gravity −9.81 m/s² (spec §3).
- Pinned during a run (fixed bodies): boxes, ramp, stick, seesaw pivot, bell. Moving: ball, each domino, seesaw plank on a revolute joint (spec §2.1).
- Bell struck = contact with approach speed ≥ the bell's `minStrikeSpeed` (default 0.3 m/s); 10 s without a strike = fail (spec §2.2).
- Illegal edit codes and rules exactly as spec §4.3; a rejected edit leaves state unchanged.
- One drag = one activity entry; one applied proposal = one entry; a new entry after undo discards redo (spec §4.4).
- Frozen elements and any group containing one cannot move, by person or solver (spec §4.5).
- Solver: 8 rollouts per candidate with ±2 mm / ±1° placement jitter; budget ~30 s; changes rounded to 1 mm and 0.5° (spec §7). Calibration budget ~30 s (spec §6).
- No server. State in `localStorage` key `rgsim.state.v1`; JSON export/import (spec §10).
- Every module outside `web/src/view` and `web/src/app` must run in Node (no DOM, no `window`), so it can be tested and run in a worker.

## Review Focus

1. **Dropping an element onto another non-box element** (e.g. dragging the stick onto the seesaw): expected `OVERLAP`, element snaps back, nothing recorded. → test in Task 2.
2. **Moving a box that carries a frozen ramp**: expected `FROZEN` naming both IDs; same for the solver, which must never propose moving that box. → tests in Task 2 and Task 5.
3. **A ball that leaves the build area or stops dead** (e.g. ramp turned to face a wall): simulation must end at the time limit or on `left_bounds`, return `success: false`, `reached: "ramp"`, and never hang. → test in Task 3.
4. **Corrupt or old saved state in localStorage**: app starts from the default setup and shows the load issues in the status line instead of a blank page. → test in Task 7.
5. **Solver finds nothing better than the current layout**: returns a proposal with `changes: []` and equal before/after rates; the UI says "no improvement found" and offers nothing to apply. → test in Task 5.

---

## Work breakdown and parallel tracks

```
Task 1  contracts + Rapier bootstrap          (lead, ~10 min)  ── blocks everything
   │
   ├── Track A: Task 2  editor rules + history         ┐
   ├── Track B: Task 3  simulation (Rapier)            │  run in parallel,
   ├── Track C: Task 4  3D view                        │  disjoint folders
   │                                                   ┘
   ├── Track D: Task 5  solver + calibration   (starts when Task 2 is done;
   │                                            uses a fake simulate until Task 3 lands)
   │
   └── Task 6  real-run recording tools (view)  (starts when Task 4 is done)

Task 7  app shell + worker + wiring  (needs 2, 3, 4, 5, 6)
Task 8  make the default setup ring the bell in simulation; full check; build
```

Parallel tracks write to separate folders (`editor/`, `physics/`, `view/`, `solver/`), so they share no files. Only Task 1 and Task 7 touch shared files. Agents do not commit; the lead commits after each phase.

---

### Task 1: Shared contracts and Rapier bootstrap

**Files:**
- Create: `web/src/contracts.ts`
- Create: `web/src/physics/rapier.ts`
- Create: `web/vitest.config.ts`
- Test: `web/src/physics/rapier.test.ts`

**Interfaces — Produces** (`web/src/contracts.ts`; types only):

```ts
import type { Effect, Physics, Placement, Proposal, Snapshot } from "./model/schema";

// ---- Editor (Task 2) ----
export type EditOp =
  | { op: "move"; elementId: string; x: number; y: number; yaw: number } // world footprint centre + world yaw
  | { op: "set_params"; elementId: string; params: Record<string, unknown> }
  | { op: "freeze" | "unfreeze"; elementIds: string[] }
  | { op: "set_chain"; chain: string[] }
  | { op: "apply_proposal"; proposal: Proposal }
  | { op: "apply_physics"; physics: Physics; label: string };
export type ViolationCode = "OVERLAP" | "OUT_OF_BOUNDS" | "NO_VALID_SUPPORT" | "FROZEN" | "PARAM_OUT_OF_RANGE" | "BAD_REFERENCE";
export interface Violation { code: ViolationCode; message: string; elementIds: string[] }
export type EditResult =
  | { ok: true; snapshot: Snapshot; effects: Effect[]; label: string }
  | { ok: false; violations: Violation[] };

// ---- Simulation (Task 3) ----
export type Vec3 = [number, number, number];
export interface SimOptions {
  duration?: number;          // s, default 10
  recordHz?: number;          // default 60; 0 = record no frames (solver rollouts)
  jitter?: { position: number; yaw: number; seed: number } | null; // per-element placement noise, 1 sigma
}
export interface Frames {
  rateHz: number;
  bodies: string[];           // element id, "dominoes#k", or "seesaw#plank"
  count: number;              // number of frames
  data: Float32Array;         // frame-major; per body: x y z qx qy qz qw (world, Z up)
}
export type SimEventType = "released" | "activated" | "bell_touched" | "bell_struck" | "left_bounds" | "time_limit";
export interface SimEvent { t: number; type: SimEventType; elementId: string; by?: string; speed?: number }
/** First contact of each mover with each element, in the element's frame (as real-run observations are). */
export interface ContactRecord {
  elementId: string;
  mover: string;              // "ball" element id, or the domino row id
  t: number;
  point: Vec3;                // element frame
  angleIn: number;            // rad, element frame, direction of travel just before contact
  angleOut: number | null;    // rad, element frame, direction of travel 50 ms after contact
  speed: number;              // m/s approach speed along the contact normal
}
export interface SimResult {
  success: boolean;
  reached: string;            // last chain element activated, contiguous from chain[0]
  events: SimEvent[];
  contacts: ContactRecord[];
  ballTrack: [number, number][]; // world xy, 60 Hz, always recorded
  dominoesFallen: number;
  frames: Frames | null;
}
export type Simulate = (snapshot: Snapshot, opts?: SimOptions) => SimResult;

// ---- Solver (Task 5) ----
export interface Progress { fraction: number; message: string; best?: number }
```

`web/src/physics/rapier.ts`: `export async function initPhysics(): Promise<typeof import("@dimforge/rapier3d-compat")>` — calls `RAPIER.init()` once and caches the module.

- [ ] **Step 1:** Write `rapier.test.ts`: `initPhysics()` resolves; a 1 cm sphere dropped from z = 0.5 onto a fixed cuboid ground comes to rest at z ≈ 0.01 (±1 mm) after 2 s of 1/240 s steps (gravity along −Z).
- [ ] **Step 2:** Run `npx vitest run src/physics/rapier.test.ts` → fails (module missing).
- [ ] **Step 3:** Write `contracts.ts` as above, `rapier.ts`, and `vitest.config.ts` (`environment: "node"`).
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` → all pass.
- [ ] **Step 5:** Commit `feat(web): shared contracts and Rapier bootstrap`.

---

### Task 2 (Track A): Editor rules and activity history

**Files:**
- Create: `web/src/editor/legality.ts`, `web/src/editor/edit.ts`, `web/src/editor/history.ts`
- Test: `web/src/editor/editor.test.ts`

**Interfaces:**
- Consumes: `model/*`, `EditOp`, `EditResult`, `Violation` from `contracts.ts`.
- Produces:
  - `checkLegality(scene: Scene): Violation[]` — all violations in a scene.
  - `applyEdit(snapshot: Snapshot, op: EditOp): EditResult` — pure; also the dry run used while dragging.
  - `findSupport(scene: Scene, elementId: string, x: number, y: number, yaw: number): { restsOn: string; placement: Placement } | Violation` — the drop rule.
  - `commit(state: AppState, op: EditOp, opts: { now: Date; source: "user" | "solver" | "calibration" }): { ok: true; state: AppState } | { ok: false; violations: Violation[] }`
  - `undo(state: AppState): AppState`, `redo(state: AppState): AppState`, `jumpTo(state: AppState, seq: number): AppState`, `current(state: AppState): Snapshot`, `canUndo(state)`, `canRedo(state)`.

Rules (spec §4.2–4.5), decided here:
- Overlap: two elements overlap when their footprints (oriented rectangles, separating-axis test) intersect with more than 0.5 mm penetration **and** their vertical extents `[z, z + height]` overlap by more than 0.5 mm. An element and its own support never overlap. The ball is ignored (it moves with the ramp).
- Drop rule: candidate surfaces are the tops of boxes not in the moved group whose footprint contains the moved element's footprint centre; pick the highest; else ground. Centre not over any box but footprint touching a box top higher than the ground → still lands on the ground only if no overlap results; otherwise `OVERLAP`.
- `move` on the ball → `BAD_REFERENCE` ("the ball moves with its ramp"). `move` stores the result relative to the new support; dependents keep their relative placement (they are carried). Dependents left without their centre over the moved box (only possible via `set_params` shrinking a box) are re-dropped.
- Labels: `"Moved stick 2.0 cm"`, `"Rotated stick 15°"`, `"Moved and rotated stick"`, `"Froze ramp"`, `"Applied solver proposal (3 changes)"`, `"Applied calibration"`. Activity kinds: `move`/`rotate` by what changed.

- [ ] **Step 1: Write failing tests** in `editor.test.ts` (all against `DEFAULT_SCENE`):
  - `move box_a by +5 cm in x carries ramp and ball`: ok; `effects` = moved box_a, carried ramp, carried ball; ramp world x = 0.20.
  - `dragging the ramp off box_a drops it to the ground`: move ramp to world (0.15, 0.30, 0) → `restsOn: "ground"`, effect `moved` for ramp.
  - `dragging the stick onto the seesaw is OVERLAP and changes nothing` (Review Focus 1): move stick to the seesaw's world xy → `ok: false`, code `OVERLAP`, `elementIds` contains `stick` and `seesaw`.
  - `moving outside the build area is OUT_OF_BOUNDS`.
  - `a box carrying a frozen ramp cannot move` (Review Focus 2): freeze ramp, move box_a → `FROZEN`, `elementIds` = `["box_a","ramp"]`.
  - `frozen element cannot be moved directly`, `moving the ball is BAD_REFERENCE`.
  - `set_params with slope 1.5 is PARAM_OUT_OF_RANGE`.
  - `apply_proposal applies all changes as one edit`; a proposal that moves a frozen element is rejected whole.
  - History: `commit then undo restores the previous snapshot`; `redo after undo returns`; `a new commit after undo discards redo` (entries length check); `seq stays 0..n-1`; `commit of an illegal edit returns violations and the same state object`.
- [ ] **Step 2:** `npx vitest run src/editor` → fails.
- [ ] **Step 3:** Implement `legality.ts`, `edit.ts`, `history.ts` with the signatures above.
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` → pass.
- [ ] **Step 5:** (lead commits after the parallel phase) `feat(web): editor rules, drop-to-support and undo/redo`.

---

### Task 3 (Track B): Simulation with Rapier

**Files:**
- Create: `web/src/physics/build.ts` (scene → Rapier bodies), `web/src/physics/simulate.ts`, `web/src/physics/rng.ts`
- Test: `web/src/physics/simulate.test.ts`

**Interfaces:**
- Consumes: `initPhysics` (Task 1), `model/geometry` (`worldPoses`, `footprint`, `dominoLocalX`, `ballStartPose`, `worldToElement`), contracts types.
- Produces: `createSimulator(): Promise<Simulate>` (awaits `initPhysics`, returns a synchronous `simulate`); `mulberry32(seed: number): () => number` in `rng.ts`.

Decided here:
- Geometry per element (spec §2.1): ramp = fixed convex hull of the wedge plus two wall cuboids along the sloped face; box = fixed cuboid; stick = fixed cuboid lying flat; bell = fixed cylinder; seesaw = fixed pivot block + dynamic plank cuboid on a revolute joint about the plank's local y axis at `pivotHeight`, starting tilted so `restEnd` touches the ground, with `seesawHingeDamping` as joint motor damping (target velocity 0); dominoes = dynamic cuboids, mass `mass`, standing on the support. Ground = fixed cuboid top at z = 0, larger than the build area by 0.5 m.
- Ball: dynamic sphere, steel density, CCD on, `angularDamping = ballAngularDamping`, released at rest at `ballStartPose`.
- Friction/restitution from `Physics`: ball–ramp friction on ramp colliders; `ballStickRestitution` on the stick collider (restitution combine rule `Max`); `dominoFriction` on domino colliders; other colliders friction 0.5, restitution 0.2.
- Activation: chain element i is activated at its first contact with a dynamic body belonging to chain elements before it (ball counts as belonging before chain[0]; chain[0] is activated at release). `reached` = highest i such that chain[0..i] are all activated.
- Bell: first contact with approach normal speed ≥ `minStrikeSpeed` → `bell_struck`, `success = true`, stop. Slower → `bell_touched`.
- Stop early when: bell struck; ball outside build area by > 0.1 m or below z = −0.05 (`left_bounds`) and no domino or plank is moving (speed < 1 mm/s); or all dynamic bodies at rest for 0.5 s after release + 0.5 s; else `time_limit` at `duration`.
- Jitter: when `opts.jitter`, each unfrozen placed element's world x, y get Gaussian noise (σ = `position`), yaw σ = `yaw`, from `mulberry32(seed)`; frozen elements are not jittered.
- Contacts: use Rapier's contact-force event queue on the ball and domino colliders; record first contact per (element, mover) with the point converted by `worldToElement`.

- [ ] **Step 1: Write failing tests** (each creates one simulator in `beforeAll`):
  - `ball rolls down a free-standing ramp with acceleration near (5/7)·g·sin(slope)`: ramp alone on the ground, measure speed at the low end vs √(10/7·g·h) within 10% (rolling with Rapier friction; documents the engine's accuracy).
  - `same snapshot and seed give identical results` (deep-equal `SimResult` minus `frames`).
  - `ball turned away from everything ends with success false and reached "ramp" within the time limit` (Review Focus 3): rotate box_a by 180° in the snapshot; result has `success: false`, `reached: "ramp"`, last event `left_bounds` or `time_limit`; test finishes < 5 s.
  - `a ball dropped straight onto the bell at 1 m/s strikes it; at 0.1 m/s it only touches` (place ball over bell via a hand-built scene with release on a ramp aimed at the bell, or a direct body set-up through an exported `simulateScene` test hook).
  - `a domino row topples fully when the first domino is pushed` (row alone, ball released into it): `dominoesFallen === count`.
  - `contacts are reported in the element's frame`: ball rolling into the stick → a ContactRecord for `stick` with |point.y| ≤ stick thickness/2 + ball radius.
  - `frames have one row per body per frame` (`data.length === count * bodies.length * 7`).
- [ ] **Step 2:** `npx vitest run src/physics` → fails.
- [ ] **Step 3:** Implement `build.ts`, `simulate.ts`, `rng.ts`.
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` → pass. Record the measured rolling error in a comment at the top of `simulate.ts`.
- [ ] **Step 5:** (lead commits) `feat(web): Rapier simulation with bell strike, activation and contacts`.

---

### Task 4 (Track C): 3D view

**Files:**
- Create: `web/src/view/frame.ts` (Z-up ↔ three.js Y-up), `web/src/view/meshes.ts`, `web/src/view/stage.ts`, `web/src/view/replay.ts`, `web/src/view/drag.ts`
- Create: `web/index.html`, `web/src/view/dev.ts` (temporary page that shows the default scene; replaced in Task 7)
- Test: `web/src/view/frame.test.ts`, `web/src/view/meshes.test.ts`

**Interfaces:**
- Consumes: `model/*`, `Frames`, `Violation`, `EditResult` types.
- Produces:
  - `toThree(p: Vec3): THREE.Vector3`, `fromThree(v: THREE.Vector3): Vec3`, `yawToThree(yaw: number): THREE.Euler` — the only place axes are swapped (scene root is not rotated; conversion is explicit).
  - `buildElementMeshes(snapshot: Snapshot): Map<string, THREE.Object3D>` — one group per element (domino row group has a child per domino named `dominoes#k`; seesaw group has child `seesaw#plank`); `userData.elementId` set on every mesh for picking.
  - `class Stage { constructor(canvas: HTMLCanvasElement); setSnapshot(s: Snapshot): void; pick(clientX, clientY): { elementId: string; point: Vec3 } | null; groundPoint(clientX, clientY, z?: number): Vec3 | null; highlight(ids: string[], kind: "selected" | "illegal" | "frozen"): void; overlay: THREE.Group; dispose(): void }` — renderer, perspective camera looking at the build area, `OrbitControls`, ground grid matching `buildArea`, lights, resize handling.
  - `class Replay { constructor(stage: Stage); load(frames: Frames): void; play(): void; stop(): void; seek(t: number): void; readonly playing: boolean }`.
  - `attachDrag(stage: Stage, opts: { tryMove(elementId: string, x: number, y: number, yaw: number): EditResult; commitMove(...same): void; isFrozen(id: string): boolean }): () => void` — drag on the ground plane; `R` / `Shift+R` rotate selected by ±15°; during drag calls `tryMove` and tints red with the first violation message in `stage.onStatus`; on release calls `commitMove` or snaps back.

- [ ] **Step 1: Write failing tests:** `frame.test.ts`: world (1, 2, 3) → three (1, 3, −2) and back; yaw π/2 maps to a rotation that turns three's +X to three's −Z. `meshes.test.ts`: `buildElementMeshes(DEFAULT_SNAPSHOT)` has a group for every element id, 6 children named `dominoes#0..5`, and each group's position equals `toThree(worldPose)` (three.js runs headless in Node for object construction; no renderer).
- [ ] **Step 2:** `npx vitest run src/view` → fails.
- [ ] **Step 3:** Implement the files. Visual style: light ground, elements in distinct flat colours by type, frozen elements with a lock badge sprite, overlay group for recordings and simulated tracks.
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` → pass; `npx vite build` succeeds; `npx vite` serves `index.html` showing the default scene (lead checks by opening it).
- [ ] **Step 5:** (lead commits) `feat(web): three.js stage, meshes, replay and drag`.

---

### Task 5 (Track D, after Task 2): Solver and calibration

**Files:**
- Create: `web/src/solver/score.ts`, `web/src/solver/calibrate.ts`, `web/src/solver/search.ts`, `web/src/solver/instructions.ts`
- Test: `web/src/solver/solver.test.ts`

**Interfaces:**
- Consumes: `Simulate`, `SimResult`, `Progress` (contracts), `applyEdit` (Task 2), `model/*`.
- Produces:
  - `trialMismatch(sim: SimResult, trial: Trial, chain: string[]): number` — 0 = identical. Terms: chain position difference × 10; per observation, matched against the sim `ContactRecord` for the same (element, mover): hit → distance / uncertainty; direction → angle difference (wrapped) / uncertainty; path → mean distance from recorded points to `ballTrack` (in the element's frame) / uncertainty; missing sim contact → 5.
  - `calibrate(runs: RealRun[], start: Physics, opts: { simulate: Simulate; budgetMs?: number; onProgress?: (p: Progress) => void }): Calibration` — coordinate search over the 5 `PHYSICS_RANGES` parameters, 5 values per parameter per pass (current ± 2 steps, step halves each pass), up to 3 passes, each run's own `snapshot.scene`, mean mismatch over all trials.
  - `successRate(snapshot: Snapshot, simulate: Simulate, rollouts: number, seed: number): { rate: number; nearMiss: number }` — jittered rollouts (σ 2 mm, 1°); `nearMiss` = mean over failed rollouts of (chain length − 1 − index of `reached`).
  - `solve(snapshot: Snapshot, opts: { simulate: Simulate; basedOnSeq: number; rollouts?: number /*8*/; budgetMs?: number /*30000*/; seed?: number; onProgress?: (p: Progress) => void }): Proposal` — hill climbing: pick a random unfrozen, movable element (never the ball, never a group with a frozen member — use `applyEdit` to test legality), nudge x/y by ±step (start 2 cm) or yaw by ±step (start 5°), keep if score (rate, then −nearMiss) does not drop; halve steps after 20 rejected tries; prefer the fewest moved elements on ties. Round results to 1 mm / 0.5°. If no improvement: `changes: []`, before = after.
  - `benchInstruction(el: Element, from: WorldPose, to: WorldPose): string` — e.g. `"Move the stick 8 mm toward +x and 3 mm toward −y, rotate it 3° clockwise"`; clockwise = negative yaw seen from above.

- [ ] **Step 1: Write failing tests** using a **fake simulate** (`(snap) => SimResult` that succeeds when the stick's world x is within 1 cm of 0.47) so this track does not wait for Task 3:
  - `solve moves the stick toward the sweet spot and reports a higher rate`.
  - `solve never moves frozen elements or groups containing them` (Review Focus 2): freeze ramp; fake succeeds only if box_a moves → result has no change to box_a or ramp.
  - `solve with nothing to gain returns no changes` (Review Focus 5): fake always succeeds → `changes: []`, `successBefore === successAfter === 1`.
  - `every proposed layout is legal` (`applyEdit(snapshot, {op:"apply_proposal", proposal}).ok`).
  - `calibrate recovers ballStickRestitution from a synthetic run` (fake sim whose `angleOut` at the stick depends linearly on restitution; target 0.6 from start 0.4 → within 0.05).
  - `trialMismatch is 0 for identical observations and grows with hit distance`.
  - `benchInstruction` wording for a pure move, a pure rotation, and both.
- [ ] **Step 2:** `npx vitest run src/solver` → fails.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit` → pass. Once Task 3 is in, add `solve with the real simulator improves or holds the rate on the default scene within the budget` (budgetMs 10000 in test).
- [ ] **Step 5:** (lead commits) `feat(web): search solver and calibration`.

---

### Task 6 (after Task 4): Real-run recording tools

**Files:**
- Create: `web/src/view/recording.ts`
- Test: `web/src/view/recording.test.ts`

**Interfaces:**
- Consumes: `Stage` (Task 4), `RECORDABLE`, `Observation`, `worldPoses`, `worldToElement`, `elementToWorld`.
- Produces:
  - `observationFromHit(scene: Scene, elementId: string, worldPoint: Vec3, mover: string): Observation` (kind `hit`, point in element frame, method `click`).
  - `observationFromArrow(scene, elementId, fromWorld: Vec3, toWorld: Vec3, which: "in" | "out", mover): Observation` (kind `direction`, angle in element frame).
  - `observationFromPath(scene, elementId, worldPoints: Vec3[], mover): Observation` (kind `path`, ≥ 2 points).
  - `drawObservation(stage: Stage, scene: Scene, o: Observation, colour: number): THREE.Object3D` and `drawContact(stage, scene, c: ContactRecord, colour): THREE.Object3D` — real in orange, simulated in blue.
  - `class RecordingTool { constructor(stage: Stage, getScene: () => Scene, onObservation: (o: Observation) => void); setMode(m: "hit" | "angle-in" | "angle-out" | "path" | null, elementId: string | null, mover: string): void; dispose(): void }` — only offers modes in `RECORDABLE[type]`.

- [ ] **Step 1: Write failing tests** for the three pure `observationFrom*` functions: a click at the stick's world centre gives point ≈ [0,0,z]; an arrow along world +x on the stick (yaw −45°) gives angle ≈ +45°; a path is converted point by point and round-trips through `elementToWorld`; a 1-point path throws.
- [ ] **Step 2:** fail → **Step 3:** implement → **Step 4:** `npx vitest run && npx tsc --noEmit` pass.
- [ ] **Step 5:** (lead commits) `feat(web): record real hits, angles and paths on elements`.

---

### Task 7: App shell, worker and wiring

**Files:**
- Create: `web/src/app/store.ts`, `web/src/app/worker.ts`, `web/src/app/workerClient.ts`, `web/src/app/panels.ts`, `web/src/main.ts`, `web/src/styles.css`
- Modify: `web/index.html` (replace the dev page)
- Delete: `web/src/view/dev.ts`
- Test: `web/src/app/store.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `loadFromStorage(storage: Pick<Storage, "getItem">): { state: AppState; issues: ValidationIssue[] }` — falls back to `initialState()` with issues when the stored JSON is missing, corrupt or invalid (Review Focus 4). `saveToStorage(storage, state)`.
  - Worker messages: `{ type: "simulate", snapshot, opts }`, `{ type: "calibrate", runs, physics }`, `{ type: "solve", snapshot, basedOnSeq }` → `{ type: "progress", ... } | { type: "result", ... } | { type: "error", message }`; `workerClient.ts` wraps them as promises with an `onProgress` callback and `cancel()`.
  - Layout as spec §9: canvas, activity panel (click to jump, Undo/Redo buttons, Ctrl+Z / Ctrl+Shift+Z), bottom bar (Simulate, Record real run, Calibrate, Solve, Export JSON, Import JSON), selection bar (x, y, yaw in cm/°, Freeze/Unfreeze), status line.
  - Simulate: runs in the worker, then replays frames and draws simulated contacts.
  - Record real run: trial bar (bell rang checkbox, "got as far as" dropdown from the chain, add trial, save run); clicking an element opens the recording toolbar from Task 6.
  - Calibrate: shows before → after values; Apply commits `apply_physics`. Solve: shows changes with bench instructions and rates; Apply commits `apply_proposal`; "no improvement found" when `changes` is empty (Review Focus 5).

- [ ] **Step 1: Write failing tests** for `loadFromStorage`: missing → initial state, no issues; `"{bad"` → initial state + one issue; valid saved state → same state; newer schemaVersion → initial state + issue.
- [ ] **Step 2:** fail → **Step 3:** implement store, worker, client, panels, main.
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit && npx vite build` → pass. Manual check in the browser: drag box_a (ramp follows), illegal drag snaps back with a message, undo/redo, Simulate replays, record a hit on the stick, Solve shows a proposal.
- [ ] **Step 5:** Commit `feat(web): app shell, worker, panels`.

---

### Task 8: Default setup rings the bell; final checks

**Files:**
- Modify: `web/src/model/defaults.ts` (layout numbers only)
- Test: `web/src/physics/defaultScene.test.ts`

- [ ] **Step 1:** Write `default setup rings the bell in simulation` (no jitter) and `default setup rings the bell in at least 6 of 8 jittered rollouts`.
- [ ] **Step 2:** Run; expect failure on the current guessed layout.
- [ ] **Step 3:** Use `solve()` from a Node script (`web/scripts/tune-default.ts`) to find a layout that passes; copy the numbers into `DEFAULT_SCENE`; keep every model test passing.
- [ ] **Step 4:** `npx vitest run && npx tsc --noEmit && npx vite build` → pass.
- [ ] **Step 5:** Commit `feat(web): tuned default setup that rings the bell`.

---

## Self-review notes

- Spec coverage: §2 elements/chain → Tasks 3, 4; §2.2 bell → Task 3; §3 engine → Tasks 1, 3; §4.2–4.5 → Task 2; §5 recording → Tasks 6, 7; §5.1 video and §7.1 LLM solver → out of this plan (later phases); §6 → Task 5; §7 → Task 5; §9 screen → Task 7; §10 storage → Task 7; deploy to a static host → `npx vite build` output in `web/dist`, hosting choice left to the owner.
- Names are consistent across tasks: `applyEdit`, `commit`, `Simulate`, `SimResult.contacts`, `ContactRecord`, `trialMismatch`, `solve`, `calibrate`, `Stage`, `Replay`, `RecordingTool`.
