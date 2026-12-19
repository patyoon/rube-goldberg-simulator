# Rube Goldberg Simulator — Spec (2-hour browser build)

Status: **draft 2.** Scoped to something that runs entirely in a browser and
can be built in about two hours. Items marked **(call)** are author choices the
owner can veto; they are collected in section 12.

---

## 1. What we are building

One specific Rube Goldberg machine, built from the owner's elements, that we
get working **on the real bench**. The browser app is the tool for that:

1. Shows the machine in 3D at real dimensions and simulates it.
2. Lets the person move elements; illegal moves are refused; every change can
   be undone and redone.
3. After each real run, the person records what happened.
4. The app calibrates its physics to match the real run, the person freezes the
   elements that now work, and the app repositions the rest.
5. Repeat until the real bell rings.

**Success = the bell is struck.** Anything else is a fail.

## 2. The elements and the single setup

Only these elements exist:

| Element | Count | Role |
|---|---|---|
| Steel ball | 1 | Released from the top of the ramp |
| Ramp | 1 | Sloped channel; the ball rolls down it |
| Box | 1–3 | Plain blocks; supports for other elements, and can be moved |
| Domino | a row of 6 **(call)** | Toppled by the ball, each knocks the next |
| Stick | 1 | Bar lying flat that deflects the rolling ball toward the dominoes |
| Seesaw | 1 | The last domino lands on its raised end; the other end swings up |
| Bell | 1 | Sits at the end of the run; struck by the seesaw. Final step |

**The chain** (owner's decision): the scene stores, separately from what rests
on what, the order in which the machine acts — which element sets off which.

- It is a list of element IDs. The first is the element the ball moves from
  (its ramp); the last is the bell.
- Each consecutive pair is a **handoff**: element *i* must set element *i + 1*
  going. Real-run recordings are made on the elements of these handoffs.
- The ramp, stick, dominoes, seesaw and bell each appear exactly once. A box
  appears only if something hits it (for example the ball bounces off it); a
  box that only holds something up is not listed. The ball itself is not
  listed.
- The order between first and last can be changed.

Starting chain: ramp → stick → dominoes → seesaw → bell (the ball rolls off
the ramp, `box_a` only holds the ramp up).

**Starting layout** (illustrative; the solver adjusts it):

```
 top view, metres                              +y
                                                ^
   [box_a]                                      |
   [ramp ]==ball==>  \ stick                    +--> +x
                      \
                       v
                       | | | | | |   dominoes
                                  \
                                [seesaw]--(bell)
```

- The ramp is a wedge propped up by `box_a` (owner's decision), so the ball
  starts higher.
- The bell sits at the end of the run. Its exact place will be decided once the
  3D model of the room exists (owner's decision). Until then it starts just
  past the seesaw's far end and is placed like any other element.

### 2.1 Element shapes and parameters

All dimensions in metres; angles in radians in data, degrees in the UI.

| Element | Shape in simulation | Parameters (default) |
|---|---|---|
| Ball | sphere | diameter 0.019; steel density |
| Ramp | one solid wedge with a channel in its sloped face, sitting flat on the box that props it up (owner's decision) | length 0.30, width 0.04, slope 20°, wall height 0.008; ball released at 0.25 along the slope from the low end |
| Box | cuboid | size per box, e.g. 0.20 × 0.12 × 0.08 |
| Domino | cuboid each | 0.048 × 0.024 × 0.0075; spacing 0.025; mass 8 g |
| Stick | cuboid lying flat | length 0.20, square section 0.012 |
| Seesaw | plank on a hinge at a fixed pivot height | plank 0.30 × 0.03 × 0.005; pivot height 0.02; pivot at plank centre |
| Bell | cylinder (stand-in for a desk-bell dome) | diameter 0.06, height 0.03 |

**Pinned vs moving parts** (owner's decision: on the bench every element is
pinned down, so nothing gets knocked out of place):

| Moves during a run | Pinned (fixed in place during a run) |
|---|---|
| Ball, each domino, the seesaw plank (turns on its hinge) | Boxes, ramp, stick, seesaw pivot, bell |

Pinned elements are fixed bodies in the simulation: they can be hit but never
move. "Pinned" only concerns the run; in the editor every element can still be
moved by the person or the solver (unless frozen).

### 2.2 "Bell struck"

- **Simulation:** the first contact between the bell and any moving body with
  approach speed at least 0.3 m/s **(call)**. Slower contact is "touched", not
  struck. 10 s without a strike is a fail.
- **Real run:** the person ticks "bell rang" or not.

## 3. Physics engine

**Rapier** (`@dimforge/rapier3d-compat`), running in the browser **(call)**.

| Option | Verdict for a 2-hour browser build |
|---|---|
| **Rapier** | One npm install, runs in the browser, fast, deterministic on the same machine, has a real bounce (restitution) setting and protection against fast objects passing through thin parts. Weak at rolling resistance, which matters little for a steel ball on a hard ramp; angular damping stands in for it. **Chosen.** |
| MuJoCo in the browser (WebAssembly) | Better contact accuracy, but setup and build tooling would eat most of the two hours. |
| cannon-es | Simplest API, but less stable for domino rows and stacked boxes, and fast balls can pass through thin parts. |
| MuJoCo on a server | Needs a server, an API and hosting work. Not possible in two hours. |

Consequence: **no server.** The app is a static site. All simulation,
calibration and solving runs in the browser, in a Web Worker so the page stays
responsive.

Engine settings: fixed timestep 1/240 s **(call)**, continuous collision
detection on for the ball, gravity −9.81 m/s².

## 4. Scene rules

### 4.1 Coordinates

Z up, ground at z = 0, origin at the front-left corner of the build area. Each element
has a position and a **yaw** (rotation about the vertical axis). No other
rotation **(call)**. The build area is 1.0 × 0.6 m **(call)**.

### 4.2 "Rests on"

- Every element rests either **directly on the ground**, not on any other
  element, or on top of a box (owner's decision). The ball starts on the ramp.
- Relationships are worked out by the app when an element is placed or moved,
  then stored (owner's decision). Each element stores what it rests on and its
  x, y and yaw **relative to that support**. Height is never stored: an element
  always sits on its support's top surface, so nothing floats.
- Moving a box moves everything on it, all the way up (owner's decision).
- When an element is moved off its support, it **drops** straight down onto
  whatever box is now beneath its centre, or onto the ground (owner's decision).

### 4.3 Moving elements and illegal moves

The person drags an element in the 3D view to move it, and uses a rotate
handle or keys to change its yaw. Any element can be moved **(call)**; the ball
moves only with the ramp.

A move is **illegal**, and the element snaps back, if after the move and any
drop:

- two elements overlap;
- any element is partly outside the build area;
- an element's centre is not over the box it would rest on;
- it would move a frozen element, or a group that contains one.

While dragging, the element is tinted red where it would be illegal. The
reason is shown in a status line.

### 4.4 Activity list, undo and redo

- Every accepted change is one entry in an activity list: move, rotate,
  freeze, unfreeze, apply solver proposal, apply calibration. One drag is one
  entry; one solver proposal is one entry, however many elements it moves.
- Each entry stores the whole scene after the change **(call)**: simple, and
  the scene is tiny.
- Undo and redo move a cursor along the list. A new change after an undo
  discards the redo entries **(call)**.
- The list is shown in a side panel; clicking an entry jumps to it.

### 4.5 Freezing

- The person freezes elements that work on the bench.
- Frozen elements cannot be moved by the person or the solver. A group that
  contains a frozen element cannot move (owner's decision).
- Frozen elements are drawn with a lock badge.

## 5. Recording a real run

Instead of a form, the person records what happened **on the elements
themselves in the 3D view** (owner's decision). For each trial:

1. Tick whether the bell rang, and pick how far the chain got (the last element
   that was set going; the ramp if the ball never reached the next one).
2. Click an element. A small toolbar offers the recordings that suit it:

| Recording | How it is entered | Used for |
|---|---|---|
| **Hit point** | Click the spot on the element where the ball (or domino) actually struck | Any element that was hit: stick, first domino, seesaw plank, bell, a box |
| **Angle** | Drag an arrow from the element showing the direction the ball came in, or left, at roughly the right angle | Angled hits, mainly the stick: real incoming and outgoing angle |
| **Path** | Click a series of points on the ground showing the real track; double-click to finish | Things that must be hit along a line, such as the domino row; or to show where the ball went instead |

| Element | Recordings offered |
|---|---|
| Ramp | path, angle (where the ball went after leaving it) |
| Stick | hit point, angle in, angle out, path |
| Dominoes | path (the line the ball took into the row), hit point (where it struck the first domino) |
| Seesaw | hit point (where the falling domino landed on the plank) |
| Bell | hit point |
| Box | hit point, angle, path (only if the ball bounces off it) |

- Every recording is stored **relative to the element that was clicked**, so it
  stays attached to that element. Each also notes what was moving (the ball or
  the dominoes).
- Recordings are drawn on the element in one colour, with the simulated
  trajectory in another, so the gap between reality and simulation is visible
  at a glance.
- Defaults for how precise a recording is: hit point ±5 mm, angle ±5°, path
  ±1 cm **(call)**.
- Optional: how many dominoes fell.

Three to five trials per layout is recommended. Each run is stored with a copy
of the scene it was run on.

### 5.1 Stretch goal: record from a video

Only if time is left after section 11. The person uploads a phone video of the
run and records the same hit points, angles and paths on a video frame instead
of in the 3D view.

1. The person scrubs the video to the moment of the hit.
2. They click two points on an element of known length (for example the two
   ends of the stick) to set the scale.
3. They click the hit point, draw the angle, or click the path on the frame;
   the app converts it to the element's frame, as if it had been clicked in 3D.
4. Calibration and the solver run as usual.

All in the browser; the video is not uploaded anywhere **(call)**. This assumes
the camera looks straight down at the element. Tracking the ball
automatically is out of scope.

## 6. Calibration

Adjusts a few physics numbers so the simulation reproduces the recorded real
runs:

| Parameter | Range |
|---|---|
| Ball–ramp friction | 0.05–1.0 |
| Ball angular damping (stands in for rolling resistance) | 0–2 |
| Ball–stick bounce | 0–0.9 |
| Domino friction | 0.1–1.0 |
| Seesaw hinge damping | 0–0.05 |

Method: for each parameter in turn, try a handful of values, simulate the
recorded layout, and keep the one whose result is closest to the real runs
**(call)**. Score: same "got as far as" is worth most; then, for each
recording, the gap between reality and simulation measured against its
precision: distance between real and simulated hit points, difference between
real and simulated angles, and how far the simulated track runs from the
recorded path. A few passes over the list. Runs in the Web Worker; target under
30 s. The result is shown as before → after values and accepted as one activity
entry.

## 7. Solver

Repositions the unfrozen elements so the simulated machine rings the bell
**reliably**:

- Variables: x, y and yaw of each unfrozen element (moving a box moves its
  group).
- Each candidate layout must pass the same legality rules as a manual move.
- Each candidate is simulated 8 times **(call)** with small random placement
  errors (±2 mm, ±1°); its score is how many of the 8 strike the bell, then how
  close the near-misses got to the next element.
- Search: start from the current layout; repeatedly nudge one element and keep
  the nudge if the score does not drop; shrink nudges over time **(call)**.
  Prefer moving as few elements as possible. Budget about 30 s.
- Output: a list of changes in bench terms ("move the stick 8 mm toward the
  ramp, rotate it 3° clockwise") with the success rate before and after. The
  person applies it as one activity entry, or dismisses it.

### 7.1 Next phase: LLM-assisted solver

Only if time allows, after the two-hour build (owner's request). A language
model proposes new positions; the simulator remains the judge. Nothing the
model says is trusted until it has passed the legality checks and been
simulated.

**What the model is given**

- The current scene: every element's parameters, what it rests on, its world
  position and yaw, whether it is frozen, and the chain.
- The calibrated physics values, and how much calibration changed them.
- The recorded real runs: per trial, how far the chain got, and each recorded
  hit point, angle and path next to the simulated one.
- The last simulation's result: how far the chain got, the simulated hit
  points and angles, and the success rate over the 8 rollouts.
- The rules: parameter ranges, the build area, which elements it may move,
  that frozen elements and groups containing them must not move, and that
  moves should be few and small.

**What it returns**

A list of placement changes for unfrozen elements (element ID, new x, y and
yaw relative to its support, and a one-line reason), in a fixed JSON shape that
the app validates with the same Zod schemas as everything else. A response that
does not validate is discarded.

**The loop** (in the browser; the model asks, the app simulates)

1. The model proposes up to 3 candidate layouts at once **(call)**.
2. The app rejects any candidate that breaks a legality rule, telling the model
   why.
3. The app simulates each legal candidate 8 times with small placement errors
   and returns the success rate and the simulated hit points, angles and
   tracks for each.
4. The model refines, using those results. Stop after 5 rounds **(call)**, or
   as soon as a candidate rings the bell in at least 7 of 8 rollouts.
5. The best candidate becomes a normal **Proposal** (section 7): shown in bench
   terms with before and after success rates, applied as one activity entry,
   or dismissed. The model's one-line reasons are shown next to each change.

The model works through a single tool, `simulate_layouts`, that takes the
candidate changes and returns the legality and simulation results. The app
runs the loop itself (no hosted agent): one model, one tool, a fixed number of
rounds.

The LLM solver sits beside the search-based solver of section 7, not in place
of it: the person can run either and compare the proposals.

**Model** (owner picks)

- Default: Claude Opus 5.5 (`claude-opus-5-5`), with effort `high`
  **(call)**. Selectable in a settings panel so different models can be
  compared on the same scene.
- Responses stream, so the person sees progress during a round.

**Access from a static site**

The app has no server, so the API key has to come from the person: they paste
their own Anthropic API key into the settings panel, and it is kept only in
their browser's local storage **(call)**. The model is called directly from the
browser. This is fine for a personal tool; anyone sharing the hosted site would
need their own key. If the site is ever shared more widely, a small serverless
function should hold the key instead.

**Cost and limits**

- Each round sends the scene and results (a few thousand tokens), so a
  5-round session is a few cents at Opus 5.5 prices.
- Shown before each run: rounds, model, and an estimated cost.
- The model never edits the scene directly; only an applied Proposal does, and
  that is undoable like any other change.

## 8. The loop

1. Simulate the starting layout; adjust until it rings the bell in simulation.
2. Build it on the bench to match the on-screen dimensions.
3. Run it 3–5 times; record the trials.
4. Calibrate.
5. Freeze the elements that worked.
6. Solve; apply the proposal; adjust the bench to match.
7. Repeat from step 3 until the real bell rings reliably.

## 9. Screen

```
+------------------------------------------------------+---------------+
|                                                      | Activity      |
|                 3D view (three.js)                   |  8 move box_a |
|        drag to move, R to rotate, click to select    |> 7 freeze ramp|
|                                                      |  6 ...        |
|                                                      | [Undo] [Redo] |
+------------------------------------------------------+---------------+
| [Simulate] [Record real run] [Calibrate] [Solve]      status line     |
| Selected: stick_1  x 0.62  y 0.31  yaw 45°  [Freeze]                  |
+-----------------------------------------------------------------------+
```

Simulation plays back in the 3D view with a replay button.

## 10. Storage and hosting

- The whole state (scene, activity list, real runs, physics values) is saved to
  the browser's local storage on every change, with **Export JSON** and
  **Import JSON** buttons **(call)**.
- Built with Vite and TypeScript into static files; hosted on any static host
  (for example GitHub Pages or Cloudflare Pages).

## 11. Two-hour build order

| Time | Deliverable |
|---|---|
| 0:00–0:20 | Vite + TypeScript + three.js + Rapier project; ground and the seven elements drawn at the starting layout |
| 0:20–0:50 | Simulation: build Rapier bodies from the scene, run, detect bell strike, replay in the view |
| 0:50–1:15 | Dragging and rotating, rests-on and drop, legality checks, activity list with undo/redo, freeze |
| 1:15–1:35 | Real-run recording on elements (hit point, angle, path), calibration |
| 1:35–1:55 | Solver |
| 1:55–2:00 | Build and deploy the static site |
| after 2:00 | Stretch: recording from video (section 5.1) |
| next phase | LLM-assisted solver (section 7.1) |

Cut first if time runs short: calibration's later passes, then solver
refinement, then the clickable activity list (keep undo/redo buttons).

The repo's current Python setup (MuJoCo, pytest) is not used by this build
**(call)**; the browser app goes in a new `web/` folder.

## 12. Decisions

### Owner's decisions

1. Elements: steel ball (released from the ramp), ramp, box, domino, stick,
   seesaw, bell. Nothing else.
2. One setup using these elements, made to work on the real bench.
3. Bell struck = success; otherwise fail.
4. Elements can be moved; illegal moves are refused.
5. Every change is recorded with undo and redo.
6. Only relationship: "rests on". Worked out on placement, then stored.
7. Moving a box moves everything on it.
8. An element that loses its support drops onto what is beneath it, or the ground.
9. Frozen elements cannot be moved by the solver; a group containing one
   cannot move.
10. Runs in a browser, hosted in the cloud, buildable in about two hours.
11. Elements are pinned down on the bench: boxes, ramp, stick, seesaw pivot and
    bell never move during a run. Only the ball, dominoes and seesaw plank move.
12. The ramp is a wedge propped up by a support (a box).
13. The bell sits at the end of the run; its exact place is decided once the 3D
    room model exists.
14. Elements can sit directly on the ground.
15. Real runs are recorded by clicking an element and marking where the ball
    actually hit it, the approximate real angle for angled hits, or the real
    path for things hit along a line such as the dominoes. Recording from video
    is a stretch goal.
16. The scene stores the chain: the order elements act in, from the element the
    ball moves from to the bell.
17. Next phase, if time allows: an LLM takes the calibration result and the
    scene, proposes updated positions, and the app simulates them.

### Author's calls (veto any)

1. Physics engine: Rapier, in the browser; no server.
2. Six dominoes in a row; the row moves as one unit.
3. Bell struck = contact at 0.3 m/s or faster.
4. Elements turn only about the vertical axis.
5. Any element can be moved, not only boxes.
6. Frozen also blocks the person, not just the solver.
7. Activity entries store whole-scene snapshots; a new change after undo
   discards redo.
8. Calibration and solver are simple search loops with a 30 s budget each.
9. Storage is the browser's local storage plus JSON export.
10. Build area 1.0 × 0.6 m of flat ground, until the room model exists; timestep
    1/240 s.
11. Video recording (stretch): the person sets the scale and marks hit points,
    angles and paths on a paused frame; the video stays in the browser; no
    automatic tracking.
12. LLM solver: default model Claude Opus 5.5 at effort `high`, selectable;
    up to 3 candidates per round, 5 rounds; works through one
    `simulate_layouts` tool; runs beside the search solver, not instead of it.
13. LLM solver access: the person's own API key, kept in browser local storage,
    called directly from the browser.

### Open questions for the owner

None blocking the two-hour build.

### Later

- **3D model of the room.** Replaces the flat 1.0 × 0.6 m build area with the
  real space the machine is built in. The bell's final position is decided
  then.
