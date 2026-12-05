/**
 * The subtle-body overlay.
 *
 * A pure DOM/SVG layer that sits over the live figure's stage box: soft
 * luminous nodes at the active energy points, and — when a form asks for it —
 * the Microcosmic Orbit's light travelling up the spine (*Du Mai*) on the
 * inhale and down the front midline (*Ren Mai*) on the exhale.
 *
 * It costs no second WebGL context, so it still works when the rig has
 * fallen back to the sprite or `prefers-reduced-motion` has stilled the
 * figure. The parent positions it over the stage (the wrapper is absolutely
 * positioned, inset 0) and drives `breathPhase` from the same breath clock as
 * the rig, so the orb and the pose never disagree.
 */

import type { CSSProperties } from 'react';
import type { EnergyPointId, PointAnchor2D } from './types';
import { ENERGY_POINT_ANCHORS, microcosmicOrbitPoint } from './rigBridge';

export interface EnergyOverlayProps {
  /** Subtle-body points to light. An empty or omitted list draws no nodes. */
  activePoints?: readonly EnergyPointId[];
  /** Draw the travelling Microcosmic Orbit (up the spine, down the front). */
  showMicrocosmicOrbit?: boolean;
  /** Normalized breath phase in [0, 1]: 0 bottom, 0.5 peak inhale, 1 return. */
  breathPhase?: number;
  /** Optional anchors (normalized [0, 1] over the stage box) in place of the defaults. */
  anchors?: readonly PointAnchor2D[];
  /** Extra class names for the overlay wrapper. */
  className?: string;
}

/** Points that come in a left/right pair; the overlay mirrors them about the midline. */
const PAIR_SPREAD: Partial<Record<EnergyPointId, number>> = {
  'lao-gong': 0.1,
  'yong-quan': 0.055,
};

/** A soft glowing point, drawn as stacked translucent circles (no gradient ids). */
function point(x: number, y: number, size: number, key: string, id: EnergyPointId) {
  return (
    <g key={key} data-energy-point={id}>
      <circle cx={x} cy={y} r={size} fill="currentColor" opacity={0.1} />
      <circle cx={x} cy={y} r={size * 0.65} fill="currentColor" opacity={0.2} />
      <circle cx={x} cy={y} r={size * 0.36} fill="currentColor" opacity={0.55} />
      <circle cx={x} cy={y} r={size * 0.16} fill="currentColor" opacity={0.95} />
    </g>
  );
}

const WRAP_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  color: 'var(--sanctuary-amber, var(--ember, currentColor))',
};

const SVG_STYLE: CSSProperties = {
  display: 'block',
  width: '100%',
  height: '100%',
  overflow: 'hidden',
};

const round = (value: number) => Math.round(value * 100) / 100;

export function EnergyOverlay({
  activePoints = [],
  showMicrocosmicOrbit = false,
  breathPhase = 0,
  anchors = ENERGY_POINT_ANCHORS,
  className,
}: EnergyOverlayProps) {
  const anchorsById = new Map(anchors.map((anchor) => [anchor.id, anchor]));
  const points = Array.from(new Set(activePoints))
    .map((id) => anchorsById.get(id))
    .filter((anchor): anchor is PointAnchor2D => anchor !== undefined);

  const orb = showMicrocosmicOrbit ? microcosmicOrbitPoint(breathPhase) : undefined;

  return (
    <div
      className={['qigong-energy-overlay', className].filter(Boolean).join(' ')}
      data-energy-overlay=""
      aria-hidden="true"
      style={WRAP_STYLE}
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        width="100%"
        height="100%"
        style={SVG_STYLE}
      >
        {showMicrocosmicOrbit && (
          <g data-energy-orbit="">
            <path
              d="M 50 57.5 Q 42 40 50 22.5 Q 58 40 50 57.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={0.7}
              strokeOpacity={0.32}
              strokeDasharray="1.5 2.2"
              strokeLinecap="round"
            />
          </g>
        )}

        {orb && (
          <g data-energy-orb="">
            <circle cx={round(orb[0])} cy={round(orb[1])} r={4.8} fill="currentColor" opacity={0.12} />
            <circle cx={round(orb[0])} cy={round(orb[1])} r={3.1} fill="currentColor" opacity={0.3} />
            <circle cx={round(orb[0])} cy={round(orb[1])} r={1.7} fill="currentColor" opacity={0.92} />
          </g>
        )}

        {points.map((anchor) => {
          const spread = PAIR_SPREAD[anchor.id];
          const offsets = spread ? [-spread, spread] : [0];
          return offsets.map((offset, side) =>
            point(
              round((anchor.x + offset) * 100),
              round(anchor.y * 100),
              spread ? 4.2 : 5.2,
              `${anchor.id}:${side}`,
              anchor.id,
            ),
          );
        })}
      </svg>
    </div>
  );
}

export default EnergyOverlay;
