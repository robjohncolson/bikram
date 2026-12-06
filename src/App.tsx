import { Suspense, lazy, useEffect, useRef } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Timeline } from './views/Timeline';
import { PoseDetail } from './views/PoseDetail';
import { NotFound } from './views/NotFound';
import { Explorer } from './views/Explorer';
import { Trainer } from './views/Trainer';
import { KnowledgeMap } from './views/KnowledgeMap';
import { Pacer } from './views/Pacer';
import { Today } from './views/Today';
import { QigongHome } from './qigong/QigongHome';
import { moreItems, navigationSection } from './navigation';
import './App.css';

// the posture library is a second collection: its pages (and the book
// indexes they read) load only when visited
const Library = lazy(() => import('./views/Library').then((m) => ({ default: m.Library })));
const LibraryPose = lazy(() => import('./views/LibraryPose').then((m) => ({ default: m.LibraryPose })));
const LibraryPractice = lazy(() => import('./views/LibraryPractice').then((m) => ({ default: m.LibraryPractice })));
// the active player pulls the audio engine, rig bridge and threshold card;
// keep it out of the landing bundle until a module is actually opened
const QigongPlayer = lazy(() =>
  import('./qigong/QigongPlayer').then((m) => ({ default: m.QigongPlayer })),
);
const DawnGrounding = lazy(() =>
  import('./qigong/DawnGrounding').then((m) => ({ default: m.DawnGrounding })),
);
const QigongPreview = lazy(() =>
  import('./qigong/QigongPreview').then((m) => ({ default: m.QigongPreview })),
);

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function PaceRedirect() {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: '/bikram', search, hash }} />;
}

/** The module in the URL drives the player; leaving returns to Qigong home. */
function QigongPracticeRoute() {
  const { moduleId } = useParams<{ moduleId: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const style = params.get('style');
  const initialStyleMode = style === 'rehearsal' || style === 'familiar-flow' ? style : undefined;
  return (
    <QigongPlayer
      moduleId={moduleId}
      initialStyleMode={initialStyleMode}
      launchSearch={params.toString()}
      onExit={() => navigate('/')}
      onContinueToBikram={() => navigate('/bikram')}
    />
  );
}

function DawnRoute() {
  const navigate = useNavigate();
  return <DawnGrounding onDone={() => navigate('/')} />;
}

export default function App() {
  const { pathname } = useLocation();
  const section = navigationSection(pathname);
  const more = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (more.current) more.current.open = false; }, [pathname]);
  return (
    <>
      <ScrollToTop />
      <header className="app-nav">
        <div className="container app-nav-inner">
          <NavLink to="/" className="app-brand">
            <span className="app-brand-mark">氣</span>
            <span className="app-brand-name">qigong · weekly state transfer</span>
          </NavLink>
          <nav className="app-links" aria-label="Main navigation">
            <NavLink to="/" end className={section === 'qigong' ? 'active' : ''}>Qigong</NavLink>
            <NavLink to="/bikram" className={section === 'bikram' ? 'active' : ''}>26&amp;2</NavLink>
            <NavLink to="/sequence" className={section === 'sequence' ? 'active' : ''}
              aria-current={section === 'sequence' ? 'page' : undefined}>Sequence</NavLink>
            <NavLink to="/library" className={section === 'library' ? 'active' : ''}>Library</NavLink>
            <details className="app-more" ref={more} onKeyDown={(event) => {
              if (event.key === 'Escape' && more.current) {
                more.current.open = false;
                more.current.querySelector('summary')?.focus();
              }
            }}>
              <summary className={section === 'more' ? 'active' : ''}>More</summary>
              <div className="app-more-menu">
                {moreItems().map((item) => <NavLink key={item.to} to={item.to}
                  onClick={() => { if (more.current) more.current.open = false; }}>{item.label}</NavLink>)}
              </div>
            </details>
          </nav>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="*" element={<NotFound />} />
          <Route path="/" element={<QigongHome />} />
          <Route
            path="/qigong/dawn"
            element={
              <Suspense fallback={<p className="container">Loading dawn grounding…</p>}>
                <DawnRoute />
              </Suspense>
            }
          />
          <Route
            path="/qigong/practice/:moduleId"
            element={
              <Suspense fallback={<p className="container">Loading qigong practice…</p>}>
                <QigongPracticeRoute />
              </Suspense>
            }
          />
          <Route
            path="/qigong/preview"
            element={
              <Suspense fallback={<p className="container">Loading pose inspector…</p>}>
                <QigongPreview />
              </Suspense>
            }
          />
          <Route path="/bikram" element={<Pacer />} />
          <Route path="/practice/library" element={<Suspense fallback={<p className="container">Loading library practice…</p>}><LibraryPractice /></Suspense>} />
          <Route path="/sequence" element={<Timeline />} />
          <Route path="/pose/:id" element={<PoseDetail />} />
          <Route path="/explore" element={<Explorer />} />
          <Route path="/train" element={<Trainer />} />
          <Route path="/train/map" element={<KnowledgeMap />} />
          <Route path="/pace" element={<PaceRedirect />} />
          <Route path="/today" element={<Today />} />
          <Route
            path="/library"
            element={
              <Suspense fallback={null}>
                <Library />
              </Suspense>
            }
          />
          <Route
            path="/library/:id"
            element={
              <Suspense fallback={null}>
                <LibraryPose />
              </Suspense>
            }
          />
        </Routes>
      </main>
    </>
  );
}
