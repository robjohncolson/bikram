import { Suspense, lazy, useEffect } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { NadiShodhana } from './views/NadiShodhana';
import { Practice } from './views/Practice';
import { PoseDetail } from './views/PoseDetail';
import { NotFound } from './views/NotFound';
import { SensorsSheet } from './components/SensorsSheet';
import { SetupWizardHost } from './components/SetupWizard';
import { StatsSheet } from './components/StatsSheet';
import { ActivitySettingsProvider } from './components/ActivitySettingsContext';
import { StudioChromeProvider, useStudioChrome } from './components/StudioChromeContext';
import { SensorsProvider, useSensors } from './sensors';
import { practiceQuery } from './navigation';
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

function StudioHeader() {
  const sensors = useSensors();
  const chrome = useStudioChrome();
  const hrConnected = sensors.hrStatus === 'connected';
  const anyLive = sensors.micActive || hrConnected;

  const sensorLabel =
    hrConnected && sensors.liveBpm !== null ? `${sensors.liveBpm} bpm` : 'Settings';

  return (
    <header className="app-nav">
      <div className="container app-nav-inner">
        <NavLink to="/" className="app-brand">
          <span className="app-brand-mark">26 &amp; 2</span>
        </NavLink>
        <nav className="app-links" aria-label="Studio tools">
          <button
            type="button"
            className="app-tool-btn"
            data-live={anyLive ? 'true' : undefined}
            aria-expanded={chrome.activeSheet === 'sensors'}
            onClick={() =>
              chrome.activeSheet === 'sensors' ? chrome.closeSheet() : chrome.openSheet('sensors')
            }
          >
            <span className="app-tool-dot" aria-hidden="true" />
            {sensorLabel}
          </button>
          <button
            type="button"
            className="app-tool-btn"
            aria-expanded={chrome.activeSheet === 'stats'}
            onClick={() =>
              chrome.activeSheet === 'stats' ? chrome.closeSheet() : chrome.openSheet('stats')
            }
          >
            Log
          </button>
        </nav>
      </div>
    </header>
  );
}

export default function App() {
  return (
    <SensorsProvider>
      <StudioChromeProvider>
        <ActivitySettingsProvider>
        <ScrollToTop />
        <StudioHeader />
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
        <SensorsSheet />
        <SetupWizardHost />
        <StatsSheet />
        </ActivitySettingsProvider>
      </StudioChromeProvider>
    </SensorsProvider>
  );
}
