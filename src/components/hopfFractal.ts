/**
 * Hopf fibration (S¹ ↪ S³ → S²) twinkle and 3D whirlpool Kumbhaka
 * fractal engine. Pure, deterministic, zero-DOM math helpers shared by
 * sparklesEngine.ts and BreathSparkles.tsx.
 */

/** Deterministic FNV-1a 32-bit hash (inherited from the OG Factory/Bauhaus Lens). */
export function fnv1a32(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic unit sample in [0, 1) derived from a 32-bit seed and salt. */
export function seededUnit(seed: number, salt = 0): number {
  let x = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 0x1_0000_0000;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

// ---------------------------------------------------------------------------
// 1. Hopf Fibration Twinkle (S¹ ↪ S³ → S²)
// ---------------------------------------------------------------------------

export interface HopfBasePoint {
  theta: number;
  phi: number;
  u: number;
  v: number;
  r: number;
}

export interface HopfPointS3 {
  x1: number;
  x2: number;
  x3: number;
  x4: number;
}

export interface HopfTwinkleInput {
  x: number;
  y: number;
  width: number;
  height: number;
  psi: number;
  holdCharge: number;
  holdTier: number;
}

export interface HopfTwinkleResult {
  theta: number;
  phi: number;
  x1: number;
  x2: number;
  x3: number;
  x4: number;
  wave: number;
  glint: number;
  depth: number;
  huePhase: number;
  winding: number;
}

/**
 * Inverse stereographic lift from a 2D screen coordinate centered on the
 * hyperbolic tree onto base sphere S² in spherical angles (θ, φ).
 */
export function screenToHopfBase(
  x: number,
  y: number,
  width: number,
  height: number,
): HopfBasePoint {
  const w = Math.max(80, width);
  const h = Math.max(80, height);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const R = Math.max(40, Math.min(w, h) * 0.36);
  const u = (x - cx) / R;
  const v = (y - cy) / R;
  const r = Math.hypot(u, v);
  const theta = 2 * Math.atan(r);
  const phi = Math.atan2(v, u);
  return { theta, phi, u, v, r };
}

/**
 * Evaluates a point on the unit 3-sphere S³ lying on the Hopf fiber over
 * (θ, φ) ∈ S² at fiber angle ψ ∈ [0, 2π).
 */
export function hopfFiberPoint(
  theta: number,
  phi: number,
  psi: number,
  tilt = 0,
): HopfPointS3 {
  const tEff = Math.max(0.08, Math.min(Math.PI - 0.08, theta + tilt * Math.cos(phi)));
  const ct = Math.cos(tEff * 0.5);
  const st = Math.sin(tEff * 0.5);
  return {
    x1: ct * Math.cos(psi),
    x2: ct * Math.sin(psi),
    x3: st * Math.cos(psi + phi),
    x4: st * Math.sin(psi + phi),
  };
}

/**
 * Standard Hopf projection π: S³ → S², invariant under fiber translation ψ.
 */
export function hopfProjectToS2(p: HopfPointS3): { sx: number; sy: number; sz: number } {
  return {
    sx: 2 * (p.x1 * p.x3 + p.x2 * p.x4),
    sy: 2 * (p.x2 * p.x3 - p.x1 * p.x4),
    sz: p.x1 * p.x1 + p.x2 * p.x2 - p.x3 * p.x3 - p.x4 * p.x4,
  };
}

/**
 * Evaluates coherent Hopf fibration twinkle across the entire star field from
 * a single global fiber phase ψ. Stars remain calmly pinned at their seats
 * while chiral waves sweep continuously across nested Clifford tori.
 */
export function evalHopfStarTwinkle(input: HopfTwinkleInput): HopfTwinkleResult {
  const base = screenToHopfBase(input.x, input.y, input.width, input.height);
  const holdUnit = clamp01(input.holdCharge);
  const tier = Math.max(0, Math.floor(input.holdTier));
  const winding = 1 + Math.min(4, tier);
  const tilt = 0.22 * holdUnit * Math.sin(input.psi * 0.35 + tier * 0.9);
  const p = hopfFiberPoint(base.theta, base.phi, input.psi, tilt);

  // Conformal stereographic brightness with cushioned pole (strictly finite)
  const stereoRaw = 1 / (1.35 - p.x4);
  const stereoWave = clamp01((stereoRaw - 0.425) / (2.4 - 0.425));

  // Clifford torus fiber coupling across (x1, x3)
  const torusCoupling = 0.5 + 0.5 * ((p.x1 + p.x3) * Math.SQRT1_2);
  const baseWave = clamp01(0.62 * stereoWave + 0.38 * torusCoupling);

  // Higher-winding chiral modulation during Kumbhaka holds
  const chiralWave =
    0.5 +
    0.5 * Math.sin(input.psi * winding + base.phi * (1 + Math.min(2, tier)) + base.theta);
  const wave = clamp01(baseWave * (1 - 0.45 * holdUnit) + chiralWave * (0.45 * holdUnit));
  const glint = Math.pow(wave, 3.6);

  // Depth softens gently at higher hold tiers to focus attention inward
  const focus = 1 / (1 + tier * 0.14);
  const depth = 0.68 * (1 - holdUnit) + (0.38 + 0.48 * focus) * holdUnit;
  const huePhase = input.psi * 0.85 + base.phi + base.theta * 1.4;

  return {
    theta: base.theta,
    phi: base.phi,
    x1: p.x1,
    x2: p.x2,
    x3: p.x3,
    x4: p.x4,
    wave,
    glint,
    depth,
    huePhase,
    winding,
  };
}

/**
 * Angular speed (rad/s) for the global Hopf fiber flow ψ(t). Uses live BPM
 * when connected, falls back to a calm resting pace, and slows gracefully
 * during holds while subtly stepping upward with consecutive silent holds.
 */
export function hopfAngularVelocity(
  liveBpm: number | null | undefined,
  plannedPhase: string,
  holdTier: number,
): number {
  const base =
    typeof liveBpm === 'number' && Number.isFinite(liveBpm) && liveBpm >= 35 && liveBpm <= 180
      ? (liveBpm / 60) * 0.45 * Math.PI
      : 0.75;
  if (plannedPhase === 'hold') {
    const tier = Math.min(4, Math.max(0, Math.floor(holdTier)));
    return base * 0.55 * (1 + tier * 0.12);
  }
  return base;
}

// ---------------------------------------------------------------------------
// 2. 3D whirlpool Kumbhaka fractal
// ---------------------------------------------------------------------------

export const MAX_FRACTAL_ANCHORS = 160;
export const MAX_FRACTAL_SEGMENTS = 2400;
export const MAX_FRACTAL_CIRCLES = 160;
export const MAX_FRACTAL_DUST = 600;
export const MAX_HOPF_FIBERS = 16;
export const WHIRLPOOL_TWIST = 0.17;
export const ORBIT_FOCAL = 520;

export type KumbhakaFractalMode = 'whirlpool';

export interface FractalSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  depth: number;
  order: number;
}

export interface FractalVertex {
  x: number;
  y: number;
  depth: number;
  order: number;
}

export interface FractalTriangle {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  area: number;
  order: number;
}

export interface FractalCircle {
  cx: number;
  cy: number;
  r: number;
  depth: number;
  order: number;
}

export interface FractalDustPoint {
  x: number;
  y: number;
  depth: number;
  order: number;
}

export interface HopfFiberCurve {
  theta: number;
  phi: number;
  depth: number;
  order: number;
}

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface LiftedStar {
  sx: number;
  sy: number;
  x: number;
  y: number;
  z: number;
}

export interface FractalSegment3 {
  a: Point3D;
  b: Point3D;
  depth: number;
  order: number;
}

export interface FractalDust3 {
  x: number;
  y: number;
  z: number;
  depth: number;
  order: number;
}

export interface KumbhakaFractal {
  mode: KumbhakaFractalMode;
  holdTier: number;
  segments: FractalSegment[];
  vertices: FractalVertex[];
  triangles: FractalTriangle[];
  circles: FractalCircle[];
  dust: FractalDustPoint[];
  fibers: HopfFiberCurve[];
  maxDepth: number;
  width: number;
  height: number;
  orbitMidZ: number;
  lifted: LiftedStar[];
  segments3: FractalSegment3[];
  vertices3: Array<Point3D & { depth: number; order: number }>;
  dust3: FractalDust3[];
}

interface Point2D {
  x: number;
  y: number;
}

interface IndexedTri {
  i: number;
  j: number;
  k: number;
}

function triangleArea(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  return Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) * 0.5;
}

function minSideLength(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  const a = Math.hypot(bx - ax, by - ay);
  const b = Math.hypot(cx - bx, cy - by);
  const c = Math.hypot(ax - cx, ay - cy);
  return Math.min(a, b, c);
}

function circumcircleContains(
  pts: readonly Point2D[],
  t: IndexedTri,
  p: Point2D,
): boolean {
  const a = pts[t.i];
  const b = pts[t.j];
  const c = pts[t.k];
  const d =
    2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-6) return false;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const ux = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const uy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const rSq = (a.x - ux) * (a.x - ux) + (a.y - uy) * (a.y - uy);
  const dx = p.x - ux;
  const dy = p.y - uy;
  return dx * dx + dy * dy <= rSq + 1e-6;
}

/**
 * Bowyer–Watson Delaunay triangulation over a small set of anchor vertices.
 * Returns triangle index triples referring to the original input array indices.
 */
export function bowyerWatson(
  anchors: readonly Point2D[],
  keptIndices: readonly number[],
  w: number,
  h: number,
): IndexedTri[] {
  if (keptIndices.length < 3) return [];
  const margin = Math.max(w, h) * 10;
  const cx = w * 0.5;
  const cy = h * 0.5;

  const m = keptIndices.length;
  const pts: Point2D[] = keptIndices.map((idx) => anchors[idx]);
  pts.push(
    { x: cx - margin, y: cy - margin },
    { x: cx + margin, y: cy - margin },
    { x: cx, y: cy + margin * 2 },
  );

  let tris: IndexedTri[] = [{ i: m, j: m + 1, k: m + 2 }];

  for (let pIdx = 0; pIdx < m; pIdx++) {
    const p = pts[pIdx];
    const bad: IndexedTri[] = [];
    const good: IndexedTri[] = [];
    for (const tri of tris) {
      if (circumcircleContains(pts, tri, p)) bad.push(tri);
      else good.push(tri);
    }

    const edgeCounts = new Map<string, { u: number; v: number; count: number }>();
    for (const tri of bad) {
      const edges: readonly (readonly [number, number])[] = [
        [tri.i, tri.j],
        [tri.j, tri.k],
        [tri.k, tri.i],
      ];
      for (const [eu, ev] of edges) {
        const key = eu < ev ? `${eu}:${ev}` : `${ev}:${eu}`;
        const prev = edgeCounts.get(key);
        if (prev) prev.count++;
        else edgeCounts.set(key, { u: eu, v: ev, count: 1 });
      }
    }

    for (const e of edgeCounts.values()) {
      if (e.count === 1) {
        const a = pts[e.u];
        const b = pts[e.v];
        if (triangleArea(a.x, a.y, b.x, b.y, p.x, p.y) > 1e-3) {
          good.push({ i: e.u, j: e.v, k: pIdx });
        }
      }
    }
    tris = good;
  }

  const out: IndexedTri[] = [];
  for (const tri of tris) {
    if (tri.i >= m || tri.j >= m || tri.k >= m) continue;
    out.push({
      i: keptIndices[tri.i],
      j: keptIndices[tri.j],
      k: keptIndices[tri.k],
    });
  }
  return out;
}

export function euclideanMstEdges(points: readonly Point2D[]): Array<[number, number]> {
  const n = points.length;
  if (n < 2) return [];
  const inTree = new Array<boolean>(n).fill(false);
  const best = new Array<number>(n).fill(Infinity);
  const parent = new Array<number>(n).fill(-1);
  best[0] = 0;
  const edges: Array<[number, number]> = [];
  for (let added = 0; added < n; added++) {
    let u = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      if (!inTree[i] && best[i] < bestD) {
        bestD = best[i];
        u = i;
      }
    }
    if (u < 0) break;
    inTree[u] = true;
    if (parent[u] >= 0) edges.push([parent[u], u]);
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const d = Math.hypot(points[u].x - points[v].x, points[u].y - points[v].y);
      if (d < best[v]) {
        best[v] = d;
        parent[v] = u;
      }
    }
  }
  return edges;
}

export function fractalInversionAmount(solarize: number): number {
  return clamp01((solarize - 0.1) / 0.9);
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * clamp01(t));
}

export function fractalBackboneRgb(
  inversion: number,
  highlight = 0,
  gold: readonly [number, number, number] = [245, 199, 107],
  goldHi: readonly [number, number, number] = [255, 240, 194],
  blueDeep: readonly [number, number, number] = [29, 78, 216],
  blueHi: readonly [number, number, number] = [224, 242, 254],
): [number, number, number] {
  const warm: [number, number, number] = [
    lerpChannel(gold[0], goldHi[0], highlight),
    lerpChannel(gold[1], goldHi[1], highlight),
    lerpChannel(gold[2], goldHi[2], highlight),
  ];
  const cool: [number, number, number] = [
    lerpChannel(blueDeep[0], blueHi[0], highlight),
    lerpChannel(blueDeep[1], blueHi[1], highlight),
    lerpChannel(blueDeep[2], blueHi[2], highlight),
  ];
  return [
    lerpChannel(warm[0], cool[0], inversion),
    lerpChannel(warm[1], cool[1], inversion),
    lerpChannel(warm[2], cool[2], inversion),
  ];
}

const IRID_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [255, 236, 196],
  [232, 168, 142],
  [156, 214, 196],
  [186, 164, 222],
];

export function fractalBranchRgb(
  inversion: number,
  depth: number,
  angle: number,
  shimmer = 0,
  blueMid: readonly [number, number, number] = [56, 189, 248],
  blueHi: readonly [number, number, number] = [224, 242, 254],
): [number, number, number] {
  const key = (depth * 0.37 + angle * 0.18 + shimmer * 0.25) % 1;
  const scaled = ((key + 1) % 1) * (IRID_STOPS.length - 1);
  const i = Math.floor(scaled);
  const t = scaled - i;
  const a = IRID_STOPS[i];
  const b = IRID_STOPS[Math.min(IRID_STOPS.length - 1, i + 1)];
  const irid: [number, number, number] = [
    lerpChannel(a[0], b[0], t),
    lerpChannel(a[1], b[1], t),
    lerpChannel(a[2], b[2], t),
  ];
  const cool: [number, number, number] = [
    lerpChannel(blueMid[0], blueHi[0], 0.35 + 0.4 * shimmer),
    lerpChannel(blueMid[1], blueHi[1], 0.35 + 0.4 * shimmer),
    lerpChannel(blueMid[2], blueHi[2], 0.35 + 0.4 * shimmer),
  ];
  return [
    lerpChannel(irid[0], cool[0], inversion),
    lerpChannel(irid[1], cool[1], inversion),
    lerpChannel(irid[2], cool[2], inversion),
  ];
}

function computeWavefrontOrder(
  px: number,
  py: number,
  cx: number,
  cy: number,
  maxRadius: number,
): number {
  const radNorm = clamp01(Math.hypot(px - cx, py - cy) / Math.max(40, maxRadius));
  const angNorm = (Math.atan2(py - cy, px - cx) + Math.PI) / (Math.PI * 2);
  return clamp01(radNorm * 0.78 + angNorm * 0.22);
}

function lerp3(a: Point3D, b: Point3D, t: number): Point3D {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

/** Next inner whirlpool triangle: each vertex slides toward the next by twist t. */
export function whirlpoolNextTriangle(
  a: Point3D,
  b: Point3D,
  c: Point3D,
  t = WHIRLPOOL_TWIST,
): { a: Point3D; b: Point3D; c: Point3D } {
  const twist = Math.max(0.15, Math.min(0.19, t));
  return {
    a: lerp3(a, b, twist),
    b: lerp3(b, c, twist),
    c: lerp3(c, a, twist),
  };
}

/**
 * Depth-lift a spawn point onto a gentle dome. World xy is compensated so
 * perspective projection at orbitAngle 0 returns the exact spawn coordinate.
 */
export function liftStarDepth(
  sx: number,
  sy: number,
  width: number,
  height: number,
  salt: number,
): LiftedStar {
  const w = Math.max(80, width);
  const h = Math.max(80, height);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const minDim = Math.min(w, h);
  const nx = (sx - cx) / Math.max(40, minDim * 0.5);
  const ny = (sy - cy) / Math.max(40, minDim * 0.5);
  const r2 = Math.min(0.92, nx * nx + ny * ny);
  const dome = Math.sqrt(Math.max(0, 1 - r2));
  const layer = seededUnit(fnv1a32(`lift:${salt}:${Math.round(sx)}:${Math.round(sy)}`), 5);
  const z = 36 + (1 - dome) * 88 + layer * 28;
  const scale = (ORBIT_FOCAL + z) / ORBIT_FOCAL;
  return {
    sx,
    sy,
    x: cx + (sx - cx) * scale,
    y: cy + (sy - cy) * scale,
    z,
  };
}

export function projectOrbitPoint(
  point: Point3D,
  orbitAngle: number,
  width: number,
  height: number,
  orbitMidZ: number,
): Point2D {
  const w = Math.max(80, width);
  const h = Math.max(80, height);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const dx = point.x - cx;
  const dy = point.y - cy;
  const dz = point.z - orbitMidZ;
  const cos = Math.cos(orbitAngle);
  const sin = Math.sin(orbitAngle);
  const rx = dx * cos + dz * sin;
  const rz = -dx * sin + dz * cos + orbitMidZ;
  const persp = ORBIT_FOCAL / Math.max(90, ORBIT_FOCAL + rz);
  return {
    x: cx + rx * persp,
    y: cy + dy * persp,
  };
}

function nestDepthFor(holdTier: number, triangleCount: number): number {
  const tier = Math.max(0, Math.floor(holdTier));
  const wanted = Math.min(12, 9 + Math.min(3, tier));
  if (triangleCount <= 0) return wanted;
  const budget = Math.max(1, Math.floor((MAX_FRACTAL_SEGMENTS - 240) / (triangleCount * 3)));
  return Math.max(1, Math.min(wanted, budget));
}

function generateStarIfsDust(
  attractors: readonly Point3D[],
  seed: number,
  count: number,
): FractalDust3[] {
  if (attractors.length === 0 || count <= 0) return [];
  const points: FractalDust3[] = [];
  let px = attractors.reduce((sum, p) => sum + p.x, 0) / attractors.length;
  let py = attractors.reduce((sum, p) => sum + p.y, 0) / attractors.length;
  let pz = attractors.reduce((sum, p) => sum + p.z, 0) / attractors.length;
  let salt = 700;
  for (let b = 0; b < 10; b++) {
    const star = attractors[Math.floor(seededUnit(seed, salt++) * attractors.length) % attractors.length];
    px = 0.5 * (px + star.x);
    py = 0.5 * (py + star.y);
    pz = 0.5 * (pz + star.z);
  }
  let guard = 0;
  while (points.length < count && guard < count * 6) {
    guard += 1;
    const star = attractors[Math.floor(seededUnit(seed, salt++) * attractors.length) % attractors.length];
    let nx = 0.5 * (px + star.x);
    let ny = 0.5 * (py + star.y);
    let nz = 0.5 * (pz + star.z);
    if (attractors.length < 3) {
      const spread = 10 + seededUnit(seed, salt++) * 28;
      const ang = seededUnit(seed, salt++) * Math.PI * 2;
      nx += Math.cos(ang) * spread;
      ny += Math.sin(ang) * spread;
    }
    const jump = Math.hypot(nx - px, ny - py);
    px = nx;
    py = ny;
    pz = nz;
    if (jump < 1.4 && attractors.length >= 3) continue;
    let nearStar = false;
    for (const attractor of attractors) {
      if (Math.hypot(px - attractor.x, py - attractor.y) < 3.2) {
        nearStar = true;
        break;
      }
    }
    if (nearStar) continue;
    points.push({
      x: px,
      y: py,
      z: pz,
      depth: points.length < count * 0.45 ? 1 : 2,
      order: seededUnit(seed, salt++),
    });
  }
  return points;
}

function emptyFractal(holdTier: number, width: number, height: number): KumbhakaFractal {
  return {
    mode: 'whirlpool',
    holdTier,
    segments: [],
    vertices: [],
    triangles: [],
    circles: [],
    dust: [],
    fibers: [],
    maxDepth: 0,
    width,
    height,
    orbitMidZ: 0,
    lifted: [],
    segments3: [],
    vertices3: [],
    dust3: [],
  };
}

/**
 * Builds a Delaunay web over every living star, then nests whirlpool
 * golden-ratio triangles and a chaos-game stardust cloud in 3D.
 */
export function buildKumbhakaFractal(
  stars: readonly { x: number; y: number }[],
  opts: { width: number; height: number; seed: number; holdTier?: number },
): KumbhakaFractal {
  const holdTier = Math.max(0, Math.floor(opts.holdTier ?? 0));
  const w = Math.max(80, opts.width);
  const h = Math.max(80, opts.height);
  if (stars.length === 0) return emptyFractal(holdTier, w, h);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxRadius = Math.hypot(cx, cy);
  const seed = opts.seed >>> 0;
  const anchors: Point2D[] = stars.map((s) => ({ x: s.x, y: s.y }));

  const keptIndices: number[] = [];
  for (let i = 0; i < anchors.length; i++) {
    let dup = false;
    for (const prevIdx of keptIndices) {
      if (Math.hypot(anchors[i].x - anchors[prevIdx].x, anchors[i].y - anchors[prevIdx].y) < 4) {
        dup = true;
        break;
      }
    }
    if (!dup) keptIndices.push(i);
  }

  const lifted = anchors.map((star, i) => liftStarDepth(star.x, star.y, w, h, seed + i));
  const orbitMidZ = lifted.reduce((sum, star) => sum + star.z, 0) / lifted.length;
  const rawTris = bowyerWatson(anchors, keptIndices, w, h);

  const segments3: FractalSegment3[] = [];
  const vertices3: Array<Point3D & { depth: number; order: number }> = [];
  const usedEdges = new Set<string>();
  const connected = new Set<number>();

  const addEdge = (i: number, j: number, depth: number) => {
    if (i === j || i < 0 || j < 0 || i >= lifted.length || j >= lifted.length) return;
    const key = i < j ? `${i}:${j}` : `${j}:${i}`;
    if (usedEdges.has(key)) return;
    usedEdges.add(key);
    connected.add(i);
    connected.add(j);
    const a = lifted[i];
    const b = lifted[j];
    segments3.push({
      a: { x: a.x, y: a.y, z: a.z },
      b: { x: b.x, y: b.y, z: b.z },
      depth,
      order: computeWavefrontOrder((a.sx + b.sx) * 0.5, (a.sy + b.sy) * 0.5, cx, cy, maxRadius),
    });
  };

  if (anchors.length === 1) {
    const star = lifted[0];
    const filament = 18;
    segments3.push({
      a: { x: star.x, y: star.y, z: star.z },
      b: { x: star.x + filament, y: star.y, z: star.z },
      depth: 0,
      order: 0.2,
    });
    connected.add(0);
  } else if (anchors.length === 2 || rawTris.length === 0) {
    for (let i = 1; i < anchors.length; i++) addEdge(i - 1, i, 0);
    if (anchors.length === 2) addEdge(0, 1, 0);
  }

  for (const tri of rawTris) {
    addEdge(tri.i, tri.j, 0);
    addEdge(tri.j, tri.k, 0);
    addEdge(tri.k, tri.i, 0);
  }

  for (let i = 0; i < anchors.length; i++) {
    if (connected.has(i)) continue;
    let bestJ = -1;
    let bestD = Infinity;
    for (let j = 0; j < anchors.length; j++) {
      if (i === j) continue;
      const d = Math.hypot(anchors[i].x - anchors[j].x, anchors[i].y - anchors[j].y);
      if (d < bestD) {
        bestD = d;
        bestJ = j;
      }
    }
    if (bestJ >= 0) addEdge(i, bestJ, 0);
  }

  const triangles: FractalTriangle[] = rawTris
    .map((t) => {
      const a = anchors[t.i];
      const b = anchors[t.j];
      const c = anchors[t.k];
      return {
        ax: a.x,
        ay: a.y,
        bx: b.x,
        by: b.y,
        cx: c.x,
        cy: c.y,
        area: triangleArea(a.x, a.y, b.x, b.y, c.x, c.y),
        order: computeWavefrontOrder((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, cx, cy, maxRadius),
      };
    })
    .filter((tr) => tr.area > 12);

  const nest = rawTris.length === 0 ? 1 : nestDepthFor(holdTier, rawTris.length);
  for (const tri of rawTris) {
    if (segments3.length >= MAX_FRACTAL_SEGMENTS) break;
    let a: Point3D = { x: lifted[tri.i].x, y: lifted[tri.i].y, z: lifted[tri.i].z };
    let b: Point3D = { x: lifted[tri.j].x, y: lifted[tri.j].y, z: lifted[tri.j].z };
    let c: Point3D = { x: lifted[tri.k].x, y: lifted[tri.k].y, z: lifted[tri.k].z };
    const order = computeWavefrontOrder(
      (anchors[tri.i].x + anchors[tri.j].x + anchors[tri.k].x) / 3,
      (anchors[tri.i].y + anchors[tri.j].y + anchors[tri.k].y) / 3,
      cx,
      cy,
      maxRadius,
    );
    for (let depth = 1; depth <= nest && segments3.length + 3 <= MAX_FRACTAL_SEGMENTS; depth++) {
      if (minSideLength(a.x, a.y, b.x, b.y, c.x, c.y) < 8) break;
      const next = whirlpoolNextTriangle(a, b, c, WHIRLPOOL_TWIST);
      a = next.a;
      b = next.b;
      c = next.c;
      segments3.push(
        { a, b, depth, order },
        { a: b, b: c, depth, order },
        { a: c, b: a, depth, order },
      );
      if (depth <= 3) {
        vertices3.push(
          { ...a, depth, order },
          { ...b, depth, order },
          { ...c, depth, order },
        );
      }
    }
  }

  const dustCount = Math.min(
    MAX_FRACTAL_DUST,
    Math.max(300, 280 + anchors.length * 8),
  );
  const dust3 = generateStarIfsDust(
    lifted.map((star) => ({ x: star.x, y: star.y, z: star.z })),
    seed ^ 0x51a7,
    dustCount,
  );

  const fractal: KumbhakaFractal = {
    mode: 'whirlpool',
    holdTier,
    segments: [],
    vertices: [],
    triangles,
    circles: [],
    dust: [],
    fibers: [],
    maxDepth: nest,
    width: w,
    height: h,
    orbitMidZ,
    lifted,
    segments3,
    vertices3,
    dust3,
  };
  return projectKumbhakaFractal(fractal, 0);
}

/** Project the 3D hold mesh. orbitAngle 0 restores every star's spawn coordinate. */
export function projectKumbhakaFractal(fractal: KumbhakaFractal, orbitAngle: number): KumbhakaFractal {
  const angle = Number.isFinite(orbitAngle) ? orbitAngle : 0;
  const project = (point: Point3D) =>
    projectOrbitPoint(point, angle, fractal.width, fractal.height, fractal.orbitMidZ);

  const segments: FractalSegment[] = fractal.segments3.map((seg) => {
    const a = project(seg.a);
    const b = project(seg.b);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, depth: seg.depth, order: seg.order };
  });
  const vertices: FractalVertex[] = fractal.vertices3.map((vertex) => {
    const p = project(vertex);
    return { x: p.x, y: p.y, depth: vertex.depth, order: vertex.order };
  });
  const dust: FractalDustPoint[] = fractal.dust3.map((pt) => {
    const p = project(pt);
    return { x: p.x, y: p.y, depth: pt.depth, order: pt.order };
  });

  return {
    ...fractal,
    segments,
    vertices,
    dust,
  };
}

export function projectLiftedStars(
  fractal: KumbhakaFractal,
  orbitAngle: number,
): Array<{ x: number; y: number }> {
  return fractal.lifted.map((star) => {
    const p = projectOrbitPoint(star, orbitAngle, fractal.width, fractal.height, fractal.orbitMidZ);
    return { x: p.x, y: p.y };
  });
}

/** Kept so older Hopf twinkle tests can still project a fiber ring. */
export function evalPursuitSpiralSegments(
  triangles: readonly FractalTriangle[],
  ratio = WHIRLPOOL_TWIST,
  maxLevels = 6,
  maxSegments = 460,
): FractalSegment[] {
  if (triangles.length === 0 || maxSegments <= 0) return [];
  const t = Math.max(0.15, Math.min(0.19, ratio));
  const out: FractalSegment[] = [];
  for (let level = 1; level <= maxLevels && out.length < maxSegments; level++) {
    for (const tri of triangles) {
      if (out.length >= maxSegments) break;
      let a: Point3D = { x: tri.ax, y: tri.ay, z: 0 };
      let b: Point3D = { x: tri.bx, y: tri.by, z: 0 };
      let c: Point3D = { x: tri.cx, y: tri.cy, z: 0 };
      for (let step = 0; step < level; step++) {
        const next = whirlpoolNextTriangle(a, b, c, t);
        a = next.a;
        b = next.b;
        c = next.c;
      }
      out.push(
        { x1: a.x, y1: a.y, x2: b.x, y2: b.y, depth: level, order: tri.order },
        { x1: b.x, y1: b.y, x2: c.x, y2: c.y, depth: level, order: tri.order },
        { x1: c.x, y1: c.y, x2: a.x, y2: a.y, depth: level, order: tri.order },
      );
    }
  }
  return out;
}

/**
 * Stereographically projects a single S¹ Hopf fiber ring from S³ → ℝ³ → 2D
 * with gentle SO(4) precession driven by the global Hopf phase ψ.
 * Every pair of projected Villarceau circles is mutually linked in 3D.
 */
export function projectHopfFiberRing(
  fiber: HopfFiberCurve,
  psi: number,
  opts: { width: number; height: number; samples?: number },
): { points: Point2D[]; bead: Point2D; avgZ: number } {
  const w = Math.max(80, opts.width);
  const h = Math.max(80, opts.height);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const scale = Math.min(w, h) * 0.29;
  const samples = Math.max(12, Math.floor(opts.samples ?? 36));

  const c13 = Math.cos(psi * 0.25);
  const s13 = Math.sin(psi * 0.25);
  const c24 = Math.cos(psi * 0.18);
  const s24 = Math.sin(psi * 0.18);

  const projectAt = (s: number): { x: number; y: number; z: number } => {
    const p = hopfFiberPoint(fiber.theta, fiber.phi, s, 0);
    // Gentle SO(4) isoclinic-style precession in (x1, x3) and (x2, x4)
    const rx1 = p.x1 * c13 - p.x3 * s13;
    const rx3 = p.x1 * s13 + p.x3 * c13;
    const rx2 = p.x2 * c24 - p.x4 * s24;
    const rx4 = p.x2 * s24 + p.x4 * c24;
    const denom = Math.max(0.45, 1.45 - rx4);
    const X = rx1 / denom;
    const Y = rx2 / denom;
    const Z = rx3 / denom;
    const persp = 1 / Math.max(1.2, 2.7 - Z * 0.32);
    return {
      x: cx + X * scale * persp,
      y: cy + Y * scale * persp,
      z: Z,
    };
  };

  const points: Point2D[] = [];
  let sumZ = 0;
  for (let i = 0; i < samples; i++) {
    const s = (i / samples) * Math.PI * 2;
    const pt = projectAt(s);
    points.push({ x: pt.x, y: pt.y });
    sumZ += pt.z;
  }

  const beadPt = projectAt(psi);
  return {
    points,
    bead: { x: beadPt.x, y: beadPt.y },
    avgZ: sumZ / samples,
  };
}
