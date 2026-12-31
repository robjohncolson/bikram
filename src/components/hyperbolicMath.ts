export interface Complex {
  x: number;
  y: number;
}

/** Canonical hyperbolic edge radius in the Poincaré disk (degree-3 tree step). */
export const EDGE_RADIUS = 0.46;
export const EDGE_LENGTH = 2 * Math.atanh(EDGE_RADIUS);

/** Canonical vertex edge angles (radians, math coords: +x right, +y up). */
export const LEFT_ANGLE = (5 * Math.PI) / 6;
export const RIGHT_ANGLE = Math.PI / 6;
export const BACK_ANGLE = -Math.PI / 2;

export interface TreeNode {
  id: number;
  z: Complex;
  depth: number;
  rootBranch: 'origin' | 'left' | 'right' | 'back';
}

export interface TreeEdge {
  from: number;
  to: number;
  depth: number;
  rootBranch: 'left' | 'right' | 'back';
  side: 'left' | 'right' | 'back';
}

export interface CanonicalTree {
  nodes: TreeNode[];
  edges: TreeEdge[];
}

interface Su11 {
  /** Entry a (matrix [[a, b], [conj(b), conj(a)]], |a|^2 - |b|^2 = 1). */
  a: Complex;
  b: Complex;
}

function cMul(p: Complex, q: Complex): Complex {
  return { x: p.x * q.x - p.y * q.y, y: p.x * q.y + p.y * q.x };
}

function cAdd(p: Complex, q: Complex): Complex {
  return { x: p.x + q.x, y: p.y + q.y };
}

function cSub(p: Complex, q: Complex): Complex {
  return { x: p.x - q.x, y: p.y - q.y };
}

function cConj(p: Complex): Complex {
  return { x: p.x, y: -p.y };
}

function cDiv(p: Complex, q: Complex): Complex {
  const denom = q.x * q.x + q.y * q.y;
  if (denom < 1e-18) return { x: 0, y: 0 };
  return {
    x: (p.x * q.x + p.y * q.y) / denom,
    y: (p.y * q.x - p.x * q.y) / denom,
  };
}

function su11Mul(m1: Su11, m2: Su11): Su11 {
  const a = cAdd(cMul(m1.a, m2.a), cMul(m1.b, cConj(m2.b)));
  const b = cAdd(cMul(m1.a, m2.b), cMul(m1.b, cConj(m2.a)));
  const norm = Math.sqrt(Math.max(1e-12, a.x * a.x + a.y * a.y - (b.x * b.x + b.y * b.y)));
  return {
    a: { x: a.x / norm, y: a.y / norm },
    b: { x: b.x / norm, y: b.y / norm },
  };
}

function su11Apply(m: Su11, z: Complex): Complex {
  const num = cAdd(cMul(m.a, z), m.b);
  const den = cAdd(cMul(cConj(m.b), z), cConj(m.a));
  return cDiv(num, den);
}

function su11Translate(p: Complex): Su11 {
  const r2 = p.x * p.x + p.y * p.y;
  const k = 1 / Math.sqrt(Math.max(1e-12, 1 - r2));
  return { a: { x: k, y: 0 }, b: { x: p.x * k, y: p.y * k } };
}

function su11Rotate(theta: number): Su11 {
  const half = theta / 2;
  return { a: { x: Math.cos(half), y: Math.sin(half) }, b: { x: 0, y: 0 } };
}

export function rotateComplex(z: Complex, theta: number): Complex {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return { x: z.x * c - z.y * s, y: z.x * s + z.y * c };
}

/** Exact Möbius translation mapping 0 -> a in the Poincaré disk. */
export function mobiusTranslate(z: Complex, a: Complex): Complex {
  return cDiv(cAdd(z, a), cAdd({ x: 1, y: 0 }, cMul(cConj(a), z)));
}

/** Exact Möbius translation mapping a -> 0 in the Poincaré disk. */
export function mobiusInverseTranslate(z: Complex, a: Complex): Complex {
  return cDiv(cSub(z, a), cSub({ x: 1, y: 0 }, cMul(cConj(a), z)));
}

/** Traveler point along the chosen outgoing branch at normalized progress ∈ [0, 1]. */
export function branchTravelPoint(branch: 'left' | 'right', progress: number): Complex {
  const clamped = Math.max(0, Math.min(1, progress));
  const angle = branch === 'left' ? LEFT_ANGLE : RIGHT_ANGLE;
  const r = Math.tanh((clamped * EDGE_LENGTH) / 2);
  return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
}

/**
 * Orientation-checked Poincaré transform that keeps the traveler anchored at (0, 0)
 * and rotates smoothly so at progress = 1 the traveled edge points straight back (-π/2)
 * and the arrived vertex's outgoing forks stay at screen-left (5π/6) and screen-right (π/6).
 */
export function travelTransform(
  z: Complex,
  branch: 'left' | 'right',
  progress: number,
): Complex {
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped <= 0) return z;
  const p = branchTravelPoint(branch, clamped);
  const translated = mobiusInverseTranslate(z, p);
  const deltaTheta = branch === 'left' ? -Math.PI / 3 : Math.PI / 3;
  return rotateComplex(translated, clamped * deltaTheta);
}

const STEP_LEFT: Su11 = su11Mul(
  su11Translate({
    x: EDGE_RADIUS * Math.cos(LEFT_ANGLE),
    y: EDGE_RADIUS * Math.sin(LEFT_ANGLE),
  }),
  su11Rotate(Math.PI / 3),
);

const STEP_RIGHT: Su11 = su11Mul(
  su11Translate({
    x: EDGE_RADIUS * Math.cos(RIGHT_ANGLE),
    y: EDGE_RADIUS * Math.sin(RIGHT_ANGLE),
  }),
  su11Rotate(-Math.PI / 3),
);

const STEP_BACK: Su11 = su11Mul(
  su11Translate({
    x: EDGE_RADIUS * Math.cos(BACK_ANGLE),
    y: EDGE_RADIUS * Math.sin(BACK_ANGLE),
  }),
  su11Rotate(Math.PI),
);

/**
 * Builds the 1-skeleton of {∞, 3} (the infinite trivalent Cayley tree, no cycles)
 * centered at the origin with exact 120° vertex angles.
 */
export function buildCanonicalTree(maxDepth = 5): CanonicalTree {
  const nodes: TreeNode[] = [{ id: 0, z: { x: 0, y: 0 }, depth: 0, rootBranch: 'origin' }];
  const edges: TreeEdge[] = [];

  const queue: Array<{ id: number; frame: Su11; depth: number; rootBranch: 'origin' | 'left' | 'right' | 'back' }> = [
    { id: 0, frame: { a: { x: 1, y: 0 }, b: { x: 0, y: 0 } }, depth: 0, rootBranch: 'origin' },
  ];

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.depth >= maxDepth) continue;

    const branches: ReadonlyArray<{ step: Su11; side: 'left' | 'right' | 'back' }> =
      cur.depth === 0
        ? [
            { step: STEP_LEFT, side: 'left' },
            { step: STEP_RIGHT, side: 'right' },
            { step: STEP_BACK, side: 'back' },
          ]
        : [
            { step: STEP_LEFT, side: 'left' },
            { step: STEP_RIGHT, side: 'right' },
          ];

    for (const br of branches) {
      const nextFrame = su11Mul(cur.frame, br.step);
      const z = su11Apply(nextFrame, { x: 0, y: 0 });
      const rootBranch: 'left' | 'right' | 'back' =
        cur.rootBranch === 'origin' ? br.side : cur.rootBranch;
      const nextId = nodes.length;
      nodes.push({ id: nextId, z, depth: cur.depth + 1, rootBranch });
      edges.push({
        from: cur.id,
        to: nextId,
        depth: cur.depth + 1,
        rootBranch,
        side: br.side,
      });
      queue.push({ id: nextId, frame: nextFrame, depth: cur.depth + 1, rootBranch });
    }
  }

  return { nodes, edges };
}

export type GeodesicSegment =
  | { kind: 'line' }
  | {
      kind: 'arc';
      cx: number;
      cy: number;
      radius: number;
      startAngle: number;
      endAngle: number;
      anticlockwise: boolean;
    };

/**
 * Exact hyperbolic geodesic between z1 and z2 in the unit Poincaré disk.
 * Returns a line when collinear with the origin, otherwise an orthogonal circle arc.
 */
export function poincareGeodesic(z1: Complex, z2: Complex): GeodesicSegment {
  const det = z1.x * z2.y - z1.y * z2.x;
  if (Math.abs(det) < 1e-5) {
    return { kind: 'line' };
  }
  const r1Sq = z1.x * z1.x + z1.y * z1.y;
  const r2Sq = z2.x * z2.x + z2.y * z2.y;
  const cx = ((r1Sq + 1) * z2.y - (r2Sq + 1) * z1.y) / (2 * det);
  const cy = (z1.x * (r2Sq + 1) - z2.x * (r1Sq + 1)) / (2 * det);
  const radius = Math.hypot(cx - z1.x, cy - z1.y);
  const startAngle = Math.atan2(z1.y - cy, z1.x - cx);
  const endAngle = Math.atan2(z2.y - cy, z2.x - cx);
  let delta = endAngle - startAngle;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  return {
    kind: 'arc',
    cx,
    cy,
    radius,
    startAngle,
    endAngle,
    anticlockwise: delta < 0,
  };
}

export interface HyperbolicWalkState {
  stepCount: number;
  history: Array<'left' | 'right'>;
  lastStepKey: string;
  activeBranch: 'left' | 'right' | null;
  activeProgress: number;
}

export interface WalkStepInput {
  stepKey: string;
  plannedPhase: 'inhale' | 'exhale' | 'hold' | 'rest';
  activeNostril: 'left' | 'right' | 'both';
  phaseProgress: number;
  paused?: boolean;
}

export function createWalkState(): HyperbolicWalkState {
  return {
    stepCount: 0,
    history: [],
    lastStepKey: 'idle',
    activeBranch: null,
    activeProgress: 0,
  };
}

/**
 * Advances the committed vertex walk across breath phases:
 * - While paused, preserves exact position, active branch, and history.
 * - On rest/idle, resets cleanly to the origin vertex.
 * - On each stepKey change away from an inhale/exhale travel step, commits that arrival
 *   into `history` so hold and subsequent breaths begin from the arrived vertex.
 */
export function stepWalkState(
  prev: HyperbolicWalkState,
  input: WalkStepInput,
  maxTrail = 5,
): HyperbolicWalkState {
  if (input.paused) return prev;
  if (input.plannedPhase === 'rest' || input.stepKey === 'idle') {
    return createWalkState();
  }

  const nextBranch: 'left' | 'right' | null =
    (input.plannedPhase === 'inhale' || input.plannedPhase === 'exhale') &&
    input.activeNostril !== 'both'
      ? input.activeNostril === 'right'
        ? 'right'
        : 'left'
      : null;

  let stepCount = prev.stepCount;
  let history = prev.history;

  if (input.stepKey !== prev.lastStepKey) {
    if (prev.activeBranch !== null) {
      stepCount = prev.stepCount + 1;
      history = [...prev.history, prev.activeBranch].slice(-maxTrail);
    }
  }

  const activeProgress =
    nextBranch !== null ? Math.max(0, Math.min(1, input.phaseProgress)) : 0;

  if (
    stepCount === prev.stepCount &&
    history === prev.history &&
    input.stepKey === prev.lastStepKey &&
    nextBranch === prev.activeBranch &&
    activeProgress === prev.activeProgress
  ) {
    return prev;
  }

  return {
    stepCount,
    history,
    lastStepKey: input.stepKey,
    activeBranch: nextBranch,
    activeProgress,
  };
}

/**
 * Maps edge indices in `tree.edges` to hop distance behind the origin (1 = most recent edge).
 * Looking back along `back`, a prior `'left'` turn bends toward `right`, and `'right'` toward `left`.
 */
export function resolveTrailEdges(
  tree: CanonicalTree,
  history: readonly ('left' | 'right')[],
): Map<number, number> {
  const map = new Map<number, number>();
  if (history.length === 0) return map;

  const firstIdx = tree.edges.findIndex((e) => e.from === 0 && e.side === 'back');
  if (firstIdx < 0) return map;
  map.set(firstIdx, 1);
  let curNode = tree.edges[firstIdx].to;

  for (let i = history.length - 1; i >= 1; i--) {
    const hop = history.length - i + 1;
    const turn = history[i];
    const childSide: 'left' | 'right' = turn === 'left' ? 'right' : 'left';
    const nextIdx = tree.edges.findIndex((e) => e.from === curNode && e.side === childSide);
    if (nextIdx < 0) break;
    map.set(nextIdx, hop);
    curNode = tree.edges[nextIdx].to;
  }

  return map;
}

export const HEARTBEAT_WAVE_MAX_AGE = 1.35;
export const HEARTBEAT_WAVE_SPEED = 2.1;

/** Poincaré-disk radius of a constant-geodesic-speed heartbeat wave at ageSec. */
export function heartbeatWaveRadius(ageSec: number): number {
  return Math.tanh(HEARTBEAT_WAVE_SPEED * Math.max(0, ageSec));
}

/**
 * Smooth Gaussian intensity in [0, 1] at disk radius `r` across overlapping
 * heartbeat wave ages so light flows continuously from center through every node.
 */
export function evalHeartbeatWave(
  radius: number,
  waveAges: readonly number[],
  sigma = 0.14,
): number {
  let best = 0;
  for (let i = 0; i < waveAges.length; i++) {
    const age = waveAges[i];
    if (age < 0 || age >= HEARTBEAT_WAVE_MAX_AGE) continue;
    const wR = heartbeatWaveRadius(age);
    const ageFade = Math.max(0, 1 - Math.pow(age / HEARTBEAT_WAVE_MAX_AGE, 1.6));
    const d = (radius - wR) / sigma;
    const val = Math.exp(-d * d) * ageFade;
    if (val > best) best = val;
  }
  return Math.max(0, Math.min(1, best));
}
