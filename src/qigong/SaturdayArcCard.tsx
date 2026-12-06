import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { GeoCoords } from './types';
import {
  PREP_ITEMS,
  loadLocation,
  loadPrepChecks,
  locationFromDraft,
  saveLocation,
  savePrepChecks,
  sanitizePrepChecks,
} from './storage';
import { formatLocalTime, getSunriseTime } from './sunrise';
import './qigong.css';
import './SaturdayArcCard.css';

/**
 * The Saturday stack, from the 3:00 AM onset through the mid-morning walk.
 *
 * Sunrise is computed offline from the saved coordinates. The prep list
 * remembers itself in `qigong.prep.v1` unless a parent passes `prepChecked`
 * and owns the checks. The card carries `sanctuary-root` so it can render
 * on its own in tests; nested under the home page the tokens simply repeat.
 */

export interface SaturdayArcCardProps {
  /** Fixed clock (epoch ms). Defaults to `Date.now()`. */
  now?: number;
  /** Fixed coordinates. When omitted, the saved location (or Wakefield) is used. */
  location?: GeoCoords;
  /**
   * Persist a new place. Return false when the write failed.
   * When omitted, the card writes `qigong.location.v1` itself.
   */
  onSaveLocation?: (coords: GeoCoords) => boolean | void;
  /** Controlled prep checks. When omitted, the card loads and saves them. */
  prepChecked?: readonly string[];
  onPrepChange?: (ids: readonly string[]) => void;
}

const ONSET_HREF = '/qigong/practice/m0-onset-warmup?style=familiar-flow';

export function SaturdayArcCard({
  now,
  location,
  onSaveLocation,
  prepChecked,
  onPrepChange,
}: SaturdayArcCardProps) {
  const [at] = useState(() => now ?? Date.now());
  const [place, setPlace] = useState<GeoCoords>(() => (location ? { ...location } : loadLocation()));
  const [storedChecks, setStoredChecks] = useState<readonly string[]>(() =>
    prepChecked ? sanitizePrepChecks(prepChecked) : loadPrepChecks(),
  );
  const [editing, setEditing] = useState(false);
  const [latText, setLatText] = useState('');
  const [lonText, setLonText] = useState('');
  const [labelText, setLabelText] = useState('');
  const [error, setError] = useState('');

  const checks = prepChecked ? sanitizePrepChecks(prepChecked) : storedChecks;
  const sunriseLabel = formatLocalTime(getSunriseTime(new Date(at), place.lat, place.lon));
  const placeLabel = place.label ?? `${place.lat.toFixed(4)}, ${place.lon.toFixed(4)}`;

  function writeChecks(next: readonly string[]) {
    const clean = sanitizePrepChecks(next);
    if (prepChecked === undefined) {
      setStoredChecks(clean);
      savePrepChecks(clean);
    }
    onPrepChange?.(clean);
  }

  function toggleCheck(id: string) {
    const next = checks.includes(id) ? checks.filter((item) => item !== id) : [...checks, id];
    writeChecks(next);
  }

  function openEditor() {
    setLatText(String(place.lat));
    setLonText(String(place.lon));
    setLabelText(place.label ?? '');
    setError('');
    setEditing(true);
  }

  function commitLocation(event: FormEvent) {
    event.preventDefault();
    const next = locationFromDraft(latText, lonText, labelText);
    if (!next) {
      setError('Use a latitude from -90 to 90 and a longitude from -180 to 180.');
      return;
    }
    const persisted = onSaveLocation ? onSaveLocation(next) : saveLocation(next);
    if (persisted === false) {
      setError('This place could not be saved on this device.');
      return;
    }
    setPlace(next);
    setError('');
    setEditing(false);
  }

  return (
    <section className="sanctuary-root qg-arc" aria-labelledby="qg-arc-title">
      <details className="qg-arc-details" open>
        <summary className="qg-arc-summary">
          <span className="qg-arc-summary-text" id="qg-arc-title">
            Saturday Ritual Arc
          </span>
        </summary>
        <p className="qg-arc-lede">
          From the 3:00 AM onset through the mid-morning walk. Sunrise is computed for {placeLabel},
          offline.
        </p>
        <Link
          className="qg-btn qg-btn--quiet qg-arc-start"
          to="/qigong/practice/m0-onset-warmup?autostart=1&style=familiar-flow&mode=familiar-flow&audio=chimes-only&context=sacramental-onset"
        >
          Start 3 AM Flow
        </Link>
        <ol className="qg-arc-timeline" aria-label="Saturday ritual arc">
          <li className="qg-arc-row">
            <span className="qg-arc-time">3:00 AM</span>
            <Link className="qg-arc-link" to={ONSET_HREF}>
              Threshold, Hydration &amp; Qigong Onset
            </Link>
          </li>
          <li className="qg-arc-row">
            <span className="qg-arc-time">3:45 AM</span>
            <Link className="qg-arc-link" to="/bikram">
              80-min Bikram 26 &amp; 2
            </Link>
          </li>
          <li className="qg-arc-row">
            <span className="qg-arc-time">5:15 AM</span>
            <span className="qg-arc-static">Refuel, Shower &amp; Guitar Bridge</span>
          </li>
          <li className="qg-arc-row">
            <span className="qg-arc-time">{sunriseLabel}</span>
            <span className="qg-arc-dawn">
              <Link className="qg-arc-link" to="/qigong/dawn">
                Dawn Solar Grounding
              </Link>
              <button
                type="button"
                className="qg-text-link qg-arc-gear"
                aria-expanded={editing}
                aria-controls="qg-sunrise-editor"
                onClick={() => (editing ? setEditing(false) : openEditor())}
              >
                Edit sunrise location
              </button>
            </span>
          </li>
          <li className="qg-arc-row">
            <span className="qg-arc-time">Mid-Morning</span>
            <span className="qg-arc-static">Walk &amp; Exploratory Flow</span>
          </li>
        </ol>
        {editing && (
          <form id="qg-sunrise-editor" className="qg-arc-editor" onSubmit={commitLocation}>
            <div className="qg-arc-editor-grid">
              <label className="qg-label">
                Latitude
                <input
                  className="qg-input"
                  inputMode="decimal"
                  autoComplete="off"
                  value={latText}
                  onChange={(event) => setLatText(event.target.value)}
                />
              </label>
              <label className="qg-label">
                Longitude
                <input
                  className="qg-input"
                  inputMode="decimal"
                  autoComplete="off"
                  value={lonText}
                  onChange={(event) => setLonText(event.target.value)}
                />
              </label>
            </div>
            <label className="qg-label">
              Place name
              <input
                className="qg-input"
                autoComplete="off"
                value={labelText}
                onChange={(event) => setLabelText(event.target.value)}
              />
            </label>
            <p className="qg-hint">West longitudes are negative. The clock above updates when you save.</p>
            {error && (
              <p className="qg-arc-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="qg-btn qg-btn--primary">
              Save location
            </button>
          </form>
        )}
        <details className="qg-prep">
          <summary className="qg-prep-summary">3 AM prep checklist</summary>
          <ul className="qg-prep-list">
            {PREP_ITEMS.map((item) => (
              <li key={item.id}>
                <label className="qg-prep-item">
                  <input
                    type="checkbox"
                    data-prep={item.id}
                    checked={checks.includes(item.id)}
                    onChange={() => toggleCheck(item.id)}
                  />
                  <span>{item.label}</span>
                </label>
              </li>
            ))}
          </ul>
          <button type="button" className="qg-btn qg-btn--quiet qg-prep-reset" onClick={() => writeChecks([])}>
            Reset checklist
          </button>
        </details>
      </details>
    </section>
  );
}
