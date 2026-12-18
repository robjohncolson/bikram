import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { Pose } from '../data';
import { poses, muscleById, formatMinutes } from '../data';
import { FULL_CLASS, compileClassTimeline } from '../pacer';
import { PoseFigure } from '../components/PoseFigure';
import './Timeline.css';

/** The four arcs of the class, by sequence number. */
const ARCS = [
  { key: 'opening', title: 'Opening Breath', from: 1, to: 1 },
  { key: 'standing', title: 'Standing Series', from: 2, to: 12 },
  { key: 'floor', title: 'Floor Series', from: 13, to: 25 },
  { key: 'closing', title: 'Closing Breath', from: 26, to: 26 },
] as const;

function arcCountLabel(group: Pose[]): string {
  const allBreathing = group.every((p) => p.category === 'breathing');
  const noun = allBreathing
    ? group.length === 1
      ? 'breathing exercise'
      : 'breathing exercises'
    : group.length === 1
      ? 'posture'
      : 'postures';
  return `${group.length} ${noun}`;
}

const masterTimeline = compileClassTimeline(FULL_CLASS, { beatsPerBar: 6 });
const compiledByPoseId = new Map(
  masterTimeline.poses.map((tp) => [
    tp.pose.id,
    { startSec: tp.startSec, durationSec: tp.endSec - tp.startSec },
  ]),
);

function PoseRow({ pose }: { pose: Pose }) {
  const primaries = pose.muscles
    .filter((m) => m.emphasis === 'primary')
    .slice(0, 3);
  const startMin = Math.round((compiledByPoseId.get(pose.id)?.startSec ?? 0) / 60);

  return (
    <li className="tl-row">
      <Link to={`/pose/${pose.id}`} className="tl-row-link">
        <span className="tl-node" aria-hidden="true">
          {pose.order}
        </span>
        <span className="card tl-card">
          <span className="tl-fig">
            <PoseFigure pose={pose} size={72} />
          </span>
          <span className="tl-main">
            <span className="tl-name">{pose.englishName}</span>
            <span className="tl-sanskrit">{pose.sanskritName}</span>
            <span className="tl-meta">
              <span className="tl-timing">min {startMin} · {pose.timing}</span>
            </span>
          </span>
          {primaries.length > 0 && (
            <span className="tl-pills">
              {primaries.map((m) => {
                const mg = muscleById.get(m.id);
                if (!mg) return null;
                const tint =
                  m.action === 'strengthens'
                    ? 'var(--strengthens)'
                    : 'var(--stretches)';
                return (
                  <span
                    key={m.id}
                    className="pill tl-pill"
                    style={{ '--pill': tint } as CSSProperties}
                    title={`${m.action === 'strengthens' ? 'Strengthens' : 'Stretches'} · ${mg.name}`}
                  >
                    <span className="dot" />
                    {mg.name}
                  </span>
                );
              })}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

export function Timeline() {
  const totalMin = Math.round(masterTimeline.totalSec / 60);
  const breathingCount = poses.filter((p) => p.category === 'breathing').length;
  const postureCount = poses.length - breathingCount;

  return (
    <div className="page timeline">
      <header className="container tl-hero">
        <p className="eyebrow">The Bikram Sequence</p>
        <h1 className="tl-title">
          Twenty&#8209;six postures, two breaths, one unbroken line.
        </h1>
        <p className="tl-lede text-soft">
          The classic hot-room sequence in class order — synchronized to one continuous class clock.
        </p>
        <div className="tl-stats">
          <Link to="/" className="pill" style={{ '--pill': 'var(--ember)' } as CSSProperties}>
            <span className="dot" />
            Begin class
          </Link>
          <span className="pill tl-stat">
            {postureCount} postures + {breathingCount} breathing
          </span>
          <span className="pill tl-stat">~{totalMin} min total</span>
          <span className="pill tl-stat">standing then floor</span>
        </div>
      </header>

      <div className="container">
        <div className="tl-flow">
          {ARCS.map((arc) => {
            const group = poses.filter(
              (p) => p.order >= arc.from && p.order <= arc.to,
            );
            if (group.length === 0) return null;
            const arcSeconds = group.reduce(
              (s, p) => s + (compiledByPoseId.get(p.id)?.durationSec ?? 0),
              0,
            );
            const startMin = Math.round((compiledByPoseId.get(group[0].id)?.startSec ?? 0) / 60);
            return (
              <section
                key={arc.key}
                className="tl-group"
                aria-label={arc.title}
              >
                <header className="tl-group-head">
                  <span className="tl-clock">min {startMin}</span>
                  <div className="tl-group-title">
                    <h2>{arc.title}</h2>
                    <p className="tl-group-sub text-faint">
                      {arcCountLabel(group)} · ~{formatMinutes(arcSeconds)}
                    </p>
                  </div>
                </header>
                <ol className="tl-list">
                  {group.map((p) => (
                    <PoseRow key={p.id} pose={p} />
                  ))}
                </ol>
              </section>
            );
          })}

          <div className="tl-end">
            <span className="tl-clock">min {totalMin}</span>
            <p className="tl-end-note text-faint">
              class complete — rest in final savasana
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
