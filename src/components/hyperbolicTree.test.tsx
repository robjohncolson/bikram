import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createPhysicalEntropySource } from '../sensors';
import {
  BACK_ANGLE,
  EDGE_RADIUS,
  HEARTBEAT_WAVE_MAX_AGE,
  LEFT_ANGLE,
  RIGHT_ANGLE,
  branchTravelPoint,
  buildCanonicalTree,
  createWalkState,
  evalHeartbeatWave,
  heartbeatWaveRadius,
  poincareGeodesic,
  resolveTrailEdges,
  stepWalkState,
  travelTransform,
} from './hyperbolicMath';
import { HyperbolicTree } from './HyperbolicTree';

function angleOf(z: { x: number; y: number }): number {
  return Math.atan2(z.y, z.x);
}

function normAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d);
}

describe('hyperbolic {∞, 3} tree geometry', () => {
  it('builds a degree-3 origin vertex with exact 120° angles (left x<0, right x>0, back y<0)', () => {
    const tree = buildCanonicalTree(3);
    const originEdges = tree.edges.filter((e) => e.from === 0);
    expect(originEdges).toHaveLength(3);

    const left = tree.nodes[originEdges.find((e) => e.side === 'left')!.to].z;
    const right = tree.nodes[originEdges.find((e) => e.side === 'right')!.to].z;
    const back = tree.nodes[originEdges.find((e) => e.side === 'back')!.to].z;

    expect(left.x).toBeLessThan(0);
    expect(left.y).toBeGreaterThan(0);
    expect(right.x).toBeGreaterThan(0);
    expect(right.y).toBeGreaterThan(0);
    expect(Math.abs(back.x)).toBeLessThan(1e-6);
    expect(back.y).toBeCloseTo(-EDGE_RADIUS, 5);

    expect(normAngleDiff(angleOf(left), LEFT_ANGLE)).toBeLessThan(1e-5);
    expect(normAngleDiff(angleOf(right), RIGHT_ANGLE)).toBeLessThan(1e-5);
    expect(normAngleDiff(angleOf(back), BACK_ANGLE)).toBeLessThan(1e-5);
    expect(normAngleDiff(angleOf(left), angleOf(right))).toBeCloseTo((2 * Math.PI) / 3, 5);
  });

  it('keeps traveler centered at (0, 0) and preserves left/right orientation at t = 1', () => {
    const tree = buildCanonicalTree(2);

    for (const branch of ['left', 'right'] as const) {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const traveler = branchTravelPoint(branch, t);
        const mapped = travelTransform(traveler, branch, t);
        expect(Math.hypot(mapped.x, mapped.y)).toBeLessThan(1e-6);
      }

      // At t = 1, old origin maps straight back to (0, -EDGE_RADIUS)
      const backOrigin = travelTransform({ x: 0, y: 0 }, branch, 1);
      expect(Math.abs(backOrigin.x)).toBeLessThan(1e-5);
      expect(backOrigin.y).toBeCloseTo(-EDGE_RADIUS, 5);

      // Arrived vertex's outgoing left & right children map to exact screen-left (5π/6) and screen-right (π/6)
      const step1Edge = tree.edges.find((e) => e.from === 0 && e.side === branch)!;
      const childLeftEdge = tree.edges.find((e) => e.from === step1Edge.to && e.side === 'left')!;
      const childRightEdge = tree.edges.find((e) => e.from === step1Edge.to && e.side === 'right')!;

      const nextLeft = travelTransform(tree.nodes[childLeftEdge.to].z, branch, 1);
      const nextRight = travelTransform(tree.nodes[childRightEdge.to].z, branch, 1);

      expect(nextLeft.x).toBeLessThan(0);
      expect(nextRight.x).toBeGreaterThan(0);
      expect(normAngleDiff(angleOf(nextLeft), LEFT_ANGLE)).toBeLessThan(1e-4);
      expect(normAngleDiff(angleOf(nextRight), RIGHT_ANGLE)).toBeLessThan(1e-4);
    }
  });

  it('computes orthogonal Poincaré geodesic arcs satisfying cx² + cy² = 1 + r²', () => {
    const z1 = { x: -0.3, y: 0.25 };
    const z2 = { x: 0.2, y: 0.55 };
    const geo = poincareGeodesic(z1, z2);
    expect(geo.kind).toBe('arc');
    if (geo.kind === 'arc') {
      expect(geo.cx * geo.cx + geo.cy * geo.cy).toBeCloseTo(1 + geo.radius * geo.radius, 5);
      expect(Math.hypot(z1.x - geo.cx, z1.y - geo.cy)).toBeCloseTo(geo.radius, 5);
      expect(Math.hypot(z2.x - geo.cx, z2.y - geo.cy)).toBeCloseTo(geo.radius, 5);
    }

    expect(poincareGeodesic({ x: 0, y: 0 }, { x: 0.4, y: 0.2 }).kind).toBe('line');
  });

  it('renders HyperbolicTree canvas cleanly during SSR', () => {
    const html = renderToStaticMarkup(
      <HyperbolicTree
        entropy={createPhysicalEntropySource()}
        plannedPhase="rest"
        activeNostril="both"
        phaseProgress={0}
        breathSync="neutral"
        liveBpm={null}
        breathDraft={0}
      />,
    );
    expect(html).toContain('ht-canvas');
    expect(html).not.toContain('cf-canvas');
  });

  it('commits arrived vertices across Nadi phases, freezes on pause, and resets on idle', () => {
    let ws = createWalkState();
    ws = stepWalkState(ws, { stepKey: '1:0:inhale:left', plannedPhase: 'inhale', activeNostril: 'left', phaseProgress: 0.9 });
    expect(ws.stepCount).toBe(0);
    expect(ws.activeBranch).toBe('left');
    expect(ws.history).toEqual([]);

    // Hold commits 'left' and rests on the arrived vertex
    ws = stepWalkState(ws, { stepKey: '1:1:hold:both', plannedPhase: 'hold', activeNostril: 'both', phaseProgress: 0.5 });
    expect(ws.stepCount).toBe(1);
    expect(ws.activeBranch).toBeNull();
    expect(ws.activeProgress).toBe(0);
    expect(ws.history).toEqual(['left']);

    // Exhale right begins from that vertex; pause freezes mid-edge
    ws = stepWalkState(ws, { stepKey: '1:2:exhale:right', plannedPhase: 'exhale', activeNostril: 'right', phaseProgress: 0.42 });
    const paused = stepWalkState(ws, {
      stepKey: 'idle',
      plannedPhase: 'rest',
      activeNostril: 'both',
      phaseProgress: 0,
      paused: true,
    });
    expect(paused).toBe(ws);
    expect(paused.activeBranch).toBe('right');
    expect(paused.activeProgress).toBe(0.42);
    expect(paused.history).toEqual(['left']);

    // Resume continues the same step without double-committing
    ws = stepWalkState(ws, { stepKey: '1:2:exhale:right', plannedPhase: 'exhale', activeNostril: 'right', phaseProgress: 0.8 });
    expect(ws.stepCount).toBe(1);
    expect(ws.history).toEqual(['left']);

    // Complete round: inhale right -> hold -> exhale left -> next inhale
    ws = stepWalkState(ws, { stepKey: '1:3:inhale:right', plannedPhase: 'inhale', activeNostril: 'right', phaseProgress: 0.9 });
    expect(ws.stepCount).toBe(2);
    expect(ws.history).toEqual(['left', 'right']);

    ws = stepWalkState(ws, { stepKey: '1:4:hold:both', plannedPhase: 'hold', activeNostril: 'both', phaseProgress: 0.4 });
    expect(ws.stepCount).toBe(3);
    expect(ws.history).toEqual(['left', 'right', 'right']);

    ws = stepWalkState(ws, { stepKey: '1:5:exhale:left', plannedPhase: 'exhale', activeNostril: 'left', phaseProgress: 0.9 });
    expect(ws.stepCount).toBe(3);
    expect(ws.history).toEqual(['left', 'right', 'right']);

    ws = stepWalkState(ws, { stepKey: '2:0:inhale:left', plannedPhase: 'inhale', activeNostril: 'left', phaseProgress: 0.1 });
    expect(ws.stepCount).toBe(4);
    expect(ws.history).toEqual(['left', 'right', 'right', 'left']);

    // Returning to idle resets cleanly
    const reset = stepWalkState(ws, { stepKey: 'idle', plannedPhase: 'rest', activeNostril: 'both', phaseProgress: 0 });
    expect(reset).toEqual(createWalkState());
  });

  it('evaluates smooth continuous hyperbolic heartbeat waves across radii and overlapping beats', () => {
    expect(heartbeatWaveRadius(0)).toBe(0);
    const rAtDepth1 = heartbeatWaveRadius(0.24);
    expect(rAtDepth1).toBeGreaterThan(0.42);
    expect(rAtDepth1).toBeLessThan(0.5);
    expect(heartbeatWaveRadius(HEARTBEAT_WAVE_MAX_AGE)).toBeLessThan(1);

    // Smooth non-zero wave energy between center (0) and depth-1 (EDGE_RADIUS)
    const mid = evalHeartbeatWave(EDGE_RADIUS * 0.5, [0.12]);
    const peak = evalHeartbeatWave(heartbeatWaveRadius(0.12), [0.12]);
    expect(mid).toBeGreaterThan(0.2);
    expect(peak).toBeGreaterThan(mid);

    // Decays to zero past max age
    expect(evalHeartbeatWave(0.8, [HEARTBEAT_WAVE_MAX_AGE + 0.05])).toBe(0);

    // Overlapping waves illuminate inner and outer radii simultaneously
    const inner = evalHeartbeatWave(0.1, [0.05, 0.45]);
    const outer = evalHeartbeatWave(heartbeatWaveRadius(0.45), [0.05, 0.45]);
    expect(inner).toBeGreaterThan(0.5);
    expect(outer).toBeGreaterThan(0.4);
  });

  it('maintains exact geometric trail continuity across commit (t = 1 -> t = 0)', () => {
    const tree = buildCanonicalTree(6);
    const samePt = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y) < 1e-4;
    const sameEdge = (
      a1: { x: number; y: number },
      a2: { x: number; y: number },
      b1: { x: number; y: number },
      b2: { x: number; y: number },
    ) => (samePt(a1, b1) && samePt(a2, b2)) || (samePt(a1, b2) && samePt(a2, b1));

    const histories: Array<Array<'left' | 'right'>> = [
      [],
      ['left'],
      ['left', 'right'],
      ['left', 'right', 'right'],
    ];

    for (const hist of histories) {
      const oldTrail = resolveTrailEdges(tree, hist);
      for (const branch of ['left', 'right'] as const) {
        const nextTrail = resolveTrailEdges(tree, [...hist, branch]);
        const nextByHop = new Map<number, number>();
        for (const [edgeIdx, hop] of nextTrail.entries()) nextByHop.set(hop, edgeIdx);

        // Active outgoing edge at t = 1 matches new hop 1 edge (origin <-> back)
        const activeEdge = tree.edges.find((e) => e.from === 0 && e.side === branch)!;
        const hop1Edge = tree.edges[nextByHop.get(1)!];
        expect(
          sameEdge(
            travelTransform(tree.nodes[activeEdge.from].z, branch, 1),
            travelTransform(tree.nodes[activeEdge.to].z, branch, 1),
            tree.nodes[hop1Edge.from].z,
            tree.nodes[hop1Edge.to].z,
          ),
        ).toBe(true);

        // Every prior trail edge (hop k) at t = 1 matches new trail edge (hop k + 1)
        for (const [oldIdx, oldHop] of oldTrail.entries()) {
          const oldEdge = tree.edges[oldIdx];
          const expectedNextEdge = tree.edges[nextByHop.get(oldHop + 1)!];
          expect(
            sameEdge(
              travelTransform(tree.nodes[oldEdge.from].z, branch, 1),
              travelTransform(tree.nodes[oldEdge.to].z, branch, 1),
              tree.nodes[expectedNextEdge.from].z,
              tree.nodes[expectedNextEdge.to].z,
            ),
          ).toBe(true);
        }
      }
    }
  });
});
