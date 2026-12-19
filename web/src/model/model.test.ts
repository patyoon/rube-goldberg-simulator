import { describe, expect, it } from "vitest";
import { DEFAULT_PHYSICS, DEFAULT_SCENE, initialState } from "./defaults";
import {
  dependents,
  distanceToPolyline,
  elementToWorld,
  footprint,
  rotate,
  worldPoses,
  worldToElement,
} from "./geometry";
import { AppState, RealRun, Scene, type Box, type Element } from "./schema";
import { loadState, saveState } from "./serialize";

const clone = <T>(v: T): T => structuredClone(v);
const el = (scene: Scene, id: string): Element => scene.elements.find((e) => e.id === id)!;
const issuesOf = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? [] : r.error!.issues.map((i) => i.message);

describe("default setup", () => {
  it("is a valid scene and a valid saved state", () => {
    expect(Scene.safeParse(DEFAULT_SCENE).success).toBe(true);
    expect(AppState.safeParse(initialState(new Date("2026-12-19T00:00:00Z"))).success).toBe(true);
  });

  it("has every element inside the build area", () => {
    const poses = worldPoses(DEFAULT_SCENE);
    for (const e of DEFAULT_SCENE.elements) {
      if (e.type === "ball") continue;
      const p = poses.get(e.id)!;
      const { hx, hy } = footprint(e);
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const [dx, dy] = rotate(sx * hx, sy * hy, p.yaw);
        expect(p.x + dx, e.id).toBeGreaterThanOrEqual(0);
        expect(p.x + dx, e.id).toBeLessThanOrEqual(DEFAULT_SCENE.buildArea.width);
        expect(p.y + dy, e.id).toBeGreaterThanOrEqual(0);
        expect(p.y + dy, e.id).toBeLessThanOrEqual(DEFAULT_SCENE.buildArea.depth);
      }
    }
  });
});

describe("world poses and 'rests on'", () => {
  it("puts an element on top of its box", () => {
    const ramp = worldPoses(DEFAULT_SCENE).get("ramp")!;
    expect(ramp).toMatchObject({ x: 0.15, y: 0.52, z: 0.08, yaw: 0 });
  });

  it("carries everything on a box when the box moves, and follows its rotation", () => {
    const scene = clone(DEFAULT_SCENE);
    const box = el(scene, "box_a") as Box;
    box.placement = { restsOn: "ground", x: 0.3, y: 0.4, yaw: Math.PI / 2 };
    const ramp = el(scene, "ramp");
    if (ramp.type !== "ramp") throw new Error();
    ramp.placement.x = 0.05; // 5 cm along the box's own x

    const poses = worldPoses(scene);
    const r = poses.get("ramp")!;
    expect(r.x).toBeCloseTo(0.3);
    expect(r.y).toBeCloseTo(0.45); // box turned 90°, so its +x is world +y
    expect(r.yaw).toBeCloseTo(Math.PI / 2);
  });

  it("stacks: box on box on ground", () => {
    const scene = clone(DEFAULT_SCENE);
    scene.elements.push({
      id: "box_b",
      type: "box",
      frozen: false,
      placement: { restsOn: "ground", x: 0.15, y: 0.52, yaw: 0 },
      size: [0.25, 0.15, 0.05],
    });
    const boxA = el(scene, "box_a") as Box;
    boxA.placement = { restsOn: "box_b", x: 0, y: 0, yaw: 0 };
    expect(Scene.safeParse(scene).success).toBe(true);
    expect(worldPoses(scene).get("ramp")!.z).toBeCloseTo(0.13);
    expect(dependents(scene, "box_b").sort()).toEqual(["ball", "box_a", "ramp"]);
  });

  it("places the ball on the ramp's slope, releaseDistance up from the low end", () => {
    const ball = worldPoses(DEFAULT_SCENE).get("ball")!;
    const ramp = el(DEFAULT_SCENE, "ramp");
    if (ramp.type !== "ramp") throw new Error();
    // Low end of the slope is at the ramp's +x edge, at the box top (z = 0.08).
    const lowEndX = 0.15 + (ramp.length * Math.cos(ramp.slope)) / 2;
    const r = 0.019 / 2;
    expect(ball.x).toBeCloseTo(lowEndX - 0.25 * Math.cos(ramp.slope) + r * Math.sin(ramp.slope), 6);
    expect(ball.z).toBeCloseTo(0.08 + 0.25 * Math.sin(ramp.slope) + r * Math.cos(ramp.slope), 6);
  });
});

describe("scene validation rejects", () => {
  const withChange = (f: (s: Scene) => void) => {
    const s = clone(DEFAULT_SCENE);
    f(s);
    return issuesOf(Scene.safeParse(s));
  };

  it("duplicate ids", () => {
    expect(withChange((s) => (el(s, "stick").id = "bell")).join()).toMatch(/duplicate id "bell"/);
  });

  it("missing or extra elements of the single setup", () => {
    expect(withChange((s) => (s.elements = s.elements.filter((e) => e.type !== "bell"))).join()).toMatch(
      /expected 1 bell/,
    );
    expect(withChange((s) => s.elements.push(clone(el(s, "stick")))).join()).toMatch(/expected 1 stick/);
  });

  it("resting on something that is not a box", () => {
    expect(
      withChange((s) => {
        const b = el(s, "bell");
        if (b.type !== "ball") b.placement.restsOn = "stick";
      }).join(),
    ).toMatch(/"stick" is not a box/);
  });

  it("a 'rests on' loop", () => {
    const msgs = withChange((s) => {
      s.elements.push({
        id: "box_b",
        type: "box",
        frozen: false,
        placement: { restsOn: "box_a", x: 0, y: 0, yaw: 0 },
        size: [0.1, 0.1, 0.1],
      });
      (el(s, "box_a") as Box).placement.restsOn = "box_b";
    });
    expect(msgs.join()).toMatch(/loops back/);
  });

  it("out-of-range parameters", () => {
    expect(
      withChange((s) => {
        const r = el(s, "ramp");
        if (r.type === "ramp") r.slope = 1.5;
      }),
    ).toHaveLength(1);
  });

  it("dominoes too close together", () => {
    expect(
      withChange((s) => {
        const d = el(s, "dominoes");
        if (d.type === "domino") d.spacing = 0.01;
      }).join(),
    ).toMatch(/spacing/);
  });

  it("a ball released beyond the end of the ramp", () => {
    expect(
      withChange((s) => {
        const b = el(s, "ball");
        if (b.type === "ball") b.releaseDistance = 0.5;
      }).join(),
    ).toMatch(/longer than the ramp/);
  });
});

describe("real-run observations (clicked on an element)", () => {
  const run = (trials: unknown[]) =>
    RealRun.safeParse({
      id: "run_1",
      at: "2026-12-19T00:00:00Z",
      seq: 0,
      snapshot: { scene: DEFAULT_SCENE, physics: DEFAULT_PHYSICS },
      trials,
    });
  const hitOnStick = { kind: "hit", elementId: "stick", mover: "ball", method: "click", point: [0.02, 0.006, 0.009] };
  const outOfStick = { kind: "direction", elementId: "stick", mover: "ball", method: "click", which: "out", angle: -1.4 };
  const pathThroughRow = {
    kind: "path",
    elementId: "dominoes",
    mover: "ball",
    method: "click",
    points: [[-0.1, 0.03], [0.07, 0.035]],
  };

  it("accept a hit point, an angle and a path, with default uncertainties", () => {
    const r = run([
      { bellRang: false, reached: "stick", observations: [hitOnStick, outOfStick, pathThroughRow] },
      { bellRang: true, reached: "bell", observations: [] },
    ]);
    expect(issuesOf(r)).toEqual([]);
    const obs = r.success ? r.data.trials[0]!.observations : [];
    expect(obs.map((o) => o.uncertainty)).toEqual([0.005, (5 * Math.PI) / 180, 0.01]);
  });

  it("reject an observation that makes no sense for the element", () => {
    const angleOnBell = { ...outOfStick, elementId: "bell" };
    expect(issuesOf(run([{ bellRang: false, reached: "seesaw", observations: [angleOnBell] }])).join()).toMatch(
      /direction cannot be recorded on a bell/,
    );
  });

  it("reject observations on unknown elements, on the ball, or with a mover that cannot move", () => {
    const msgs = issuesOf(
      run([
        {
          bellRang: false,
          reached: "stick",
          observations: [
            { ...hitOnStick, elementId: "nope" },
            { ...hitOnStick, elementId: "ball" },
            { ...hitOnStick, mover: "stick" },
          ],
        },
      ]),
    ).join();
    expect(msgs).toMatch(/"nope" is not an element/);
    expect(msgs).toMatch(/not on the ball/);
    expect(msgs).toMatch(/"stick" is not the ball or a domino row/);
  });

  it("reject a path with fewer than two points", () => {
    const short = { ...pathThroughRow, points: [[0, 0]] };
    expect(run([{ bellRang: false, reached: "stick", observations: [short] }]).success).toBe(false);
  });

  it("reject a bell that rang without the chain reaching it, and the reverse", () => {
    expect(issuesOf(run([{ bellRang: true, reached: "seesaw", observations: [] }])).join()).toMatch(/reached the bell/);
    expect(issuesOf(run([{ bellRang: false, reached: "bell", observations: [] }])).join()).toMatch(/reached the bell/);
  });

  it("reject reaching an element that is not in the chain", () => {
    expect(issuesOf(run([{ bellRang: false, reached: "box_a", observations: [] }])).join()).toMatch(
      /not in the chain/,
    );
  });
});

describe("observation geometry", () => {
  it("converts a clicked world point into the element's frame and back", () => {
    const stick = worldPoses(DEFAULT_SCENE).get("stick")!;
    const local = worldToElement(stick, 0.47, 0.5, 0.01);
    const back = elementToWorld(stick, local[0], local[1], local[2]);
    expect(back[0]).toBeCloseTo(0.47);
    expect(back[1]).toBeCloseTo(0.5);
    expect(back[2]).toBeCloseTo(0.01);
    // The stick is turned -45°, so a point 1 cm along its +x is at (+0.707, -0.707) cm in world.
    const along = elementToWorld(stick, 0.01, 0);
    expect(along[0] - stick.x).toBeCloseTo(0.00707, 5);
    expect(along[1] - stick.y).toBeCloseTo(-0.00707, 5);
  });

  it("measures how far a recorded path passes from a point", () => {
    const path = [[0, 0], [0.1, 0]] as const;
    expect(distanceToPolyline(0.05, 0.03, path)).toBeCloseTo(0.03);
    expect(distanceToPolyline(0.13, 0.04, path)).toBeCloseTo(0.05); // beyond the end: distance to the end point
  });
});

describe("chain (order the machine acts in)", () => {
  const withChain = (chain: string[]) => issuesOf(Scene.safeParse({ ...clone(DEFAULT_SCENE), chain }));

  it("must start with the ball's ramp and end with the bell", () => {
    expect(withChain(["stick", "ramp", "dominoes", "seesaw", "bell"]).join()).toMatch(/must start with "ramp"/);
    expect(withChain(["ramp", "stick", "dominoes", "bell", "seesaw"]).join()).toMatch(/must end with the bell/);
  });

  it("must list every ramp, stick, domino row, seesaw and bell exactly once", () => {
    expect(withChain(["ramp", "dominoes", "seesaw", "bell"]).join()).toMatch(/stick "stick" is missing/);
    expect(withChain(["ramp", "stick", "stick", "dominoes", "seesaw", "bell"]).join()).toMatch(
      /more than once/,
    );
  });

  it("may include a box the ball bounces off, but not the ball or unknown ids", () => {
    expect(withChain(["ramp", "box_a", "stick", "dominoes", "seesaw", "bell"])).toEqual([]);
    expect(withChain(["ramp", "ball", "stick", "dominoes", "seesaw", "bell"]).join()).toMatch(
      /ball is not listed/,
    );
    expect(withChain(["ramp", "nope", "stick", "dominoes", "seesaw", "bell"]).join()).toMatch(
      /"nope" is not an element/,
    );
  });

  it("can be reordered between the first and last element", () => {
    expect(withChain(["ramp", "dominoes", "stick", "seesaw", "bell"])).toEqual([]);
  });
});

describe("saving and loading", () => {
  it("round-trips", () => {
    const state = initialState(new Date("2026-12-19T00:00:00Z"));
    const loaded = loadState(saveState(state));
    expect(loaded).toEqual({ ok: true, state });
  });

  it("reports where an imported document is wrong", () => {
    const state = initialState(new Date("2026-12-19T00:00:00Z")) as unknown as {
      history: { cursor: number };
    };
    state.history.cursor = 5;
    const r = loadState(JSON.stringify(state));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues).toContainEqual({ path: "history.cursor", message: "cursor is past the last entry" });
  });

  it("refuses documents from a newer app version, and non-JSON", () => {
    const newer = { ...initialState(), schemaVersion: 99 };
    expect(loadState(JSON.stringify(newer)).ok).toBe(false);
    expect(loadState("{not json").ok).toBe(false);
  });
});
