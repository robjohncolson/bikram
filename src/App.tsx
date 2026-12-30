import { Suspense, lazy, useEffect } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { NadiShodhana } from './views/NadiShodhana';
import { Practice } from './views/Practice';
import { PoseDetail } from './views/PoseDetail';
import { NotFound } from './views/NotFound';
import { SensorsProvider } from './sensors';
import { navigationSection, practiceQuery } from './navigation';
import './App.css';

const Timeline = lazy(() =>
  import('./views/Timeline').then((m) => ({ default: m.Timeline })),
);

// Unlisted dev workbench: never linked in main navigation and kept out of landing bundle
const SensorsWorkbench = lazy(() =>
  import('./views/SensorsWorkbench').then((m) => ({ default: m.SensorsWorkbench })),
);

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function HomeRoute() {
  const { search, hash } = useLocation();
  if (practiceQuery(search)) {
    return <Navigate replace to={{ pathname: '/practice', search, hash }} />;
  }
  return <NadiShodhana />;
}

function PracticeRedirect() {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: '/practice', search, hash }} />;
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
            <NavLink
              to="/"
              end
              className={section === 'breath' ? 'active' : ''}
              aria-current={section === 'breath' ? 'page' : undefined}
            >
              Nadi Shodhana
            </NavLink>
            <NavLink
              to="/practice"
              className={section === 'practice' ? 'active' : ''}
              aria-current={section === 'practice' ? 'page' : undefined}
            >
              Practice
            </NavLink>
          </nav>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="*" element={<NotFound />} />
          <Route path="/" element={<HomeRoute />} />
          <Route path="/practice" element={<Practice />} />
          <Route
            path="/sequence"
            element={
              <Suspense fallback={<p className="container">Loading sequence…</p>}>
                <Timeline />
              </Suspense>
            }
          />
          <Route path="/pose/:id" element={<PoseDetail />} />
          <Route path="/nadi-shodhana" element={<Navigate replace to="/" />} />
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
