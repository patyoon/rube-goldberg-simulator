/**
 * Derived geometry: footprints, heights and world poses. Nothing here is
 * stored; it is all computed from the scene.
 */
import type { Ball, Element, PlacedElement, Ramp, Scene } from "./schema";

export interface WorldPose {
  /** Footprint centre on the element's support surface (bottom of the element). For the ball: its centre. */
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Half-extents of the rectangle an element covers on its support, in its own frame. */
export function footprint(el: PlacedElement): { hx: number; hy: number } {
  switch (el.type) {
    case "ramp":
      return { hx: (el.length * Math.cos(el.slope)) / 2, hy: el.width / 2 };
    case "box":
      return { hx: el.size[0] / 2, hy: el.size[1] / 2 };
    case "domino":
      return { hx: dominoRowLength(el.count, el.spacing, el.thickness) / 2, hy: el.width / 2 };
    case "stick":
      return { hx: el.length / 2, hy: el.thickness / 2 };
    case "seesaw":
      return { hx: el.plankLength / 2, hy: el.plankWidth / 2 };
    case "bell":
      return { hx: el.diameter / 2, hy: el.diameter / 2 };
  }
}

/** Overall height of an element above its support surface (at rest). */
export function height(el: PlacedElement): number {
  switch (el.type) {
    case "ramp":
      return el.length * Math.sin(el.slope);
    case "box":
      return el.size[2];
    case "domino":
      return el.height;
    case "stick":
      return el.thickness;
    case "seesaw":
      return el.pivotHeight + el.plankThickness;
    case "bell":
      return el.height;
  }
}

export function dominoRowLength(count: number, spacing: number, thickness: number): number {
  return (count - 1) * spacing + thickness;
}

/** Centre of domino k (0 = first to fall) in the row's own frame. */
export function dominoLocalX(row: { count: number; spacing: number }, k: number): number {
  return (k - (row.count - 1) / 2) * row.spacing;
}

export function normalizeAngle(a: number): number {
  const t = a % (2 * Math.PI);
  if (t > Math.PI) return t - 2 * Math.PI;
  if (t <= -Math.PI) return t + 2 * Math.PI;
  return t;
}

/** Rotate (x, y) by yaw. */
export function rotate(x: number, y: number, yaw: number): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [c * x - s * y, s * x + c * y];
}

export class SceneGeometryError extends Error {}

/**
 * World poses of every element, derived by walking each element's "rests on"
 * chain down to the ground. Throws SceneGeometryError on a missing support or
 * a loop (a validated Scene never has either).
 */
export function worldPoses(scene: Scene): Map<string, WorldPose> {
  const byId = new Map(scene.elements.map((e) => [e.id, e] as const));
  const out = new Map<string, WorldPose>();

  const poseOf = (el: PlacedElement, visiting: Set<string>): WorldPose => {
    const done = out.get(el.id);
    if (done) return done;
    if (visiting.has(el.id)) throw new SceneGeometryError(`"rests on" loops at ${el.id}`);
    visiting.add(el.id);

    const p = el.placement;
    let pose: WorldPose;
    if (p.restsOn === "ground") {
      pose = { x: p.x, y: p.y, z: 0, yaw: normalizeAngle(p.yaw) };
    } else {
      const support = byId.get(p.restsOn);
      if (!support || support.type !== "box") {
        throw new SceneGeometryError(`${el.id} rests on "${p.restsOn}", which is not a box`);
      }
      const s = poseOf(support, visiting);
      const [dx, dy] = rotate(p.x, p.y, s.yaw);
      pose = { x: s.x + dx, y: s.y + dy, z: s.z + support.size[2], yaw: normalizeAngle(s.yaw + p.yaw) };
    }
    out.set(el.id, pose);
    return pose;
  };

  for (const el of scene.elements) {
    if (el.type !== "ball") poseOf(el, new Set());
  }
  for (const el of scene.elements) {
    if (el.type !== "ball") continue;
    const ramp = byId.get(el.rampId);
    if (!ramp || ramp.type !== "ramp") throw new SceneGeometryError(`${el.id}: rampId is not a ramp`);
    out.set(el.id, ballStartPose(el, ramp, out.get(ramp.id)!));
  }
  return out;
}

/**
 * Centre of the ball at release: on the ramp's sloped face, releaseDistance up
 * the slope from the low end. The ramp's low end is at its local +x.
 */
export function ballStartPose(ball: Ball, ramp: Ramp, rampPose: WorldPose): WorldPose {
  const r = ball.diameter / 2;
  const { hx } = footprint(ramp);
  const s = ramp.slope;
  const d = ball.releaseDistance;
  // Point on the slope, then out along the surface normal (sin s, 0, cos s).
  const localX = hx - d * Math.cos(s) + r * Math.sin(s);
  const localZ = d * Math.sin(s) + r * Math.cos(s);
  const [dx, dy] = rotate(localX, 0, rampPose.yaw);
  return { x: rampPose.x + dx, y: rampPose.y + dy, z: rampPose.z + localZ, yaw: rampPose.yaw };
}

/** Everything resting on `id`, directly or indirectly (not including `id`). */
export function dependents(scene: Scene, id: string): string[] {
  const out: string[] = [];
  const visit = (parent: string) => {
    for (const el of scene.elements) {
      const on = el.type === "ball" ? el.rampId : el.placement.restsOn;
      if (on === parent && !out.includes(el.id)) {
        out.push(el.id);
        visit(el.id);
      }
    }
  };
  visit(id);
  return out;
}

/** A point in an element's frame → world. */
export function elementToWorld(pose: WorldPose, x: number, y: number, z = 0): [number, number, number] {
  const [dx, dy] = rotate(x, y, pose.yaw);
  return [pose.x + dx, pose.y + dy, pose.z + z];
}

/** A world point → the element's frame (used when the person clicks in the 3D view). */
export function worldToElement(pose: WorldPose, x: number, y: number, z = 0): [number, number, number] {
  const [lx, ly] = rotate(x - pose.x, y - pose.y, -pose.yaw);
  return [lx, ly, z - pose.z];
}

/**
 * Distance from a point to a polyline (both 2D). Used to compare a recorded
 * real path with the simulated one, and to work out by how much a path missed
 * an element.
 */
export function distanceToPolyline(px: number, py: number, line: readonly (readonly [number, number])[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i]!;
    const [bx, by] = line[i + 1]!;
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
    best = Math.min(best, Math.hypot(px - (ax + t * vx), py - (ay + t * vy)));
  }
  return best;
}

export function isPlaced(el: Element): el is PlacedElement {
  return el.type !== "ball";
}
