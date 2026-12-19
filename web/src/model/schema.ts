/**
 * Data model for the Rube Goldberg simulator (see spec.md).
 *
 * The Zod schemas in this file are the single source of truth: TypeScript types
 * are inferred from them, saved/imported JSON is validated against them, and
 * `npm run schema` exports them as JSON Schema.
 *
 * Units, everywhere: metres, kilograms, seconds, radians, metres per second.
 * The UI converts to centimetres/millimetres and degrees for display only.
 *
 * Frame: Z up, ground at z = 0, origin at the front-left corner of the build
 * area. Yaw is rotation about +Z, counter-clockwise seen from above, 0 = +X.
 */
import { z } from "zod";

export const SCHEMA_VERSION = 1 as const;

const deg = (d: number) => (d * Math.PI) / 180;

/** Allowed parameter ranges, shared by validation and the UI. */
export const RANGES = {
  ball: { diameter: [0.008, 0.04] },
  ramp: {
    length: [0.1, 1.2],
    width: [0.015, 0.1],
    slope: [deg(3), deg(60)],
    wallHeight: [0.003, 0.03],
  },
  box: { size: [0.01, 0.6] },
  domino: {
    count: [1, 60],
    height: [0.03, 0.1],
    width: [0.01, 0.05],
    thickness: [0.004, 0.015],
    mass: [0.001, 0.05],
    /** Spacing between centres, as a gap (spacing - thickness) relative to height. */
    gapOverHeight: [0.25, 0.75],
  },
  stick: { length: [0.05, 0.5], thickness: [0.005, 0.04] },
  seesaw: {
    plankLength: [0.1, 0.6],
    plankWidth: [0.01, 0.1],
    plankThickness: [0.002, 0.02],
    pivotHeight: [0.01, 0.15],
    /** |pivotOffset| as a fraction of plank length. */
    pivotOffsetFraction: 0.4,
  },
  bell: { diameter: [0.03, 0.12], height: [0.02, 0.06], minStrikeSpeed: [0.05, 2] },
  buildArea: { size: [0.1, 10] },
  boxCount: [1, 3],
} as const;

const num = (unit: string, [min, max]: readonly [number, number]) =>
  z.number().min(min).max(max).describe(`${unit}, ${min}–${max}`);
const finite = (unit: string) => z.number().finite().describe(unit);

// ---------------------------------------------------------------------------
// Elements
// ---------------------------------------------------------------------------

export const ElementId = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/, "lowercase letters, digits and _, starting with a letter");
export type ElementId = z.infer<typeof ElementId>;

export const ELEMENT_TYPES = ["ball", "ramp", "box", "domino", "stick", "seesaw", "bell"] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

/**
 * Where an element sits: on the ground, or on top of a box. x, y and yaw are
 * the element's footprint centre and heading in the support's frame (origin at
 * the centre of the box's top face, axes turned with the box; for the ground,
 * the world frame). Height is never stored: an element always sits on its
 * support's top surface.
 */
export const Placement = z.object({
  restsOn: z.union([z.literal("ground"), ElementId]).describe('"ground" or the id of a box'),
  x: finite("m, in the support's frame"),
  y: finite("m, in the support's frame"),
  yaw: finite("rad, relative to the support"),
});
export type Placement = z.infer<typeof Placement>;

const common = {
  id: ElementId,
  /** Confirmed against a real run: neither the person nor the solver may move it. */
  frozen: z.boolean(),
};

/** The steel ball. It starts on the ramp and moves with it. */
export const Ball = z.object({
  ...common,
  type: z.literal("ball"),
  rampId: ElementId,
  diameter: num("m", RANGES.ball.diameter),
  /** Distance up the slope, from the ramp's low end, at which the ball is released. */
  releaseDistance: z.number().positive().describe("m along the slope from the low end"),
});

/** A wedge with a channel in its sloped face. Yaw points downhill. */
export const Ramp = z.object({
  ...common,
  type: z.literal("ramp"),
  placement: Placement,
  length: num("m along the slope", RANGES.ramp.length),
  width: num("m", RANGES.ramp.width),
  slope: num("rad", RANGES.ramp.slope),
  wallHeight: num("m", RANGES.ramp.wallHeight),
});

/** A plain block; the only element other elements can rest on. */
export const Box = z.object({
  ...common,
  type: z.literal("box"),
  placement: Placement,
  size: z
    .tuple([
      num("m", RANGES.box.size),
      num("m", RANGES.box.size),
      num("m", RANGES.box.size),
    ])
    .describe("[x, y, z] in the box's own frame, m"),
});

/** A straight row of identical dominoes. Yaw is the direction the row falls. */
export const DominoRow = z.object({
  ...common,
  type: z.literal("domino"),
  placement: Placement,
  count: z.number().int().min(RANGES.domino.count[0]).max(RANGES.domino.count[1]),
  height: num("m", RANGES.domino.height),
  width: num("m", RANGES.domino.width),
  thickness: num("m", RANGES.domino.thickness),
  /** Centre-to-centre distance between neighbouring dominoes. */
  spacing: z.number().positive().describe("m, centre to centre"),
  mass: num("kg, each", RANGES.domino.mass),
});

/** A square bar lying flat that deflects the ball. Yaw is the bar's direction. */
export const Stick = z.object({
  ...common,
  type: z.literal("stick"),
  placement: Placement,
  length: num("m", RANGES.stick.length),
  thickness: num("m, square section", RANGES.stick.thickness),
});

/**
 * A plank on a hinge at a fixed pivot height. Yaw points from end A to end B;
 * end A is at the plank's local -x.
 */
export const Seesaw = z.object({
  ...common,
  type: z.literal("seesaw"),
  placement: Placement,
  plankLength: num("m", RANGES.seesaw.plankLength),
  plankWidth: num("m", RANGES.seesaw.plankWidth),
  plankThickness: num("m", RANGES.seesaw.plankThickness),
  pivotHeight: num("m, hinge axis above the support", RANGES.seesaw.pivotHeight),
  /** Pivot position along the plank from its centre, positive toward end B. */
  pivotOffset: finite("m from the plank centre, + toward end B"),
  restEnd: z.enum(["a_down", "b_down"]).describe("which end touches down at rest"),
});

/** The target. Struck at or above minStrikeSpeed = success. */
export const Bell = z.object({
  ...common,
  type: z.literal("bell"),
  placement: Placement,
  diameter: num("m", RANGES.bell.diameter),
  height: num("m", RANGES.bell.height),
  minStrikeSpeed: num("m/s approach speed that counts as a strike", RANGES.bell.minStrikeSpeed),
});

export const Element = z.discriminatedUnion("type", [
  Ball,
  Ramp,
  Box,
  DominoRow,
  Stick,
  Seesaw,
  Bell,
]);
export type Element = z.infer<typeof Element>;
export type Ball = z.infer<typeof Ball>;
export type Ramp = z.infer<typeof Ramp>;
export type Box = z.infer<typeof Box>;
export type DominoRow = z.infer<typeof DominoRow>;
export type Stick = z.infer<typeof Stick>;
export type Seesaw = z.infer<typeof Seesaw>;
export type Bell = z.infer<typeof Bell>;
export type PlacedElement = Exclude<Element, Ball>;

/** Element types that must take part in the chain. Boxes may, but need not. */
export const CHAIN_REQUIRED_TYPES = ["ramp", "stick", "domino", "seesaw", "bell"] as const;

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export const BuildArea = z.object({
  width: num("m along x", RANGES.buildArea.size),
  depth: num("m along y", RANGES.buildArea.size),
  height: num("m along z", RANGES.buildArea.size),
});

/**
 * The single setup: exactly one ball, ramp, domino row, stick, seesaw and bell,
 * plus one to three boxes.
 *
 * `chain` is the order in which the machine acts, separate from what rests on
 * what. It starts with the element the ball moves from (its ramp) and ends
 * with the bell. Each consecutive pair is a handoff: chain[i] must set
 * chain[i + 1] going. Every ramp, stick, domino row, seesaw and bell appears
 * exactly once; a box appears only if something hits it; the ball is not
 * listed (it is what moves off the first element).
 */
export const Scene = z
  .object({
    buildArea: BuildArea,
    elements: z.array(Element),
    chain: z
      .array(ElementId)
      .describe("element ids in the order they act: the ball's ramp first, the bell last"),
  })
  .superRefine((scene, ctx) => {
    const byId = new Map<string, Element>();
    scene.elements.forEach((el, i) => {
      if (byId.has(el.id)) {
        ctx.addIssue({ code: "custom", path: ["elements", i, "id"], message: `duplicate id "${el.id}"` });
      }
      byId.set(el.id, el);
    });

    for (const type of ELEMENT_TYPES) {
      const n = scene.elements.filter((e) => e.type === type).length;
      const [min, max] = type === "box" ? RANGES.boxCount : [1, 1];
      if (n < min || n > max) {
        ctx.addIssue({
          code: "custom",
          path: ["elements"],
          message: `expected ${min === max ? min : `${min}–${max}`} ${type} element(s), found ${n}`,
        });
      }
    }

    scene.elements.forEach((el, i) => {
      const at = (...p: (string | number)[]) => ["elements", i, ...p];
      const issue = (message: string, ...p: (string | number)[]) =>
        ctx.addIssue({ code: "custom", path: at(...p), message });

      if (el.type === "ball") {
        const ramp = byId.get(el.rampId);
        if (!ramp || ramp.type !== "ramp") return issue(`rampId "${el.rampId}" is not a ramp`, "rampId");
        if (el.releaseDistance > ramp.length) {
          issue("releaseDistance is longer than the ramp", "releaseDistance");
        }
        return;
      }

      const support = el.placement.restsOn;
      if (support !== "ground") {
        const s = byId.get(support);
        if (support === el.id) issue("an element cannot rest on itself", "placement", "restsOn");
        else if (!s || s.type !== "box") issue(`"${support}" is not a box`, "placement", "restsOn");
      }

      if (el.type === "domino") {
        const gap = (el.spacing - el.thickness) / el.height;
        const [lo, hi] = RANGES.domino.gapOverHeight;
        if (gap < lo - 1e-9 || gap > hi + 1e-9) {
          issue(
            `spacing must leave a gap of ${lo}–${hi} × height between dominoes`,
            "spacing",
          );
        }
      }
      if (el.type === "seesaw") {
        const limit = RANGES.seesaw.pivotOffsetFraction * el.plankLength;
        if (Math.abs(el.pivotOffset) > limit + 1e-12) {
          issue(`pivotOffset must be within ±${limit.toFixed(3)} m`, "pivotOffset");
        }
      }
    });

    // The chain: ball's ramp first, bell last, each element at most once.
    const chainIssue = (message: string, i?: number) =>
      ctx.addIssue({ code: "custom", path: i === undefined ? ["chain"] : ["chain", i], message });
    const seenInChain = new Set<string>();
    scene.chain.forEach((id, i) => {
      const e = byId.get(id);
      if (!e) chainIssue(`"${id}" is not an element`, i);
      else if (e.type === "ball") chainIssue("the ball is not listed in the chain", i);
      if (seenInChain.has(id)) chainIssue(`"${id}" appears more than once`, i);
      seenInChain.add(id);
    });
    for (const el of scene.elements) {
      if ((CHAIN_REQUIRED_TYPES as readonly string[]).includes(el.type) && !seenInChain.has(el.id)) {
        chainIssue(`${el.type} "${el.id}" is missing from the chain`);
      }
    }
    const ball = scene.elements.find((e) => e.type === "ball");
    if (ball && scene.chain.length > 0 && scene.chain[0] !== ball.rampId) {
      chainIssue(`the chain must start with "${ball.rampId}", the ramp the ball is released from`, 0);
    }
    const last = scene.chain.length > 0 ? byId.get(scene.chain[scene.chain.length - 1]!) : undefined;
    if (last && last.type !== "bell") {
      chainIssue("the chain must end with the bell", scene.chain.length - 1);
    }

    // "rests on" must not loop (A on B on A).
    scene.elements.forEach((el, i) => {
      const seen = new Set<string>([el.id]);
      let cur: Element | undefined = el;
      while (cur && cur.type !== "ball" && cur.placement.restsOn !== "ground") {
        const next = cur.placement.restsOn;
        if (seen.has(next)) {
          ctx.addIssue({
            code: "custom",
            path: ["elements", i, "placement", "restsOn"],
            message: `"rests on" loops back to "${next}"`,
          });
          return;
        }
        seen.add(next);
        cur = byId.get(next);
      }
    });
  });
export type Scene = z.infer<typeof Scene>;

// ---------------------------------------------------------------------------
// Physics parameters (tuned by calibration)
// ---------------------------------------------------------------------------

export const PHYSICS_RANGES = {
  ballRampFriction: [0.05, 1.0],
  ballAngularDamping: [0, 2],
  ballStickRestitution: [0, 0.9],
  dominoFriction: [0.1, 1.0],
  seesawHingeDamping: [0, 0.05],
} as const;

export const Physics = z.object({
  ballRampFriction: num("friction coefficient", PHYSICS_RANGES.ballRampFriction),
  /** Stand-in for rolling resistance, which the physics engine does not model. */
  ballAngularDamping: num("1/s", PHYSICS_RANGES.ballAngularDamping),
  ballStickRestitution: num("bounce, 0 = dead, 1 = perfect", PHYSICS_RANGES.ballStickRestitution),
  dominoFriction: num("friction coefficient", PHYSICS_RANGES.dominoFriction),
  seesawHingeDamping: num("N·m·s/rad", PHYSICS_RANGES.seesawHingeDamping),
});
export type Physics = z.infer<typeof Physics>;
export type PhysicsKey = keyof Physics;

/** Everything a simulation depends on. */
export const Snapshot = z.object({ scene: Scene, physics: Physics });
export type Snapshot = z.infer<typeof Snapshot>;

// ---------------------------------------------------------------------------
// Activity list (undo / redo)
// ---------------------------------------------------------------------------

export const ActivityKind = z.enum([
  "initial",
  "move",
  "rotate",
  "set_params",
  "freeze",
  "unfreeze",
  "apply_proposal",
  "apply_calibration",
  "import",
]);
export type ActivityKind = z.infer<typeof ActivityKind>;

export const Effect = z.object({
  elementId: ElementId,
  change: z.enum(["moved", "carried", "dropped", "params", "frozen", "unfrozen"]),
});
export type Effect = z.infer<typeof Effect>;

/** One accepted change. Stores the whole state after the change. */
export const ActivityEntry = z.object({
  seq: z.number().int().nonnegative(),
  kind: ActivityKind,
  label: z.string().describe('human-readable, e.g. "Moved box_a 5 cm right"'),
  source: z.enum(["user", "solver", "calibration"]),
  at: z.iso.datetime(),
  effects: z.array(Effect),
  snapshot: Snapshot,
});
export type ActivityEntry = z.infer<typeof ActivityEntry>;

/** entries[cursor] is the current state. Undo/redo move the cursor. */
export const History = z
  .object({
    entries: z.array(ActivityEntry).min(1),
    cursor: z.number().int().nonnegative(),
  })
  .superRefine((h, ctx) => {
    if (h.cursor >= h.entries.length) {
      ctx.addIssue({ code: "custom", path: ["cursor"], message: "cursor is past the last entry" });
    }
    h.entries.forEach((e, i) => {
      if (e.seq !== i) {
        ctx.addIssue({ code: "custom", path: ["entries", i, "seq"], message: `expected seq ${i}` });
      }
    });
  });
export type History = z.infer<typeof History>;

// ---------------------------------------------------------------------------
// Real runs
// ---------------------------------------------------------------------------

/**
 * What the person saw on the bench, recorded by clicking an element in the 3D
 * view. Every observation is stored in the clicked element's own frame
 * (origin at its footprint centre on its support surface, +x along its yaw,
 * z up), so it stays attached to that element.
 *
 * - hit:       where the moving part actually struck the element.
 * - direction: the approximate direction the moving part travelled into
 *              ("in") or away from ("out") the element; for angled hits such
 *              as the stick.
 * - path:      the real track along the ground near the element, as a line of
 *              points; for things that must be hit along a line, such as the
 *              domino row, or to show where the ball went instead.
 */
const observationCommon = {
  /** The element that was clicked; the observation is in its frame. */
  elementId: ElementId,
  /** What was moving: the ball, or the domino row whose domino struck. */
  mover: ElementId,
  method: z.enum(["click", "video"]).describe("clicked in the 3D view, or measured on a video frame"),
};

export const HitObservation = z.object({
  ...observationCommon,
  kind: z.literal("hit"),
  point: z
    .tuple([finite("m"), finite("m"), finite("m")])
    .describe("[x, y, z] in the element's frame, m"),
  uncertainty: z.number().positive().describe("m, 1 sigma").default(0.005),
});

export const DirectionObservation = z.object({
  ...observationCommon,
  kind: z.literal("direction"),
  which: z.enum(["in", "out"]).describe("travelling into the element, or away from it"),
  angle: finite("rad in the element's frame, 0 = along the element's +x, counter-clockwise"),
  uncertainty: z.number().positive().describe("rad, 1 sigma").default((5 * Math.PI) / 180),
});

export const PathObservation = z.object({
  ...observationCommon,
  kind: z.literal("path"),
  points: z
    .array(z.tuple([finite("m"), finite("m")]))
    .min(2)
    .describe("[x, y] points along the ground in the element's frame, in travel order"),
  uncertainty: z.number().positive().describe("m, 1 sigma").default(0.01),
});

export const Observation = z.discriminatedUnion("kind", [
  HitObservation,
  DirectionObservation,
  PathObservation,
]);
export type Observation = z.infer<typeof Observation>;
export type ObservationKind = Observation["kind"];

/** Which observations make sense on which element. */
export const RECORDABLE: Record<Exclude<ElementType, "ball">, readonly ObservationKind[]> = {
  ramp: ["path", "direction"], // where the ball went after leaving the ramp
  stick: ["hit", "direction", "path"], // angled hit: where, in at what angle, out at what angle
  domino: ["path", "hit"], // the line the ball took through the row, and where it struck
  seesaw: ["hit"], // where the falling domino landed on the plank
  bell: ["hit"],
  box: ["hit", "direction", "path"], // only if the ball bounces off a box
};

export const Trial = z.object({
  bellRang: z.boolean(),
  /**
   * "Got as far as": the last element in the chain that was set going. The
   * ball's ramp if the ball never reached the next element.
   */
  reached: ElementId,
  observations: z.array(Observation),
  dominoesFallen: z.number().int().nonnegative().optional(),
});
export type Trial = z.infer<typeof Trial>;

/**
 * A real-world run: a few trials of the layout as it was when run. Trials are
 * checked against the run's own scene and chain.
 */
export const RealRun = z
  .object({
    id: z.string().min(1),
    at: z.iso.datetime(),
    /** Which activity entry the bench matched. */
    seq: z.number().int().nonnegative(),
    snapshot: Snapshot,
    trials: z.array(Trial).min(1),
    notes: z.string().optional(),
  })
  .superRefine((run, ctx) => {
    const { chain, elements } = run.snapshot.scene;
    const byId = new Map(elements.map((e) => [e.id, e] as const));
    const bellId = chain[chain.length - 1];
    run.trials.forEach((t, i) => {
      const issue = (path: (string | number)[], message: string) =>
        ctx.addIssue({ code: "custom", path: ["trials", i, ...path], message });
      if (!chain.includes(t.reached)) issue(["reached"], `"${t.reached}" is not in the chain`);
      else if (t.bellRang !== (t.reached === bellId)) {
        issue(["reached"], "bellRang must be true exactly when the chain reached the bell");
      }
      t.observations.forEach((o, j) => {
        const el = byId.get(o.elementId);
        if (!el) return issue(["observations", j, "elementId"], `"${o.elementId}" is not an element`);
        if (el.type === "ball") return issue(["observations", j, "elementId"], "observations are recorded on the element the ball meets, not on the ball");
        if (!RECORDABLE[el.type].includes(o.kind)) {
          issue(["observations", j, "kind"], `a ${o.kind} cannot be recorded on a ${el.type}`);
        }
        const mover = byId.get(o.mover);
        if (!mover || (mover.type !== "ball" && mover.type !== "domino")) {
          issue(["observations", j, "mover"], `"${o.mover}" is not the ball or a domino row`);
        }
      });
    });
  });
export type RealRun = z.infer<typeof RealRun>;

// ---------------------------------------------------------------------------
// Solver and calibration output (shown to the person, applied as one entry)
// ---------------------------------------------------------------------------

export const PlacementChange = z.object({
  elementId: ElementId,
  from: Placement,
  to: Placement,
  instruction: z.string().describe('bench terms, e.g. "Move the stick 8 mm toward the ramp"'),
});
export type PlacementChange = z.infer<typeof PlacementChange>;

export const Proposal = z.object({
  basedOnSeq: z.number().int().nonnegative(),
  changes: z.array(PlacementChange),
  rolloutsPerCandidate: z.number().int().positive(),
  successBefore: z.number().min(0).max(1),
  successAfter: z.number().min(0).max(1),
});
export type Proposal = z.infer<typeof Proposal>;

export const Calibration = z.object({
  runIds: z.array(z.string()).min(1),
  before: Physics,
  after: Physics,
  /** Mismatch between simulation and the real runs; lower is better. */
  scoreBefore: z.number().nonnegative(),
  scoreAfter: z.number().nonnegative(),
});
export type Calibration = z.infer<typeof Calibration>;

// ---------------------------------------------------------------------------
// Saved state (local storage and JSON export)
// ---------------------------------------------------------------------------

export const AppState = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  history: History,
  runs: z.array(RealRun),
});
export type AppState = z.infer<typeof AppState>;
