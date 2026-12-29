import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { applyFigureFlag, getNeighbors, getPose, muscleById, poses } from '../data';
import { NotFound } from './NotFound';
import type { BreathCadence, MuscleId, Pose } from '../data';
import { BodyMap } from '../components/BodyMap';
import type { MuscleHighlight } from '../components/BodyMap';
import { CardTrace } from '../components/CardTrace';
import { PoseFigure } from '../components/PoseFigure';
import { PoseMotion } from '../components/PoseMotion';
import { useRestingBreath } from '../components/useRestingBreath';
import { getHitsByPoseId } from '../storage';
import type { CardHit } from '../storage';
import './PoseDetail.css';

/** Compact prev/next link shown above the header. */
function TopLink({ pose, dir }: { pose: Pose; dir: 'prev' | 'next' }) {
  return (
    <Link
      to={`/pose/${pose.id}`}
      className={`pd-toplink pd-toplink--${dir}`}
      aria-label={`${dir === 'prev' ? 'Previous' : 'Next'} ${pose.category === 'breathing' ? 'item' : 'posture'}: ${pose.englishName}`}
    >
      {dir === 'prev' && <span aria-hidden>←</span>}
      <span className="pd-toplink-text">
        <span className="pd-toplink-order">{pose.order}</span> {pose.englishName}
      </span>
      {dir === 'next' && <span aria-hidden>→</span>}
    </Link>
  );
}

/** Larger prev/next card shown at the bottom of the page. */
function NavCard({ pose, dir }: { pose: Pose; dir: 'prev' | 'next' }) {
  return (
    <Link
      to={`/pose/${pose.id}`}
      className={`card pd-navcard pd-navcard--${dir}`}
      aria-label={`${dir === 'prev' ? 'Previous' : 'Next'} ${pose.category === 'breathing' ? 'item' : 'posture'}: ${pose.englishName}`}
    >
      <PoseFigure pose={pose} size={54} />
      <span className="pd-navcard-text">
        <span className="pd-navcard-label">
          {dir === 'prev' ? '← Previous' : 'Next →'} · {pose.order} of {poses.length}
        </span>
        <span className="pd-navcard-name">{pose.englishName}</span>
      </span>
    </Link>
  );
}

const CADENCE_LABEL: Record<BreathCadence, string> = {
  pranayama: '6 · 6 pranayama',
  'lengthen-deepen': 'Inhale lengthen · exhale deepen',
  '80-20': '80 / 20 buoyed hold breath',
  natural: 'Natural unmanaged breath',
  kapalbhati: 'Kapalbhati pulse',
};

/** One live demonstration; PoseMotion owns loading and unavailable fallbacks. */
function HeroMotion({ motion }: { motion: NonNullable<Pose['motion']> }) {
  const breath = useRestingBreath(6);
  return <PoseMotion motion={motion} size={240} frameClassName="pd-figurewrap" breath={breath} renderer="rig" />;
}

export function PoseDetail() {
  const { id } = useParams();
  const { search } = useLocation();
  useEffect(() => {
    applyFigureFlag(search);
  }, [search]);
  const pose = id ? getPose(id) : undefined;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [id]);

  const [poseHits, setPoseHits] = useState<CardHit[]>([]);
  useEffect(() => {
    if (!pose) {
      setPoseHits([]);
      return;
    }
    let alive = true;
    void getHitsByPoseId(pose.id)
      .then((hits) => {
        if (alive) setPoseHits(hits);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pose]);

  if (!pose) return <NotFound />;

  // Number repeat hits per day chronologically so Hit #1 cold vs Hit #3 warm is clear
  const numberedHits = (() => {
    const byDate = new Map<string, number>();
    return poseHits
      .map((hit) => {
        const next = (byDate.get(hit.dateKey) ?? 0) + 1;
        byDate.set(hit.dateKey, next);
        return { hit, dayNum: next };
      })
      .reverse();
  })();

  const { prev, next } = getNeighbors(pose);

  // Body-map highlights: primary entries win over secondary on collision.
  const highlights: Partial<Record<MuscleId, MuscleHighlight>> = {};
  for (const m of pose.muscles) {
    if (m.emphasis === 'primary' && !(m.id in highlights)) highlights[m.id] = m.action;
  }
  for (const m of pose.muscles) {
    if (!(m.id in highlights)) highlights[m.id] = m.action;
  }

  const hasSetup = pose.setup.length > 0;
  const hasCues = pose.cues.length > 0;
  const hasBreath = Boolean(pose.breath);
  const hasBody = pose.muscles.length > 0;

  return (
    <div className="page pd" key={pose.id}>
      <div className="container">
        {(prev || next) && (
          <nav className="pd-topnav" aria-label="Sequence navigation">
            {prev && <TopLink pose={prev} dir="prev" />}
            {next && <TopLink pose={next} dir="next" />}
          </nav>
        )}

        <header className="pd-header">
          <div className="pd-header-copy">
            <p className="eyebrow">
              {pose.category === 'breathing' ? 'Item' : 'Posture'} {pose.order} of {poses.length} · {pose.category}
            </p>
            <h1 className="pd-title">{pose.englishName}</h1>
            <p className="pd-sanskrit">
              {pose.sanskritName}
              {pose.pronunciation && <span className="pd-pron"> · {pose.pronunciation}</span>}
            </p>
            <div className="pd-pills">
              <span className="pill">
                {pose.sets} {pose.sets === 1 ? 'set' : 'sets'}
              </span>
              {pose.timing && <span className="pill">{pose.timing}</span>}
              {pose.breathCadence && <span className="pill">{CADENCE_LABEL[pose.breathCadence]}</span>}
            </div>
          </div>
        </header>

        {pose.summary && <p className="pd-summary">{pose.summary}</p>}

        <div className="pd-practice" aria-label="Practice">
          <span className="pd-practice-links">
            <Link className="pd-practice-link" to={`/?from=${pose.order}`}>
              Practice from here →
            </Link>
          </span>
        </div>

        <div className="pd-main">
          <div className="pd-main-figure">
            {pose.motion ? (
              <HeroMotion motion={pose.motion} />
            ) : (
              <div className="pd-figurewrap" aria-hidden>
                <PoseFigure pose={pose} size={140} />
              </div>
            )}
          </div>
          {hasSetup && (
            <section>
              <h2 className="pd-h">How to</h2>
              <ol className="pd-steps">
                {pose.setup.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <section className="pd-inclass pd-col" aria-labelledby="pd-inclass-h">
          <h2 className="pd-h" id="pd-inclass-h">In class</h2>
          {pose.segments && pose.segments.length > 0 && (
            <ol className="pd-segments">
              {pose.segments.map((segment, i) => (
                <li key={i}>{segment.label}</li>
              ))}
            </ol>
          )}

          {hasCues && (
            <section>
              <h3 className="pd-h">While you&rsquo;re there</h3>
              <ul className="pd-cues">
                {pose.cues.map((cue, i) => (
                  <li key={i}>{cue}</li>
                ))}
              </ul>
            </section>
          )}

          {pose.alignment && (
            <section className="card pd-card pd-align-card" aria-labelledby="pd-align-h">
              <h3 className="pd-h" id="pd-align-h">Proprioceptive alignment</h3>
              <dl className="pd-align">
                <div>
                  <dt>Grounding anchor</dt>
                  <dd>{pose.alignment.groundingAnchor}</dd>
                </div>
                <div>
                  <dt>Axial extension</dt>
                  <dd>{pose.alignment.axialExtension}</dd>
                </div>
                <div>
                  <dt>Active engagement</dt>
                  <dd>{pose.alignment.antagonistEngagement}</dd>
                </div>
                <div>
                  <dt>Joint guardrail</dt>
                  <dd>{pose.alignment.jointGuardrail}</dd>
                </div>
              </dl>
            </section>
          )}

          {hasBreath && (
            <aside className="card pd-breath">
              <svg
                className="pd-breath-icon"
                viewBox="0 0 48 22"
                width="44"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden
              >
                <path d="M3 7c6-6 12-6 18 0s12 6 18 0" />
                <path d="M3 15c6-6 12-6 18 0s12 6 18 0" opacity="0.45" />
              </svg>
              <div>
                <h3 className="pd-h pd-breath-h">Breath</h3>
                <p className="pd-breath-text">{pose.breath}</p>
              </div>
            </aside>
          )}
        </section>

        <div className="pd-sections">
          {(hasBody || pose.benefits.length > 0) && (
            <section className="card pd-card">
              <h2 className="pd-h">Your body</h2>
              {hasBody && (
                <>
                  <div className="pd-bodymap">
                    <BodyMap view="both" height={260} highlights={highlights} />
                  </div>
                  <div className="pd-legend" aria-hidden>
                    <span className="pd-legend-item pd-action--strengthens">
                      <span className="pd-legend-dot" /> strengthens
                    </span>
                    <span className="pd-legend-item pd-action--stretches">
                      <span className="pd-legend-dot" /> stretches
                    </span>
                  </div>
                  <ul className="pd-muscles">
                    {pose.muscles.map((m, i) => (
                      <li key={`${m.id}-${i}`} className="pd-muscle">
                        <div className="pd-muscle-line">
                          <span className="pd-muscle-name">{muscleById.get(m.id)?.name ?? m.id}</span>
                          <span className={`pd-action pd-action--${m.action}`}>{m.action}</span>
                          {m.emphasis === 'primary' && <span className="pd-tag">primary</span>}
                        </div>
                        {m.note && <p className="pd-muscle-note">{m.note}</p>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {pose.benefits.length > 0 && (
                <div className="pd-body-benefits">
                  <h3 className="pd-h3">Benefits</h3>
                  <ul className="pd-benefits">
                    {pose.benefits.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {pose.contraindications.length > 0 && (
            <section className="card pd-card pd-care">
              <h2 className="pd-h">Cautions</h2>
              <ul className="pd-cautions">
                {pose.contraindications.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {numberedHits.length > 0 && (
          <section className="card pd-card pd-history">
            <h2 className="pd-h">Observatory log</h2>
            <div className="pd-history-list">
              {numberedHits.slice(0, 20).map(({ hit, dayNum }) => (
                <CardTrace
                  key={hit.id}
                  hit={hit}
                  label={`Hit #${dayNum}`}
                  showDate
                />
              ))}
            </div>
          </section>
        )}

        {(prev || next) && (
          <nav className="pd-navcards" aria-label="Sequence navigation">
            {prev && <NavCard pose={prev} dir="prev" />}
            {next && <NavCard pose={next} dir="next" />}
          </nav>
        )}
      </div>
    </div>
  );
}
