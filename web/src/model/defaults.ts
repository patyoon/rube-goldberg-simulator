/**
 * The starting setup (spec section 2). Numbers are a first guess; simulation
 * and the solver refine them.
 *
 * Top view (y up the page):
 *
 *   box_a+ramp ==ball==>  \ stick          y ≈ 0.52
 *                          |  dominoes fall toward -y
 *                          |
 *                          A=====seesaw=====B  (bell)   y ≈ 0.235
 */
import {
  type AppState,
  type Physics,
  type Scene,
  type Snapshot,
  SCHEMA_VERSION,
} from "./schema";

const deg = (d: number) => (d * Math.PI) / 180;

export const DEFAULT_SCENE: Scene = {
  buildArea: { width: 1.0, depth: 0.6, height: 0.5 },
  // Order the machine acts in. box_a only holds the ramp up, so it is not listed.
  chain: ["ramp", "stick", "dominoes", "seesaw", "bell"],
  elements: [
    {
      id: "box_a",
      type: "box",
      frozen: false,
      placement: { restsOn: "ground", x: 0.15, y: 0.52, yaw: 0 },
      size: [0.2, 0.12, 0.08],
    },
    {
      id: "ramp",
      type: "ramp",
      frozen: false,
      placement: { restsOn: "box_a", x: 0, y: 0, yaw: 0 },
      length: 0.3,
      width: 0.04,
      slope: deg(20),
      wallHeight: 0.008,
    },
    {
      id: "ball",
      type: "ball",
      frozen: false,
      rampId: "ramp",
      diameter: 0.019,
      releaseDistance: 0.25,
    },
    {
      id: "stick",
      type: "stick",
      frozen: false,
      placement: { restsOn: "ground", x: 0.45, y: 0.52, yaw: deg(-45) },
      length: 0.2,
      thickness: 0.012,
    },
    {
      id: "dominoes",
      type: "domino",
      frozen: false,
      placement: { restsOn: "ground", x: 0.45, y: 0.33, yaw: deg(-90) },
      count: 6,
      height: 0.048,
      width: 0.024,
      thickness: 0.0075,
      spacing: 0.025,
      mass: 0.008,
    },
    {
      id: "seesaw",
      type: "seesaw",
      frozen: false,
      placement: { restsOn: "ground", x: 0.6, y: 0.235, yaw: 0 },
      plankLength: 0.3,
      plankWidth: 0.03,
      plankThickness: 0.005,
      pivotHeight: 0.02,
      pivotOffset: 0,
      restEnd: "b_down",
    },
    {
      id: "bell",
      type: "bell",
      frozen: false,
      placement: { restsOn: "ground", x: 0.8, y: 0.235, yaw: 0 },
      diameter: 0.06,
      height: 0.03,
      minStrikeSpeed: 0.3,
    },
  ],
};

export const DEFAULT_PHYSICS: Physics = {
  ballRampFriction: 0.4,
  ballAngularDamping: 0.1,
  ballStickRestitution: 0.4,
  dominoFriction: 0.4,
  seesawHingeDamping: 0.001,
};

export function initialState(now: Date = new Date()): AppState {
  const snapshot: Snapshot = structuredClone({ scene: DEFAULT_SCENE, physics: DEFAULT_PHYSICS });
  return {
    schemaVersion: SCHEMA_VERSION,
    history: {
      cursor: 0,
      entries: [
        {
          seq: 0,
          kind: "initial",
          label: "Starting setup",
          source: "user",
          at: now.toISOString(),
          effects: [],
          snapshot,
        },
      ],
    },
    runs: [],
  };
}
