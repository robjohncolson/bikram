import { Suspense, lazy, useEffect } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { Practice } from './views/Practice';
import { Timeline } from './views/Timeline';
import { PoseDetail } from './views/PoseDetail';
import { NotFound } from './views/NotFound';
import { SensorsProvider } from './sensors';
import { navigationSection } from './navigation';
import './App.css';

// Unlisted dev workbenches: never linked in main navigation and kept out of landing bundle
const TimelineEditor = lazy(() =>
  import('./views/TimelineEditor').then((m) => ({ default: m.TimelineEditor })),
);
const SensorsWorkbench = lazy(() =>
  import('./views/SensorsWorkbench').then((m) => ({ default: m.SensorsWorkbench })),
);
const NadiShodhana = lazy(() =>
  import('./views/NadiShodhana').then((m) => ({ default: m.NadiShodhana })),
);

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function PracticeRedirect() {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: '/', search, hash }} />;
}

export default function App() {
  const { pathname } = useLocation();
  const section = navigationSection(pathname);
  return (
    <SensorsProvider>
      <ScrollToTop />
      <header className="app-nav">
        <div className="container app-nav-inner">
          <NavLink to="/" className="app-brand">
            <span className="app-brand-mark">26 &amp; 2</span>
            <span className="app-brand-name">Bikram hot yoga</span>
          </NavLink>
          <nav className="app-links" aria-label="Main navigation">
            <NavLink to="/" end className={section === 'practice' ? 'active' : ''}>
              Practice
            </NavLink>
            <NavLink
              to="/sequence"
              className={section === 'sequence' ? 'active' : ''}
              aria-current={section === 'sequence' ? 'page' : undefined}
            >
              Sequence
            </NavLink>
            <NavLink
              to="/nadi-shodhana"
              className={section === 'breath' ? 'active' : ''}
              aria-current={section === 'breath' ? 'page' : undefined}
            >
              Nadi Shodhana
            </NavLink>
          </nav>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="*" element={<NotFound />} />
          <Route path="/" element={<Practice />} />
          <Route path="/sequence" element={<Timeline />} />
          <Route path="/pose/:id" element={<PoseDetail />} />
          <Route
            path="/editor"
            element={
              <Suspense fallback={<p className="container">Loading timeline editor…</p>}>
                <TimelineEditor />
              </Suspense>
            }
          />
          <Route
            path="/nadi-shodhana"
            element={
              <Suspense fallback={<p className="container">Loading Nadi Shodhana…</p>}>
                <NadiShodhana />
              </Suspense>
            }
          />
          <Route
            path="/sensors"
            element={
              <Suspense fallback={<p className="container">Loading sensors workbench…</p>}>
                <SensorsWorkbench />
              </Suspense>
            }
          />
          <Route path="/bikram" element={<PracticeRedirect />} />
          <Route path="/pace" element={<PracticeRedirect />} />
        </Routes>
      </main>
    </SensorsProvider>
  );
}
