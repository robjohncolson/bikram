/**
 * Hopf fibration (S¹ ↪ S³ → S²) twinkle and progressive holdTier Kumbhaka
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
// 2. Progressive holdTier Kumbhaka Fractal Engine
// ---------------------------------------------------------------------------

export const MAX_FRACTAL_ANCHORS = 160;
export const MAX_FRACTAL_SEGMENTS = 720;
export const MAX_FRACTAL_CIRCLES = 160;
export const MAX_FRACTAL_DUST = 420;
export const MAX_HOPF_FIBERS = 16;

export type KumbhakaFractalMode = 'sierpinski' | 'pursuit' | 'apollonian' | 'hopf';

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
function bowyerWatson(
  anchors: readonly Point2D[],
  keptIndices: readonly number[],
  w: number,
  h: number,
): IndexedTri[] {
  if (keptIndices.length < 3) return [];
  const margin = Math.max(w, h) * 10;
  const cx = w * 0.5;
  const cy = h * 0.5;

  // Build local point array: 0..m-1 are kept anchors, m..m+2 are super-triangle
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
      if (circumcircleContains(pts, tri, p)) {
        bad.push(tri);
      } else {
        good.push(tri);
      }
    }

    // Collect boundary edges appearing exactly once among bad triangles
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
        if (prev) {
          prev.count++;
        } else {
          edgeCounts.set(key, { u: eu, v: ev, count: 1 });
        }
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

  // Filter out super-triangle connections and map back to original anchor indices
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

function segmentsCross(
  a: Point2D,
  b: Point2D,
  c: Point2D,
  d: Point2D,
): boolean {
  const orient = (p: Point2D, q: Point2D, r: Point2D) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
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

/**
 * Emits nested whirling pursuit triangles inside each Delaunay face.
 * Pure helper called by both buildKumbhakaFractal (tier 1) and live Hopf
 * breathing inside BreathSparkles.tsx.
 */
export function evalPursuitSpiralSegments(
  triangles: readonly FractalTriangle[],
  ratio = 0.18,
  maxLevels = 6,
  maxSegments = 460,
): FractalSegment[] {
  if (triangles.length === 0 || maxSegments <= 0) return [];
  const t = Math.max(0.05, Math.min(0.45, ratio));
  const out: FractalSegment[] = [];

  for (let level = 1; level <= maxLevels && out.length < maxSegments; level++) {
    const depth = level <= 2 ? 1 : level <= 4 ? 2 : 3;
    for (const tri of triangles) {
      if (out.length >= maxSegments) break;
      let ax = tri.ax;
      let ay = tri.ay;
      let bx = tri.bx;
      let by = tri.by;
      let cx = tri.cx;
      let cy = tri.cy;

      let alive = true;
      for (let step = 0; step < level; step++) {
        if (minSideLength(ax, ay, bx, by, cx, cy) < 10) {
          alive = false;
          break;
        }
        const nax = ax + (bx - ax) * t;
        const nay = ay + (by - ay) * t;
        const nbx = bx + (cx - bx) * t;
        const nby = by + (cy - by) * t;
        const ncx = cx + (ax - cx) * t;
        const ncy = cy + (ay - cy) * t;
        ax = nax;
        ay = nay;
        bx = nbx;
        by = nby;
        cx = ncx;
        cy = ncy;
      }
      if (!alive || minSideLength(ax, ay, bx, by, cx, cy) < 10) continue;

      const edges: readonly (readonly [number, number, number, number])[] = [
        [ax, ay, bx, by],
        [bx, by, cx, cy],
        [cx, cy, ax, ay],
      ];
      for (const [x1, y1, x2, y2] of edges) {
        if (out.length >= maxSegments) break;
        out.push({ x1, y1, x2, y2, depth, order: tri.order });
      }
    }
  }

  return out;
}

function generateIfsDust(
  triangles: readonly FractalTriangle[],
  seed: number,
  maxPoints: number,
): FractalDustPoint[] {
  if (triangles.length === 0 || maxPoints <= 0) return [];
  const totalArea = triangles.reduce((sum, tr) => sum + tr.area, 0);
  if (totalArea <= 1) return [];

  const points: FractalDustPoint[] = [];
  let salt = 500;

  for (let tIdx = 0; tIdx < triangles.length && points.length < maxPoints; tIdx++) {
    const tr = triangles[tIdx];
    const quota = Math.max(
      12,
      Math.round((tr.area / totalArea) * maxPoints),
    );
    const count = Math.min(quota, maxPoints - points.length);
    const vx = [tr.ax, tr.bx, tr.cx];
    const vy = [tr.ay, tr.by, tr.cy];

    let px = (tr.ax + tr.bx + tr.cx) / 3;
    let py = (tr.ay + tr.by + tr.cy) / 3;

    // 12 burn-in steps onto the Sierpiński attractor
    for (let b = 0; b < 12; b++) {
      const k = Math.floor(seededUnit(seed, salt++) * 3) % 3;
      px = 0.5 * (px + vx[k]);
      py = 0.5 * (py + vy[k]);
    }

    for (let i = 0; i < count; i++) {
      const k = Math.floor(seededUnit(seed, salt++) * 3) % 3;
      px = 0.5 * (px + vx[k]);
      py = 0.5 * (py + vy[k]);
      const depth = i < count * 0.5 ? 2 : 3;
      points.push({ x: px, y: py, depth, order: tr.order });
    }
  }

  return points;
}

/**
 * Computes a progressive Kumbhaka fractal anchored directly on the living stars'
 * positions via Bowyer–Watson Delaunay triangulation:
 *   - holdTier 0: Sierpiński medial-triangle subdivision (depths 1–3)
 *   - holdTier 1: Whirling pursuit spirals (coupled live to Hopf ψ)
 *   - holdTier 2: Apollonian tangent circle packing + IFS chaos-game pixel dust
 *   - holdTier 3+: Lattice + incircles + IFS dust + projected S¹ Hopf fiber rings
 */
export function buildKumbhakaFractal(
  stars: readonly { x: number; y: number }[],
  opts: { width: number; height: number; seed: number; holdTier?: number },
): KumbhakaFractal {
  const holdTier = Math.max(0, Math.floor(opts.holdTier ?? 0));
  const mode: KumbhakaFractalMode =
    holdTier === 0
      ? 'sierpinski'
      : holdTier === 1
        ? 'pursuit'
        : holdTier === 2
          ? 'apollonian'
          : 'hopf';

  if (stars.length === 0) {
    return {
      mode,
      holdTier,
      segments: [],
      vertices: [],
      triangles: [],
      circles: [],
      dust: [],
      fibers: [],
      maxDepth: 0,
    };
  }

  const w = Math.max(80, opts.width);
  const h = Math.max(80, opts.height);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const minDim = Math.min(w, h);
  const maxRadius = Math.hypot(cx, cy);
  const seed = opts.seed >>> 0;

  const realCount = stars.length;
  const anchors: Point2D[] = stars.map((s) => ({ x: s.x, y: s.y }));
  const realStarCount = anchors.length;

  // Pad early 1–2 star constellations onto a gentle ring while preserving real star coords
  if (anchors.length < 3) {
    const ringR = minDim * 0.34;
    const baseAngle = Math.atan2(anchors[0].y - cy, anchors[0].x - cx);
    const targetCount = 4;
    for (let i = anchors.length; i < targetCount; i++) {
      const a = baseAngle + (i / targetCount) * Math.PI * 2;
      anchors.push({
        x: Math.max(18, Math.min(w - 18, cx + Math.cos(a) * ringR)),
        y: Math.max(18, Math.min(h - 18, cy + Math.sin(a) * ringR)),
      });
    }
  }

  // Deduplicate nearby anchors (< 4 px) strictly for Delaunay stability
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

  const rawTris = bowyerWatson(anchors, keptIndices, w, h);

  // Filter out triangles whose centroid cuts straight across the central hyperbolic tree
  const exclR = minDim * 0.14;
  const filteredTris = rawTris.filter((t) => {
    const tx = (anchors[t.i].x + anchors[t.j].x + anchors[t.k].x) / 3;
    const ty = (anchors[t.i].y + anchors[t.j].y + anchors[t.k].y) / 3;
    return Math.hypot(tx - cx, ty - cy) >= exclR;
  });
  const activeTris = filteredTris.length > 0 ? filteredTris : rawTris;

  const segments: FractalSegment[] = [];
  const vertices: FractalVertex[] = [];
  const circles: FractalCircle[] = [];
  let dust: FractalDustPoint[] = [];
  const fibers: HopfFiberCurve[] = [];
  let maxDepth = 0;

  const usedEdges = new Set<string>();
  const connectedAnchors = new Set<number>();
  const addEdge = (i: number, j: number, depth = 0) => {
    if (i === j) return;
    const key = i < j ? `${i}:${j}` : `${j}:${i}`;
    if (usedEdges.has(key)) return;
    usedEdges.add(key);
    connectedAnchors.add(i);
    connectedAnchors.add(j);
    const a = anchors[i];
    const b = anchors[j];
    segments.push({
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      depth,
      order: computeWavefrontOrder((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, cx, cy, maxRadius),
    });
  };

  const realPoints = anchors.slice(0, realStarCount);
  const mstEdges = euclideanMstEdges(realPoints);
  for (const [i, j] of mstEdges) addEdge(i, j, 0);

  if (realStarCount === 1 && anchors.length > 1) {
    addEdge(0, 1, 0);
  }

  const delaunayEdges: Array<{ i: number; j: number; len: number }> = [];
  const seenDelaunay = new Set<string>();
  for (const t of rawTris) {
    const pairs: ReadonlyArray<readonly [number, number]> = [
      [t.i, t.j],
      [t.j, t.k],
      [t.k, t.i],
    ];
    for (const [i, j] of pairs) {
      if (i >= realStarCount || j >= realStarCount) continue;
      const key = i < j ? `${i}:${j}` : `${j}:${i}`;
      if (seenDelaunay.has(key) || usedEdges.has(key)) continue;
      seenDelaunay.add(key);
      delaunayEdges.push({
        i,
        j,
        len: Math.hypot(anchors[i].x - anchors[j].x, anchors[i].y - anchors[j].y),
      });
    }
  }
  delaunayEdges.sort((a, b) => a.len - b.len);
  const crossCap = Math.min(8, Math.max(0, Math.floor(realStarCount / 4)));
  let addedCross = 0;
  for (const edge of delaunayEdges) {
    if (addedCross >= crossCap) break;
    const a = anchors[edge.i];
    const b = anchors[edge.j];
    let crosses = false;
    for (const key of usedEdges) {
      const [u, v] = key.split(':').map(Number);
      if (u === edge.i || u === edge.j || v === edge.i || v === edge.j) continue;
      if (segmentsCross(a, b, anchors[u], anchors[v])) {
        crosses = true;
        break;
      }
    }
    if (crosses) continue;
    addEdge(edge.i, edge.j, 0);
    addedCross += 1;
  }

  // Guarantee every living star is an exact depth-0 endpoint
  for (let i = 0; i < realStarCount; i++) {
    if (connectedAnchors.has(i)) continue;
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
    if (bestJ >= 0) {
      addEdge(i, bestJ, 0);
    }
  }

  const subDepth = Math.min(3, 1 + holdTier);
  const golden = 0.6180339887;
  const subdivCap = Math.min(MAX_FRACTAL_SEGMENTS, segments.length + 280);
  const seedBase = seed ^ 0x51f3;
  const backbone = segments.filter((seg) => seg.depth === 0);
  for (let e = 0; e < backbone.length && segments.length < subdivCap; e++) {
    const edge = backbone[e];
    const dx = edge.x2 - edge.x1;
    const dy = edge.y2 - edge.y1;
    const len = Math.hypot(dx, dy);
    if (len < 16) continue;
    const mx = (edge.x1 + edge.x2) * 0.5;
    const my = (edge.y1 + edge.y2) * 0.5;
    const nx = -dy / len;
    const ny = dx / len;
    const sign = seededUnit(seedBase, e) > 0.5 ? 1 : -1;
    const disp = len * 0.11 * golden * sign;
    const px = mx + nx * disp;
    const py = my + ny * disp;
    segments.push(
      { x1: edge.x1, y1: edge.y1, x2: px, y2: py, depth: 1, order: edge.order },
      { x1: px, y1: py, x2: edge.x2, y2: edge.y2, depth: 1, order: edge.order },
    );
    maxDepth = Math.max(maxDepth, 1);
    if (subDepth >= 2 && segments.length < subdivCap) {
      const qx = px + nx * disp * 0.55;
      const qy = py + ny * disp * 0.55;
      segments.push({ x1: px, y1: py, x2: qx, y2: qy, depth: 2, order: edge.order });
      maxDepth = Math.max(maxDepth, 2);
      if (subDepth >= 3 && segments.length < subdivCap) {
        const rx = (px + qx) * 0.5 + nx * disp * 0.28;
        const ry = (py + qy) * 0.5 + ny * disp * 0.28;
        segments.push({ x1: qx, y1: qy, x2: rx, y2: ry, depth: 3, order: edge.order });
        maxDepth = Math.max(maxDepth, 3);
      }
    }
  }

  // Build area-sorted FractalTriangle list for fair sky-wide allocation
  const triangles: FractalTriangle[] = activeTris
    .map((t) => {
      const a = anchors[t.i];
      const b = anchors[t.j];
      const c = anchors[t.k];
      const tx = (a.x + b.x + c.x) / 3;
      const ty = (a.y + b.y + c.y) / 3;
      return {
        ax: a.x,
        ay: a.y,
        bx: b.x,
        by: b.y,
        cx: c.x,
        cy: c.y,
        area: triangleArea(a.x, a.y, b.x, b.y, c.x, c.y),
        order: computeWavefrontOrder(tx, ty, cx, cy, maxRadius),
      };
    })
    .filter((tr) => tr.area > 12)
    .sort((a, b) => b.area - a.area);

  maxDepth = segments.reduce((deepest, seg) => Math.max(deepest, seg.depth), maxDepth);

  // Breadth-first Sierpiński medial-triangle subdivision helper
  const runSierpinski = (maxSubDepth: number, segCap: number) => {
    let frontier: FractalTriangle[] = triangles;
    for (let depth = 1; depth <= maxSubDepth && segments.length < segCap; depth++) {
      const nextFrontier: FractalTriangle[] = [];
      for (const tr of frontier) {
        if (segments.length >= segCap) break;
        if (tr.area < 60 || minSideLength(tr.ax, tr.ay, tr.bx, tr.by, tr.cx, tr.cy) < 12) {
          continue;
        }
        const abx = (tr.ax + tr.bx) * 0.5;
        const aby = (tr.ay + tr.by) * 0.5;
        const bcx = (tr.bx + tr.cx) * 0.5;
        const bcy = (tr.by + tr.cy) * 0.5;
        const cax = (tr.cx + tr.ax) * 0.5;
        const cay = (tr.cy + tr.ay) * 0.5;

        const medial: readonly (readonly [number, number, number, number])[] = [
          [abx, aby, bcx, bcy],
          [bcx, bcy, cax, cay],
          [cax, cay, abx, aby],
        ];
        for (const [x1, y1, x2, y2] of medial) {
          if (segments.length >= segCap) break;
          segments.push({ x1, y1, x2, y2, depth, order: tr.order });
        }
        if (depth <= 2) {
          vertices.push(
            { x: abx, y: aby, depth, order: tr.order },
            { x: bcx, y: bcy, depth, order: tr.order },
            { x: cax, y: cay, depth, order: tr.order },
          );
        }
        maxDepth = Math.max(maxDepth, depth);

        if (depth < maxSubDepth) {
          const subArea = tr.area * 0.25;
          nextFrontier.push(
            { ax: tr.ax, ay: tr.ay, bx: abx, by: aby, cx: cax, cy: cay, area: subArea, order: tr.order },
            { ax: abx, ay: aby, bx: tr.bx, by: tr.by, cx: bcx, cy: bcy, area: subArea, order: tr.order },
            { ax: cax, ay: cay, bx: bcx, by: bcy, cx: tr.cx, cy: tr.cy, area: subArea, order: tr.order },
          );
        }
      }
      nextFrontier.sort((a, b) => b.area - a.area);
      frontier = nextFrontier;
    }
  };

  // Apollonian exact incircle + nested corner-tangent packing helper
  const runApollonian = (circleCap: number, includeCorners: boolean) => {
    for (const tr of triangles) {
      if (circles.length >= circleCap) break;
      const a = Math.hypot(tr.cx - tr.bx, tr.cy - tr.by);
      const b = Math.hypot(tr.ax - tr.cx, tr.ay - tr.cy);
      const c = Math.hypot(tr.bx - tr.ax, tr.by - tr.ay);
      const perim = a + b + c;
      if (perim <= 1e-3) continue;
      const s = perim * 0.5;
      const rIn = tr.area / s;
      if (rIn < 5) continue;
      const ix = (a * tr.ax + b * tr.bx + c * tr.cx) / perim;
      const iy = (a * tr.ay + b * tr.by + c * tr.cy) / perim;

      circles.push({ cx: ix, cy: iy, r: rIn, depth: 1, order: tr.order });
      vertices.push({ x: ix, y: iy, depth: 1, order: tr.order });
      maxDepth = Math.max(maxDepth, 1);

      if (!includeCorners) continue;
      const corners: readonly Point2D[] = [
        { x: tr.ax, y: tr.ay },
        { x: tr.bx, y: tr.by },
        { x: tr.cx, y: tr.cy },
      ];
      for (const v of corners) {
        if (circles.length >= circleCap) break;
        const dV = Math.hypot(v.x - ix, v.y - iy);
        if (dV <= rIn + 2) continue;
        const kV = (dV - rIn) / (dV + rIn);
        const r1 = rIn * kV;
        if (r1 < 3) continue;
        const c1x = v.x + kV * (ix - v.x);
        const c1y = v.y + kV * (iy - v.y);
        circles.push({ cx: c1x, cy: c1y, r: r1, depth: 2, order: tr.order });
        maxDepth = Math.max(maxDepth, 2);

        if (circles.length >= circleCap) break;
        const r2 = r1 * kV;
        if (r2 < 2.2) continue;
        const c2x = v.x + kV * (c1x - v.x);
        const c2y = v.y + kV * (c1y - v.y);
        circles.push({ cx: c2x, cy: c2y, r: r2, depth: 3, order: tr.order });
        maxDepth = Math.max(maxDepth, 3);
      }
    }
  };

  if (mode === 'sierpinski') {
    runSierpinski(3, MAX_FRACTAL_SEGMENTS);
  } else if (mode === 'pursuit') {
    const budget = Math.max(0, MAX_FRACTAL_SEGMENTS - segments.length);
    const pursuitSegs = evalPursuitSpiralSegments(triangles, 0.18, 6, budget);
    for (const ps of pursuitSegs) {
      segments.push(ps);
      maxDepth = Math.max(maxDepth, ps.depth);
    }
  } else if (mode === 'apollonian') {
    runSierpinski(1, Math.min(MAX_FRACTAL_SEGMENTS, segments.length + 120));
    runApollonian(MAX_FRACTAL_CIRCLES, true);
    dust = generateIfsDust(triangles, seed ^ 0x51a7, 340);
    if (dust.length > 0) maxDepth = Math.max(maxDepth, 3);
  } else {
    // Tier 3+ ('hopf'): clean Sierpiński lattice + incircles + IFS dust + S¹ Hopf fiber rings
    runSierpinski(2, Math.min(280, MAX_FRACTAL_SEGMENTS));
    runApollonian(24, false);
    dust = generateIfsDust(triangles, seed ^ 0x90f7, MAX_FRACTAL_DUST);
    if (dust.length > 0) maxDepth = Math.max(maxDepth, 3);

    const fiberCount = Math.min(MAX_HOPF_FIBERS, realCount);
    const stride = realCount / Math.max(1, fiberCount);
    for (let idx = 0; idx < fiberCount; idx++) {
      const starIdx = Math.min(realCount - 1, Math.floor(idx * stride));
      const st = anchors[starIdx];
      const base = screenToHopfBase(st.x, st.y, w, h);
      fibers.push({
        theta: base.theta,
        phi: base.phi,
        depth: idx % 2 === 0 ? 1 : 2,
        order: computeWavefrontOrder(st.x, st.y, cx, cy, maxRadius),
      });
    }
    if (fibers.length > 0) maxDepth = Math.max(maxDepth, 2);
  }

  return {
    mode,
    holdTier,
    segments,
    vertices,
    triangles,
    circles,
    dust,
    fibers,
    maxDepth,
  };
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
